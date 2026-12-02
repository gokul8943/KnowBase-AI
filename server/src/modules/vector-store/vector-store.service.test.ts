import type { Document, MemberRole } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./vector-store.repository', () => ({
  vectorStoreRepository: {
    findAccessibleDocument: vi.fn(),
    findById: vi.fn(),
    claimSync: vi.fn(),
    listChunks: vi.fn(),
    countChunks: vi.fn(),
    findChunkForDocument: vi.fn(),
    listStoredChunkIds: vi.fn(),
    countStored: vi.fn(),
    getModelStats: vi.fn(),
    updateVectorProgress: vi.fn(),
    setVectorState: vi.fn(),
    resetVectorState: vi.fn(),
    persistBatch: vi.fn(),
    deleteByDocument: vi.fn(),
    deleteByChunk: vi.fn(),
    searchSimilar: vi.fn(),
  },
}));

vi.mock('../embeddings/embeddings.repository', () => ({
  embeddingsRepository: {
    markChunksEmbedded: vi.fn(),
    complete: vi.fn(),
    fail: vi.fn(),
  },
}));

vi.mock('../embeddings/services/gemini-embedding.service', () => ({
  geminiEmbeddingService: { embedBatch: vi.fn() },
}));

import { embeddingsRepository } from '../embeddings/embeddings.repository';
import { geminiEmbeddingService } from '../embeddings/services/gemini-embedding.service';
import { vectorStoreRepository as repository } from './vector-store.repository';
import { vectorStoreService as service } from './vector-store.service';

const DIMENSIONS = 1536;
const MODEL = 'gemini-embedding-001';

const makeDocument = (overrides: Partial<Document> = {}): Document =>
  ({
    id: 'doc-1',
    organizationId: 'org-1',
    workspaceId: 'ws-1',
    uploadedById: 'user-1',
    name: 'Doc',
    originalName: 'doc.txt',
    storageProvider: 'cloudinary',
    cloudinaryPublicId: 'doc',
    cloudinaryResourceType: 'raw',
    mimeType: 'text/plain',
    extension: 'txt',
    size: 10n,
    checksum: 'checksum',
    status: 'UPLOADED',
    errorMessage: null,
    processingStatus: 'COMPLETED',
    extractionStatus: 'COMPLETED',
    extractedText: 'text',
    extractedTextLength: 4,
    extractedWordCount: 1,
    extractionMethod: 'txt',
    extractionError: null,
    extractionMetadata: null,
    processingStartedAt: null,
    processedAt: null,
    processingCompletedAt: null,
    chunkingStatus: 'COMPLETED',
    chunkCount: 2,
    totalChunkTokens: 4,
    chunkingStartedAt: null,
    chunkingCompletedAt: null,
    chunkingError: null,
    embeddingStatus: 'COMPLETED',
    embeddingStartedAt: null,
    embeddingCompletedAt: null,
    embeddingModel: MODEL,
    embeddingDimensions: DIMENSIONS,
    embeddedChunkCount: 2,
    embeddingError: null,
    vectorStatus: 'PENDING',
    vectorStartedAt: null,
    vectorCompletedAt: null,
    vectorStoredCount: null,
    vectorFailedCount: null,
    vectorError: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  }) as Document;

const accessible = (document: Document, memberRole: MemberRole = 'MEMBER') => ({
  document: { ...document, workspace: { organizationId: document.organizationId } },
  memberRole,
});

const chunk = (id: string, chunkIndex: number) => ({
  id,
  chunkIndex,
  documentId: 'doc-1',
  organizationId: 'org-1',
  content: `content ${id}`,
});

const vector = () => Array.from({ length: DIMENSIONS }, () => 0.1);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repository.countChunks).mockResolvedValue(2);
  vi.mocked(repository.listStoredChunkIds).mockResolvedValue([]);
  vi.mocked(repository.countStored).mockResolvedValue(2);
  vi.mocked(repository.persistBatch).mockImplementation(async (input) => ({
    requested: input.records.length,
    stored: input.records.length,
    storedChunkIds: input.records.map((record) => record.chunkId),
  }));
  vi.mocked(geminiEmbeddingService.embedBatch).mockImplementation(async (chunks) =>
    chunks.map((item) => ({ chunkId: item.chunkId, chunkIndex: item.chunkIndex, vector: vector() }))
  );
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('vectorStoreService.persistValidatedBatch', () => {
  it('stores validated vectors with the configured model and dimensions', async () => {
    const result = await service.persistValidatedBatch({
      documentId: 'doc-1',
      organizationId: 'org-1',
      model: MODEL,
      dimensions: DIMENSIONS,
      records: [{ chunkId: 'chunk-1', chunkIndex: 0, vector: vector() }],
    });

    expect(result.stored).toBe(1);
    expect(repository.persistBatch).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: 'doc-1', organizationId: 'org-1', model: MODEL, dimensions: DIMENSIONS })
    );
  });

  it('rejects invalid dimensions before touching PostgreSQL', async () => {
    await expect(
      service.persistValidatedBatch({
        documentId: 'doc-1',
        organizationId: 'org-1',
        model: MODEL,
        dimensions: DIMENSIONS,
        records: [{ chunkId: 'chunk-1', chunkIndex: 0, vector: [1, 2, 3] }],
      })
    ).rejects.toMatchObject({ code: 'INVALID_VECTOR_DIMENSIONS' });

    expect(repository.persistBatch).not.toHaveBeenCalled();
  });

  it('rejects non-finite values and duplicate chunks', async () => {
    await expect(
      service.persistValidatedBatch({
        documentId: 'doc-1',
        organizationId: 'org-1',
        model: MODEL,
        dimensions: DIMENSIONS,
        records: [{ chunkId: 'chunk-1', chunkIndex: 0, vector: [Number.NaN, ...vector().slice(1)] }],
      })
    ).rejects.toMatchObject({ code: 'INVALID_VECTOR_VALUE' });

    await expect(
      service.persistValidatedBatch({
        documentId: 'doc-1',
        organizationId: 'org-1',
        model: MODEL,
        dimensions: DIMENSIONS,
        records: [
          { chunkId: 'chunk-1', chunkIndex: 0, vector: vector() },
          { chunkId: 'chunk-1', chunkIndex: 1, vector: vector() },
        ],
      })
    ).rejects.toMatchObject({ code: 'DUPLICATE_VECTOR_RECORD' });
  });

  it('rejects a model or dimension mismatch with the active configuration', async () => {
    await expect(
      service.persistValidatedBatch({
        documentId: 'doc-1',
        organizationId: 'org-1',
        model: 'other-model',
        dimensions: DIMENSIONS,
        records: [{ chunkId: 'chunk-1', chunkIndex: 0, vector: vector() }],
      })
    ).rejects.toMatchObject({ code: 'EMBEDDING_MODEL_MISMATCH' });
  });
});

describe('vectorStoreService.runSync', () => {
  it('generates only missing chunks and completes when all vectors are stored', async () => {
    vi.mocked(repository.findById).mockResolvedValue(makeDocument());
    vi.mocked(repository.listChunks).mockResolvedValue([chunk('chunk-1', 0), chunk('chunk-2', 1)]);
    vi.mocked(repository.listStoredChunkIds).mockResolvedValue(['chunk-1']);

    await service.runSync('doc-1');

    expect(geminiEmbeddingService.embedBatch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(geminiEmbeddingService.embedBatch).mock.calls[0][0]).toEqual([
      expect.objectContaining({ chunkId: 'chunk-2' }),
    ]);
    expect(embeddingsRepository.markChunksEmbedded).toHaveBeenCalledTimes(1);
    expect(embeddingsRepository.complete).toHaveBeenCalledWith(
      'doc-1',
      expect.objectContaining({
        model: MODEL,
        dimensions: DIMENSIONS,
        vector: { status: 'COMPLETED', storedCount: 2, failedCount: 0 },
      })
    );
  });

  it('preserves successful vectors and records a partial failure', async () => {
    vi.mocked(repository.findById).mockResolvedValue(makeDocument());
    vi.mocked(repository.listChunks).mockResolvedValue([chunk('chunk-1', 0), chunk('chunk-2', 1)]);
    vi.mocked(repository.countStored).mockResolvedValue(1);
    vi.mocked(geminiEmbeddingService.embedBatch).mockRejectedValue(new Error('provider unavailable'));

    await service.runSync('doc-1');

    expect(embeddingsRepository.fail).toHaveBeenCalledWith(
      'doc-1',
      'VECTOR_STORE_FAILED',
      'Vector storage failed.',
      { status: 'PARTIALLY_COMPLETED', storedCount: 1, failedCount: 1 }
    );
  });

  it('marks a complete failure when nothing could be stored', async () => {
    vi.mocked(repository.findById).mockResolvedValue(makeDocument());
    vi.mocked(repository.listChunks).mockResolvedValue([chunk('chunk-1', 0), chunk('chunk-2', 1)]);
    vi.mocked(repository.countStored).mockResolvedValue(0);
    vi.mocked(geminiEmbeddingService.embedBatch).mockRejectedValue(new Error('rate limited'));

    await service.runSync('doc-1');

    expect(embeddingsRepository.fail).toHaveBeenCalledWith(
      'doc-1',
      'VECTOR_STORE_FAILED',
      'Vector storage failed.',
      { status: 'FAILED', storedCount: 0, failedCount: 2 }
    );
  });
});

describe('vectorStoreService.syncDocument', () => {
  it('returns 404 for a document outside the user memberships', async () => {
    vi.mocked(repository.findAccessibleDocument).mockResolvedValue(null);

    await expect(service.syncDocument('doc-1', 'user-2')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(repository.claimSync).not.toHaveBeenCalled();
  });

  it('is idempotent when the configured model already covers every chunk', async () => {
    vi.mocked(repository.findAccessibleDocument).mockResolvedValue(
      accessible(makeDocument({ vectorStatus: 'COMPLETED', vectorStoredCount: 2 }))
    );

    const status = await service.syncDocument('doc-1', 'user-1');

    expect(status.vectorStatus).toBe('COMPLETED');
    expect(repository.claimSync).not.toHaveBeenCalled();
  });

  it('claims and schedules synchronization for pending work', async () => {
    vi.mocked(repository.findAccessibleDocument).mockResolvedValue(accessible(makeDocument()));
    vi.mocked(repository.claimSync).mockResolvedValue(true);
    vi.mocked(repository.findById).mockResolvedValue(makeDocument());
    vi.mocked(repository.listChunks).mockResolvedValue([]);

    const status = await service.syncDocument('doc-1', 'user-1');

    expect(status.vectorStatus).toBe('PROCESSING');
    expect(repository.claimSync).toHaveBeenCalledWith('doc-1', expect.any(Date));
    await vi.waitFor(() => expect(repository.findById).toHaveBeenCalled());
  });
});

describe('vectorStoreService.delete operations', () => {
  it('allows OWNER/ADMIN/uploader and rejects other MEMBERs', async () => {
    vi.mocked(repository.findAccessibleDocument).mockResolvedValue(
      accessible(makeDocument({ uploadedById: 'someone-else' }), 'MEMBER')
    );
    vi.mocked(repository.deleteByDocument).mockResolvedValue(2);

    await expect(service.deleteDocumentVectors('doc-1', 'user-1')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    vi.mocked(repository.findAccessibleDocument).mockResolvedValue(
      accessible(makeDocument({ uploadedById: 'someone-else' }), 'ADMIN')
    );
    const result = await service.deleteDocumentVectors('doc-1', 'user-1');

    expect(result).toEqual({ documentId: 'doc-1', deletedCount: 2, vectorStatus: 'PENDING' });
    expect(repository.deleteByDocument).toHaveBeenCalledWith('doc-1', 'org-1');
    expect(repository.resetVectorState).toHaveBeenCalledWith('doc-1');
  });

  it('deletes one chunk vector and recalculates partial status', async () => {
    vi.mocked(repository.findAccessibleDocument).mockResolvedValue(accessible(makeDocument(), 'OWNER'));
    vi.mocked(repository.findChunkForDocument).mockResolvedValue({ id: 'chunk-1' } as never);
    vi.mocked(repository.deleteByChunk).mockResolvedValue(1);
    vi.mocked(repository.countStored).mockResolvedValue(1);

    const result = await service.deleteChunkVector('doc-1', 'chunk-1', 'user-1');

    expect(result.vectorStatus).toBe('PARTIALLY_COMPLETED');
    expect(repository.setVectorState).toHaveBeenCalledWith('doc-1', 'PARTIALLY_COMPLETED', 1, 1);
  });
});
