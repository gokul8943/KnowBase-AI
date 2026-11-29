import type { Document } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../shared/errors/AppError';

vi.mock('./document-processing.repository', () => ({
  documentProcessingRepository: {
    findAccessibleById: vi.fn(),
    findById: vi.fn(),
    claim: vi.fn(),
    complete: vi.fn(),
    fail: vi.fn(),
  },
}));

vi.mock('../documents/storage/cloudinary.storage', () => ({
  cloudinaryStorage: { retrieve: vi.fn() },
}));

vi.mock('./processors/document-processor', () => ({
  documentProcessor: { process: vi.fn() },
}));

import { documentProcessingRepository as repository } from './document-processing.repository';
import { cloudinaryStorage } from '../documents/storage/cloudinary.storage';
import { documentProcessor } from './processors/document-processor';
import { documentProcessingService as service } from './document-processing.service';

let sequence = 0;
const nextId = (): string => `doc-${++sequence}`;

const makeDocument = (id: string, overrides: Partial<Document> = {}) => ({
  id,
  organizationId: 'org-1',
  workspaceId: 'ws-1',
  uploadedById: 'user-1',
  name: 'Notes',
  originalName: 'notes.txt',
  storageProvider: 'cloudinary',
  cloudinaryPublicId: `${id}/notes`,
  cloudinaryResourceType: 'raw',
  mimeType: 'text/plain',
  extension: 'txt',
  size: 16n,
  checksum: 'checksum',
  status: 'UPLOADED' as const,
  errorMessage: null,
  processingStatus: 'NOT_STARTED' as const,
  extractionStatus: 'NOT_STARTED' as const,
  extractedText: null,
  extractedTextLength: null,
  extractedWordCount: null,
  extractionMethod: null,
  extractionError: null,
  extractionMetadata: null,
  processingStartedAt: null,
  processedAt: null,
  processingCompletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  workspace: { organizationId: 'org-1' },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();

  vi.mocked(repository.claim).mockResolvedValue(true);
  vi.mocked(repository.complete).mockImplementation(async (id, _data) => makeDocument(id));
  vi.mocked(repository.fail).mockImplementation(async (id, _data) => makeDocument(id));
  vi.mocked(cloudinaryStorage.retrieve).mockResolvedValue({
    buffer: Buffer.from('hello world text', 'utf8'),
    bytes: 16,
    contentType: 'text/plain',
  });
  vi.mocked(documentProcessor.process).mockResolvedValue({
    text: 'hello world text',
    method: 'txt-utf-8',
    wordCount: 3,
    metadata: {},
  });

  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('documentProcessingService.enqueue', () => {
  it('claims, runs and persists processing without blocking the response', async () => {
    const document = makeDocument(nextId());
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document);
    vi.mocked(repository.findById).mockResolvedValue(document);

    const status = await service.enqueue(document.id, 'user-1', 'process');

    expect(status).toMatchObject({ processingStatus: 'PROCESSING', extractionStatus: 'EXTRACTING' });
    expect(repository.claim).toHaveBeenCalledWith(document.id, 'process', expect.any(Date));

    await vi.waitFor(() => expect(repository.complete).toHaveBeenCalledTimes(1));
    expect(repository.complete).toHaveBeenCalledWith(
      document.id,
      expect.objectContaining({
        extractedText: 'hello world text',
        extractedTextLength: 16,
        extractedWordCount: 3,
        extractionMethod: 'txt-utf-8',
        processingStatus: 'COMPLETED',
      })
    );
  });

  it('prevents duplicate concurrent processing', async () => {
    const document = makeDocument(nextId());
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document);
    vi.mocked(repository.findById).mockResolvedValue(document);

    await service.enqueue(document.id, 'user-1', 'process');
    await expect(service.enqueue(document.id, 'user-1', 'process')).rejects.toMatchObject({ code: 'CONFLICT' });

    await vi.waitFor(() => expect(repository.complete).toHaveBeenCalledTimes(1));
    expect(repository.claim).toHaveBeenCalledTimes(1);
  });

  it('retries failed documents and clears previous errors', async () => {
    const document = makeDocument(nextId(), {
      processingStatus: 'FAILED',
      extractionStatus: 'FAILED',
      extractionError: 'STORAGE_FILE_UNAVAILABLE: temporary failure',
    });
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document);
    vi.mocked(repository.findById).mockResolvedValue(document);

    await service.enqueue(document.id, 'user-1', 'retry');

    expect(repository.claim).toHaveBeenCalledWith(document.id, 'retry', expect.any(Date));
    await vi.waitFor(() => expect(repository.complete).toHaveBeenCalledTimes(1));
  });

  it('persists FAILED when storage retrieval fails', async () => {
    const document = makeDocument(nextId());
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document);
    vi.mocked(repository.findById).mockResolvedValue(document);
    vi.mocked(cloudinaryStorage.retrieve).mockRejectedValue(
      new AppError('STORAGE_FILE_UNAVAILABLE', 'The original file could not be retrieved from storage', 502)
    );

    await service.enqueue(document.id, 'user-1', 'process');

    await vi.waitFor(() => expect(repository.fail).toHaveBeenCalledTimes(1));
    expect(repository.fail).toHaveBeenCalledWith(
      document.id,
      expect.objectContaining({ processingStatus: 'FAILED', code: 'STORAGE_FILE_UNAVAILABLE' })
    );
    expect(repository.complete).not.toHaveBeenCalled();
  });

  it('persists FAILED when the database write fails', async () => {
    const document = makeDocument(nextId());
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document);
    vi.mocked(repository.findById).mockResolvedValue(document);
    vi.mocked(repository.complete).mockRejectedValue(new Error('database unavailable'));

    await service.enqueue(document.id, 'user-1', 'process');

    await vi.waitFor(() => expect(repository.fail).toHaveBeenCalledTimes(1));
    expect(repository.fail).toHaveBeenCalledWith(
      document.id,
      expect.objectContaining({ processingStatus: 'FAILED', code: 'PROCESSING_FAILED' })
    );
  });

  it('denies documents the user cannot access', async () => {
    vi.mocked(repository.findAccessibleById).mockResolvedValue(null);

    await expect(service.enqueue(nextId(), 'user-1', 'process')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.getStatus(nextId(), 'user-1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      service.getExtractedContent(nextId(), 'user-1', { offset: 0, limit: 10 })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(repository.claim).not.toHaveBeenCalled();
  });

  it('rejects inconsistent cross-organization documents', async () => {
    const document = makeDocument(nextId(), { organizationId: 'org-2' });
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document);

    await expect(service.enqueue(document.id, 'user-1', 'process')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(repository.claim).not.toHaveBeenCalled();
  });
});

describe('documentProcessingService.getExtractedContent', () => {
  it('pages through stored text and returns PDF page offsets', async () => {
    const document = makeDocument(nextId(), {
      extractedText: 'abcdefgh',
      extractedTextLength: 8,
      extractedWordCount: 1,
      processingStatus: 'COMPLETED',
      extractionStatus: 'COMPLETED',
      extractionMetadata: {
        pages: [
          { pageNumber: 1, startOffset: 0, endOffset: 3 },
          { pageNumber: 2, startOffset: 5, endOffset: 8 },
        ],
      },
    });
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document);

    const result = await service.getExtractedContent(document.id, 'user-1', { offset: 3, limit: 2 });

    expect(result).toMatchObject({
      content: 'de',
      totalLength: 8,
      offset: 3,
      limit: 2,
      hasMore: true,
      nextOffset: 5,
    });
    expect(result.pages).toHaveLength(2);
  });
});
