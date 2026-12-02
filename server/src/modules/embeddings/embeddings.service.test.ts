import type { Document, DocumentChunk } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./embeddings.repository', () => ({
  embeddingsRepository: {
    findAccessibleById: vi.fn(),
    findById: vi.fn(),
    claim: vi.fn(),
    listChunks: vi.fn(),
    markChunksEmbedded: vi.fn(),
    markVectorProgress: vi.fn(),
    complete: vi.fn(),
    fail: vi.fn(),
  },
}));

vi.mock('./services/gemini-embedding.service', () => ({
  geminiEmbeddingService: { embedBatch: vi.fn() },
}));

vi.mock('../vector-store/vector-store.service', () => ({
  vectorStoreService: {
    persistValidatedBatch: vi.fn(),
    countStored: vi.fn(),
    listStoredChunkIds: vi.fn(),
  },
}));

import { embeddingsRepository as repository } from './embeddings.repository';
import { geminiEmbeddingService } from './services/gemini-embedding.service';
import { embeddingsService as service } from './embeddings.service';
import { vectorStoreService } from '../vector-store/vector-store.service';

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
    embeddingStatus: 'PROCESSING',
    embeddingStartedAt: new Date(),
    embeddingCompletedAt: null,
    embeddingModel: null,
    embeddingDimensions: null,
    embeddedChunkCount: null,
    embeddingError: null,
    vectorStatus: 'PROCESSING',
    vectorStartedAt: new Date(),
    vectorCompletedAt: null,
    vectorStoredCount: null,
    vectorFailedCount: null,
    vectorError: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  }) as Document;

const makeChunk = (id: string, chunkIndex: number): DocumentChunk =>
  ({
    id,
    documentId: 'doc-1',
    organizationId: 'org-1',
    workspaceId: 'ws-1',
    chunkIndex,
    content: `content ${id}`,
    tokenCount: 2,
    characterCount: 10,
    pageNumber: null,
    pageStart: null,
    pageEnd: null,
    sectionTitle: null,
    headingPath: null,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }) as DocumentChunk;

const records = [
  { chunkId: 'chunk-1', chunkIndex: 0, vector: [0.1, 0.2] },
  { chunkId: 'chunk-2', chunkIndex: 1, vector: [0.3, 0.4] },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repository.listChunks).mockResolvedValue([makeChunk('chunk-1', 0), makeChunk('chunk-2', 1)]);
  vi.mocked(repository.markChunksEmbedded).mockResolvedValue();
  vi.mocked(repository.markVectorProgress).mockResolvedValue(makeDocument());
  vi.mocked(repository.findById).mockResolvedValue(makeDocument());
  vi.mocked(repository.complete).mockResolvedValue(makeDocument());
  vi.mocked(repository.fail).mockResolvedValue(makeDocument());
  vi.mocked(geminiEmbeddingService.embedBatch).mockResolvedValue(records);
  vi.mocked(vectorStoreService.persistValidatedBatch).mockResolvedValue({
    requested: 2,
    stored: 2,
    storedChunkIds: ['chunk-1', 'chunk-2'],
  });
  vi.mocked(vectorStoreService.countStored).mockResolvedValue(2);
  vi.mocked(vectorStoreService.listStoredChunkIds).mockResolvedValue([]);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('embeddingsService Phase 7 integration', () => {
  it('reuses generated vectors for persistence and completes only when all vectors are stored', async () => {
    await service.runEmbedding('doc-1');

    expect(geminiEmbeddingService.embedBatch).toHaveBeenCalledTimes(1);
    expect(vectorStoreService.persistValidatedBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: 'doc-1',
        organizationId: 'org-1',
        model: MODEL,
        dimensions: DIMENSIONS,
        records,
      })
    );
    expect(repository.complete).toHaveBeenCalledWith(
      'doc-1',
      expect.objectContaining({
        embeddedChunkCount: 2,
        vector: { status: 'COMPLETED', storedCount: 2, failedCount: 0 },
      })
    );
  });

  it('resumes from the vectors already stored and only generates missing chunks', async () => {
    vi.mocked(vectorStoreService.listStoredChunkIds).mockResolvedValue(['chunk-1']);
    vi.mocked(geminiEmbeddingService.embedBatch).mockImplementation(async (chunks) =>
      chunks.map((chunk) => ({ chunkId: chunk.chunkId, chunkIndex: chunk.chunkIndex, vector: [0.5, 0.6] }))
    );

    await service.runEmbedding('doc-1');

    expect(vi.mocked(geminiEmbeddingService.embedBatch).mock.calls[0][0]).toEqual([
      expect.objectContaining({ chunkId: 'chunk-2' }),
    ]);
    expect(vectorStoreService.persistValidatedBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        records: [expect.objectContaining({ chunkId: 'chunk-2' })],
      })
    );
    expect(repository.complete).toHaveBeenCalledWith(
      'doc-1',
      expect.objectContaining({ embeddedChunkCount: 2 }),
    );
  });

  it('marks embedding and vector state partial when vector persistence fails after some progress', async () => {
    vi.mocked(vectorStoreService.persistValidatedBatch).mockRejectedValue(new Error('database unavailable'));
    vi.mocked(vectorStoreService.countStored).mockResolvedValue(1);

    await service.runEmbedding('doc-1');

    expect(repository.fail).toHaveBeenCalledWith(
      'doc-1',
      'EMBEDDING_FAILED',
      'Embedding generation failed.',
      { status: 'PARTIALLY_COMPLETED', storedCount: 1, failedCount: 1 }
    );
  });

  it('marks both states failed when nothing was persisted', async () => {
    vi.mocked(vectorStoreService.persistValidatedBatch).mockRejectedValue(new Error('database unavailable'));
    vi.mocked(vectorStoreService.countStored).mockResolvedValue(0);

    await service.runEmbedding('doc-1');

    expect(repository.fail).toHaveBeenCalledWith(
      'doc-1',
      'EMBEDDING_FAILED',
      'Embedding generation failed.',
      { status: 'FAILED', storedCount: 0, failedCount: 2 }
    );
  });

  it('is idempotent only when both Phase 6 metadata and Phase 7 vectors are complete', async () => {
    vi.mocked(repository.findAccessibleById).mockResolvedValue(
      makeDocument({
        embeddingStatus: 'COMPLETED',
        vectorStatus: 'COMPLETED',
        embeddingModel: MODEL,
        embeddingDimensions: DIMENSIONS,
        embeddedChunkCount: 2,
        workspace: { organizationId: 'org-1' },
      }) as never
    );

    const status = await service.enqueue('doc-1', 'user-1', 'generate');

    expect(status.vectorStatus).toBe('COMPLETED');
    expect(repository.claim).not.toHaveBeenCalled();
  });
});
