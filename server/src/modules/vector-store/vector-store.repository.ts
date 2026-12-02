import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Document, DocumentChunk, MemberRole } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type {
  AccessibleVectorDocument,
  PersistVectorBatchInput,
  PersistVectorBatchResult,
  SimilaritySearchParams,
  SimilaritySearchResult,
  VectorModelStats,
} from './vector-store.types';

interface ChunkForVectorSync {
  id: string;
  chunkIndex: number;
  documentId: string;
  organizationId: string;
  content: string;
}

type AccessibleDocumentQuery = Document & {
  workspace: {
    organizationId: string;
    organization: {
      members: Array<{ role: MemberRole }>;
    };
  };
};

const serializeVector = (vector: number[]): string => `[${vector.join(',')}]`;

export const vectorStoreRepository = {
  /** Authorizes through organization membership; organizationId is never accepted from a client. */
  async findAccessibleDocument(documentId: string, userId: string): Promise<AccessibleVectorDocument | null> {
    const document = (await prisma.document.findFirst({
      where: {
        id: documentId,
        deletedAt: null,
        workspace: {
          organization: {
            members: { some: { userId } },
          },
        },
      },
      include: {
        workspace: {
          select: {
            organizationId: true,
            organization: {
              select: {
                members: {
                  where: { userId },
                  select: { role: true },
                  take: 1,
                },
              },
            },
          },
        },
      },
    })) as AccessibleDocumentQuery | null;

    const memberRole = document?.workspace.organization.members[0]?.role;
    if (!document || !memberRole) return null;

    return { document, memberRole };
  },

  /** Worker boundary: authorization has already happened before this is called. */
  async findById(documentId: string): Promise<Document | null> {
    return prisma.document.findFirst({ where: { id: documentId, deletedAt: null } });
  },

  /**
   * Atomically claims vector synchronization. Concurrent syncs are rejected unless
   * a previous PROCESSING claim is stale. Existing vector rows are left untouched.
   */
  async claimSync(documentId: string, staleBefore: Date): Promise<boolean> {
    const result = await prisma.document.updateMany({
      where: {
        id: documentId,
        deletedAt: null,
        status: 'UPLOADED',
        extractionStatus: 'COMPLETED',
        chunkingStatus: 'COMPLETED',
        AND: [
          {
            OR: [
              { vectorStatus: { in: ['PENDING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED'] } },
              { vectorStatus: 'PROCESSING', vectorStartedAt: null },
              { vectorStatus: 'PROCESSING', vectorStartedAt: { lt: staleBefore } },
            ],
          },
          {
            // Phase 6 generation may also write vectors. Never run both pipelines.
            OR: [
              { embeddingStatus: { not: 'PROCESSING' } },
              { embeddingStatus: 'PROCESSING', embeddingStartedAt: null },
              { embeddingStatus: 'PROCESSING', embeddingStartedAt: { lt: staleBefore } },
            ],
          },
        ],
      },
      data: {
        vectorStatus: 'PROCESSING',
        vectorStartedAt: new Date(),
        vectorCompletedAt: null,
        vectorError: null,
      },
    });

    return result.count === 1;
  },

  async listChunks(documentId: string): Promise<ChunkForVectorSync[]> {
    return prisma.documentChunk.findMany({
      where: { documentId },
      orderBy: { chunkIndex: 'asc' },
      select: { id: true, chunkIndex: true, documentId: true, organizationId: true, content: true },
    });
  },

  async countChunks(documentId: string): Promise<number> {
    return prisma.documentChunk.count({ where: { documentId } });
  },

  async findChunkForDocument(
    documentId: string,
    chunkId: string,
    organizationId: string
  ): Promise<DocumentChunk | null> {
    return prisma.documentChunk.findFirst({
      where: { id: chunkId, documentId, organizationId },
    });
  },

  async listStoredChunkIds(documentId: string, model: string): Promise<string[]> {
    const rows = await prisma.$queryRaw<Array<{ chunkId: string }>>`
      SELECT "chunkId"
      FROM "document_embeddings"
      WHERE "documentId" = ${documentId}
        AND "embeddingModel" = ${model}
    `;
    return rows.map((row) => row.chunkId);
  },

  async countStored(documentId: string, model: string): Promise<number> {
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS "count"
      FROM "document_embeddings"
      WHERE "documentId" = ${documentId}
        AND "embeddingModel" = ${model}
    `;
    return rows[0]?.count ?? 0;
  },

  async getModelStats(documentId: string): Promise<VectorModelStats[]> {
    const rows = await prisma.$queryRaw<
      Array<{ embeddingModel: string; dimensions: number; vectorCount: number; lastStoredAt: Date | null }>
    >`
      SELECT
        "embeddingModel",
        "dimensions",
        COUNT(*)::int AS "vectorCount",
        MAX("updatedAt") AS "lastStoredAt"
      FROM "document_embeddings"
      WHERE "documentId" = ${documentId}
      GROUP BY "embeddingModel", "dimensions"
      ORDER BY "embeddingModel" ASC, "dimensions" ASC
    `;
    return rows.map((row) => ({
      embeddingModel: row.embeddingModel,
      dimensions: row.dimensions,
      vectorCount: Number(row.vectorCount),
      lastStoredAt: row.lastStoredAt,
    }));
  },

  async updateVectorProgress(documentId: string, storedCount: number, failedCount: number): Promise<void> {
    await prisma.document.update({
      where: { id: documentId },
      data: {
        vectorStoredCount: storedCount,
        vectorFailedCount: failedCount,
      },
    });
  },

  async setVectorState(
    documentId: string,
    status: 'PENDING' | 'COMPLETED' | 'PARTIALLY_COMPLETED',
    storedCount: number,
    failedCount: number
  ): Promise<void> {
    await prisma.document.update({
      where: { id: documentId },
      data: {
        vectorStatus: status,
        vectorStoredCount: storedCount,
        vectorFailedCount: failedCount,
        vectorCompletedAt: status === 'PENDING' ? null : new Date(),
        vectorError:
          status === 'PARTIALLY_COMPLETED'
            ? `VECTOR_STORE_INCOMPLETE: ${failedCount} vector(s) are missing.`
            : null,
      },
    });
  },

  async resetVectorState(documentId: string): Promise<void> {
    await prisma.document.update({
      where: { id: documentId },
      data: {
        vectorStatus: 'PENDING',
        vectorStartedAt: null,
        vectorCompletedAt: null,
        vectorStoredCount: 0,
        vectorFailedCount: 0,
        vectorError: null,
      },
    });
  },

  /**
   * Single atomic upsert statement per batch. The JOIN requires the chunk to belong
   * to the supplied document and organization, so a mismatched chunk is never stored.
   */
  async persistBatch(input: PersistVectorBatchInput): Promise<PersistVectorBatchResult> {
    if (!input.records.length) {
      return { requested: 0, stored: 0, storedChunkIds: [] };
    }

    const values = input.records.map(
      (record) =>
        Prisma.sql`(${randomUUID()}::text, ${record.chunkId}::text, ${serializeVector(record.vector)}::text)`
    );

    const rows = await prisma.$queryRaw<Array<{ chunkId: string }>>`
      INSERT INTO "document_embeddings" (
        "id",
        "organizationId",
        "documentId",
        "chunkId",
        "embedding",
        "embeddingModel",
        "dimensions",
        "createdAt",
        "updatedAt"
      )
      SELECT
        v.id,
        c."organizationId",
        c."documentId",
        c.id,
        v.embedding_text::vector,
        ${input.model},
        ${input.dimensions},
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      FROM (VALUES ${Prisma.join(values)}) AS v(id, chunk_id, embedding_text)
      JOIN "document_chunks" c
        ON c.id = v.chunk_id
       AND c."documentId" = ${input.documentId}
       AND c."organizationId" = ${input.organizationId}
      ON CONFLICT ("chunkId", "embeddingModel") DO UPDATE
      SET
        "embedding" = EXCLUDED."embedding",
        "organizationId" = EXCLUDED."organizationId",
        "documentId" = EXCLUDED."documentId",
        "dimensions" = EXCLUDED."dimensions",
        "updatedAt" = CURRENT_TIMESTAMP
      RETURNING "chunkId"
    `;

    return {
      requested: input.records.length,
      stored: rows.length,
      storedChunkIds: rows.map((row) => row.chunkId),
    };
  },

  async deleteByDocument(documentId: string, organizationId: string): Promise<number> {
    const result = await prisma.$executeRaw`
      DELETE FROM "document_embeddings"
      WHERE "documentId" = ${documentId}
        AND "organizationId" = ${organizationId}
    `;
    return Number(result);
  },

  async deleteByChunk(chunkId: string, documentId: string, organizationId: string): Promise<number> {
    const result = await prisma.$executeRaw`
      DELETE FROM "document_embeddings"
      WHERE "chunkId" = ${chunkId}
        AND "documentId" = ${documentId}
        AND "organizationId" = ${organizationId}
    `;
    return Number(result);
  },

  /**
   * Phase 8 preparation only: organization scoping is mandatory, deleted documents
   * are excluded, and the operator matches the HNSW cosine index.
   */
  async searchSimilar(params: SimilaritySearchParams): Promise<SimilaritySearchResult[]> {
    const limit = Math.min(Math.max(params.limit ?? 10, 1), 100);
    const queryVector = serializeVector(params.queryVector);

    const filters: Prisma.Sql[] = [
      Prisma.sql`e."organizationId" = ${params.organizationId}`,
      Prisma.sql`c."organizationId" = e."organizationId"`,
      Prisma.sql`d."organizationId" = e."organizationId"`,
      Prisma.sql`e."embeddingModel" = ${params.model}`,
      Prisma.sql`e."dimensions" = ${params.dimensions}`,
    ];

    if (params.documentId) filters.push(Prisma.sql`e."documentId" = ${params.documentId}`);
    if (params.workspaceId) filters.push(Prisma.sql`c."workspaceId" = ${params.workspaceId}`);

    return prisma.$queryRaw<SimilaritySearchResult[]>`
      SELECT
        e."chunkId",
        e."documentId",
        e."organizationId",
        c."workspaceId",
        c."chunkIndex",
        (e."embedding" <=> ${queryVector}::vector)::float8 AS "cosineDistance"
      FROM "document_embeddings" e
      JOIN "document_chunks" c ON c.id = e."chunkId"
      JOIN "documents" d ON d.id = e."documentId" AND d."deletedAt" IS NULL
      WHERE ${Prisma.join(filters, ' AND ')}
      ORDER BY e."embedding" <=> ${queryVector}::vector
      LIMIT ${limit}
    `;
  },
};
