/**
 * Real PostgreSQL + pgvector integration tests.
 *
 * Requirements:
 *   PGVECTOR_TEST_DATABASE_URL=postgresql://.../knowbase_test
 *   pgvector extension available and `prisma migrate deploy` applied to that DB.
 *
 * Example (PowerShell):
 *   $env:PGVECTOR_TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5433/knowbase_test"
 *   npm run test:integration
 */
const testDatabaseUrl = process.env.PGVECTOR_TEST_DATABASE_URL;
const describeIntegration = testDatabaseUrl ? describe : describe.skip;

describeIntegration('vector store repository (PostgreSQL + pgvector)', () => {
  const model = 'gemini-embedding-001';
  const dimensions = 1536;

  const orgA = 'it_org_a';
  const orgB = 'it_org_b';
  const userA = 'it_user_a';
  const userB = 'it_user_b';
  const workspaceA = 'it_ws_a';
  const workspaceB = 'it_ws_b';
  const docA = 'it_doc_a';
  const docB = 'it_doc_b';
  const chunkA1 = 'it_chunk_a1';
  const chunkA2 = 'it_chunk_a2';
  const chunkB1 = 'it_chunk_b1';

  let prisma: typeof import('../../src/config/prisma').prisma;
  let repository: typeof import('../../src/modules/vector-store/vector-store.repository').vectorStoreRepository;
  let service: typeof import('../../src/modules/vector-store/vector-store.service').vectorStoreService;

  const vector = (seed: number): number[] => Array.from({ length: dimensions }, (_, i) => seed + i / dimensions);

  const cleanup = async (): Promise<void> => {
    await prisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
  };

  const seed = async (): Promise<void> => {
    await prisma.user.createMany({
      data: [
        { id: userA, name: 'User A', email: 'it-user-a@example.test', passwordHash: 'hash' },
        { id: userB, name: 'User B', email: 'it-user-b@example.test', passwordHash: 'hash' },
      ],
    });

    await prisma.organization.create({
      data: {
        id: orgA,
        name: 'Integration Org A',
        slug: 'it-org-a',
        members: { create: { id: 'it_member_a', userId: userA, role: 'OWNER' } },
        workspaces: { create: { id: workspaceA, name: 'Workspace A' } },
      },
    });
    await prisma.organization.create({
      data: {
        id: orgB,
        name: 'Integration Org B',
        slug: 'it-org-b',
        members: { create: { id: 'it_member_b', userId: userB, role: 'OWNER' } },
        workspaces: { create: { id: workspaceB, name: 'Workspace B' } },
      },
    });

    const baseDocument = {
      uploadedById: userA,
      name: 'Doc A',
      originalName: 'doc-a.txt',
      cloudinaryPublicId: 'it/doc-a',
      cloudinaryResourceType: 'raw',
      mimeType: 'text/plain',
      extension: 'txt',
      size: 10n,
      checksum: 'checksum-a',
      status: 'UPLOADED' as const,
      extractionStatus: 'COMPLETED' as const,
      chunkingStatus: 'COMPLETED' as const,
    };

    await prisma.document.create({
      data: {
        ...baseDocument,
        id: docA,
        organizationId: orgA,
        workspaceId: workspaceA,
        chunkCount: 2,
      },
    });
    await prisma.document.create({
      data: {
        ...baseDocument,
        id: docB,
        organizationId: orgB,
        workspaceId: workspaceB,
        uploadedById: userB,
        cloudinaryPublicId: 'it/doc-b',
        checksum: 'checksum-b',
        chunkCount: 1,
      },
    });

    await prisma.documentChunk.createMany({
      data: [
        { id: chunkA1, documentId: docA, organizationId: orgA, workspaceId: workspaceA, chunkIndex: 0, content: 'alpha', tokenCount: 1, characterCount: 5 },
        { id: chunkA2, documentId: docA, organizationId: orgA, workspaceId: workspaceA, chunkIndex: 1, content: 'beta', tokenCount: 1, characterCount: 4 },
        { id: chunkB1, documentId: docB, organizationId: orgB, workspaceId: workspaceB, chunkIndex: 0, content: 'gamma', tokenCount: 1, characterCount: 5 },
      ],
    });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.NODE_ENV = 'test';

    ({ prisma } = await import('../../src/config/prisma'));
    ({ vectorStoreRepository: repository } = await import('../../src/modules/vector-store/vector-store.repository'));
    ({ vectorStoreService: service } = await import('../../src/modules/vector-store/vector-store.service'));

    const extension = await prisma.$queryRaw<Array<{ extversion: string }>>`
      SELECT extversion FROM pg_extension WHERE extname = 'vector'
    `;
    if (!extension.length) {
      throw new Error('pgvector extension is not installed in PGVECTOR_TEST_DATABASE_URL');
    }
  });

  beforeEach(async () => {
    await cleanup();
    await seed();
  });

  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
  });

  it('has pgvector enabled and an HNSW cosine index', async () => {
    const extension = await prisma.$queryRaw<Array<{ extversion: string }>>`
      SELECT extversion FROM pg_extension WHERE extname = 'vector'
    `;
    const indexes = await prisma.$queryRaw<Array<{ indexdef: string }>>`
      SELECT indexdef FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'document_embeddings'
        AND indexname = 'document_embeddings_embedding_hnsw_idx'
    `;

    expect(extension[0].extversion).toBeTruthy();
    expect(indexes[0].indexdef).toContain('USING hnsw');
    expect(indexes[0].indexdef).toContain('vector_cosine_ops');
  });

  it('inserts vectors with the correct dimensions and chunk association', async () => {
    const result = await repository.persistBatch({
      documentId: docA,
      organizationId: orgA,
      model,
      dimensions,
      records: [
        { chunkId: chunkA1, chunkIndex: 0, vector: vector(0) },
        { chunkId: chunkA2, chunkIndex: 1, vector: vector(1) },
      ],
    });

    const rows = await prisma.$queryRaw<
      Array<{ chunkId: string; documentId: string; organizationId: string; dims: number }>
    >`
      SELECT "chunkId", "documentId", "organizationId", vector_dims("embedding")::int AS "dims"
      FROM "document_embeddings"
      WHERE "documentId" = ${docA}
      ORDER BY "chunkId"
    `;

    expect(result.stored).toBe(2);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.dims === dimensions)).toBe(true);
    expect(rows.every((row) => row.documentId === docA && row.organizationId === orgA)).toBe(true);
  });

  it('rejects invalid vector dimensions before reaching PostgreSQL', async () => {
    await expect(
      service.persistValidatedBatch({
        documentId: docA,
        organizationId: orgA,
        model,
        dimensions,
        records: [{ chunkId: chunkA1, chunkIndex: 0, vector: [1, 2, 3] }],
      })
    ).rejects.toMatchObject({ code: 'INVALID_VECTOR_DIMENSIONS' });

    expect(await repository.countStored(docA, model)).toBe(0);
  });

  it('prevents duplicate vectors and updates the existing row in place', async () => {
    await repository.persistBatch({
      documentId: docA,
      organizationId: orgA,
      model,
      dimensions,
      records: [{ chunkId: chunkA1, chunkIndex: 0, vector: vector(0) }],
    });
    await repository.persistBatch({
      documentId: docA,
      organizationId: orgA,
      model,
      dimensions,
      records: [{ chunkId: chunkA1, chunkIndex: 0, vector: vector(5) }],
    });

    const rows = await prisma.$queryRaw<Array<{ count: number; distance: number }>>`
      SELECT
        COUNT(*)::int AS "count",
        MIN("embedding" <=> ${`[${vector(5).join(',')}]`}::vector)::float8 AS "distance"
      FROM "document_embeddings"
      WHERE "chunkId" = ${chunkA1}
    `;

    expect(rows[0].count).toBe(1);
    expect(rows[0].distance).toBeCloseTo(0, 5);
  });

  it('supports retry/idempotent synchronization without duplicate rows', async () => {
    const input = {
      documentId: docA,
      organizationId: orgA,
      model,
      dimensions,
      records: [{ chunkId: chunkA1, chunkIndex: 0, vector: vector(0) }],
    };
    await repository.persistBatch(input);
    await repository.persistBatch(input);
    await repository.persistBatch(input);

    expect(await repository.countStored(docA, model)).toBe(1);
  });

  it('keeps organization isolation on deletes and search', async () => {
    await repository.persistBatch({
      documentId: docA,
      organizationId: orgA,
      model,
      dimensions,
      records: [{ chunkId: chunkA1, chunkIndex: 0, vector: vector(0) }],
    });
    await repository.persistBatch({
      documentId: docB,
      organizationId: orgB,
      model,
      dimensions,
      records: [{ chunkId: chunkB1, chunkIndex: 0, vector: vector(0) }],
    });

    const wrongTenantDelete = await repository.deleteByDocument(docA, orgB);
    const results = await repository.searchSimilar({
      organizationId: orgB,
      queryVector: vector(0),
      model,
      dimensions,
      limit: 10,
    });

    expect(wrongTenantDelete).toBe(0);
    expect(await repository.countStored(docA, model)).toBe(1);
    expect(results).toHaveLength(1);
    expect(results[0].chunkId).toBe(chunkB1);
  });

  it('denies status access to a user outside the organization', async () => {
    await expect(service.getStatus(docA, userB)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('preserves valid rows and reports a partial batch when a chunk is out of scope', async () => {
    await expect(
      service.persistValidatedBatch({
        documentId: docA,
        organizationId: orgA,
        model,
        dimensions,
        records: [
          { chunkId: chunkA1, chunkIndex: 0, vector: vector(0) },
          { chunkId: chunkB1, chunkIndex: 0, vector: vector(0) },
        ],
      })
    ).rejects.toMatchObject({ code: 'VECTOR_CHUNK_ASSOCIATION_FAILED' });

    expect(await repository.countStored(docA, model)).toBe(1);
  });

  it('rolls back the whole batch when PostgreSQL rejects a vector', async () => {
    await expect(
      repository.persistBatch({
        documentId: docA,
        organizationId: orgA,
        model,
        dimensions,
        records: [
          { chunkId: chunkA1, chunkIndex: 0, vector: vector(0) },
          { chunkId: chunkA2, chunkIndex: 1, vector: [1, 2, 3] },
        ],
      })
    ).rejects.toBeTruthy();

    expect(await repository.countStored(docA, model)).toBe(0);
  });

  it('deletes all document vectors and cascades on hard document deletion', async () => {
    await repository.persistBatch({
      documentId: docA,
      organizationId: orgA,
      model,
      dimensions,
      records: [
        { chunkId: chunkA1, chunkIndex: 0, vector: vector(0) },
        { chunkId: chunkA2, chunkIndex: 1, vector: vector(1) },
      ],
    });

    const deleted = await repository.deleteByDocument(docA, orgA);
    expect(deleted).toBe(2);
    expect(await repository.countStored(docA, model)).toBe(0);

    await repository.persistBatch({
      documentId: docA,
      organizationId: orgA,
      model,
      dimensions,
      records: [{ chunkId: chunkA1, chunkIndex: 0, vector: vector(0) }],
    });
    await prisma.document.delete({ where: { id: docA } });

    const remaining = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS "count" FROM "document_embeddings" WHERE "documentId" = ${docA}
    `;
    expect(remaining[0].count).toBe(0);
  });
});
