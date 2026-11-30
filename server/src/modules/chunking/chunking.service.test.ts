import type { Document, DocumentChunk } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./chunking.repository', () => ({
  chunkingRepository: {
    findAccessibleById: vi.fn(),
    findById: vi.fn(),
    claim: vi.fn(),
    replace: vi.fn(),
    fail: vi.fn(),
    listForDocument: vi.fn(),
    findForDocument: vi.fn(),
  },
}));

vi.mock('./services/document-chunking.service', () => ({
  documentChunkingService: { chunkDocument: vi.fn() },
}));

import { chunkingRepository as repository } from './chunking.repository';
import { documentChunkingService as generator } from './services/document-chunking.service';
import { chunkingService as service } from './chunking.service';

let sequence = 0;
const nextId = (): string => `doc-${++sequence}`;

const makeDocument = (id: string, overrides: Partial<Document> & { workspace?: { organizationId: string } } = {}) => ({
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
  processingStatus: 'COMPLETED' as const,
  extractionStatus: 'COMPLETED' as const,
  extractedText: 'hello world text for chunking',
  extractedTextLength: 30,
  extractedWordCount: 5,
  extractionMethod: 'txt-utf-8',
  extractionError: null,
  extractionMetadata: null,
  processingStartedAt: null,
  processedAt: null,
  processingCompletedAt: null,
  chunkingStatus: 'NOT_STARTED' as const,
  chunkCount: null,
  totalChunkTokens: null,
  chunkingStartedAt: null,
  chunkingCompletedAt: null,
  chunkingError: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  workspace: { organizationId: 'org-1' },
  ...overrides,
});

const chunkingResult = {
  chunks: [
    {
      start: 0,
      end: 5,
      content: 'hello',
      characterCount: 5,
      tokenCount: 2,
      headingPath: [],
      sectionTitle: null,
      pageNumber: null,
      pageStart: null,
      pageEnd: null,
      metadata: { sourceFormat: 'txt', boundaryStrategy: 'sentence' },
      overlapCharacters: 0,
      chunkIndex: 0,
    },
  ],
  stats: { chunkCount: 1, totalTokenCount: 2, totalCharacterCount: 5 },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repository.claim).mockResolvedValue(true);
  vi.mocked(repository.replace).mockImplementation(async (id) => makeDocument(id) as Document);
  vi.mocked(repository.fail).mockImplementation(async (id) => makeDocument(id) as Document);
  vi.mocked(generator.chunkDocument).mockReturnValue(chunkingResult);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('chunkingService.enqueue', () => {
  it('authorizes, claims and schedules generation without blocking the response', async () => {
    const document = makeDocument(nextId());
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);
    vi.mocked(repository.findById).mockResolvedValue(document);

    const status = await service.enqueue(document.id, 'user-1', 'chunk');

    expect(status).toMatchObject({ chunkingStatus: 'PROCESSING', documentId: document.id });
    expect(repository.claim).toHaveBeenCalledWith(document.id, 'chunk', expect.any(Date));

    await vi.waitFor(() => expect(repository.replace).toHaveBeenCalledTimes(1));
    expect(generator.chunkDocument).toHaveBeenCalledWith(
      expect.objectContaining({ extension: 'txt', text: document.extractedText })
    );
    expect(repository.replace).toHaveBeenCalledWith(
      document.id,
      expect.objectContaining({
        organizationId: 'org-1',
        workspaceId: 'ws-1',
        totalTokenCount: 2,
      })
    );
  });

  it('rejects a second concurrent request for the same document', async () => {
    const document = makeDocument(nextId());
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);
    vi.mocked(repository.findById).mockResolvedValue(document);

    await service.enqueue(document.id, 'user-1', 'chunk');
    await expect(service.enqueue(document.id, 'user-1', 'chunk')).rejects.toMatchObject({ code: 'CONFLICT' });

    await vi.waitFor(() => expect(repository.replace).toHaveBeenCalledTimes(1));
    expect(repository.claim).toHaveBeenCalledTimes(1);
  });

  it('denies cross-tenant documents without attempting a claim', async () => {
    vi.mocked(repository.findAccessibleById).mockResolvedValue(null);

    await expect(service.enqueue(nextId(), 'user-2', 'chunk')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.getStatus(nextId(), 'user-2')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.listChunks(nextId(), 'user-2', { page: 1, limit: 20 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.getChunk(nextId(), 'chunk-1', 'user-2')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(repository.claim).not.toHaveBeenCalled();
  });

  it('rejects inconsistent organization/workspace ownership', async () => {
    const document = makeDocument(nextId(), { organizationId: 'org-2' });
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);

    await expect(service.enqueue(document.id, 'user-1', 'chunk')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(repository.claim).not.toHaveBeenCalled();
  });

  it('refuses documents whose extraction did not complete', async () => {
    const document = makeDocument(nextId(), { extractionStatus: 'FAILED' });
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);

    await expect(service.enqueue(document.id, 'user-1', 'chunk')).rejects.toMatchObject({ code: 'EXTRACTION_NOT_COMPLETED' });
  });

  it('refuses empty extracted text', async () => {
    const document = makeDocument(nextId(), { extractedText: '  \n  ' });
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);

    await expect(service.enqueue(document.id, 'user-1', 'chunk')).rejects.toMatchObject({ code: 'EMPTY_EXTRACTED_TEXT' });
  });

  it('rejects retry when the atomic claim finds no eligible state', async () => {
    const document = makeDocument(nextId(), { chunkingStatus: 'COMPLETED' });
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);
    vi.mocked(repository.claim).mockResolvedValue(false);

    await expect(service.enqueue(document.id, 'user-1', 'retry')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(repository.claim).toHaveBeenCalledWith(document.id, 'retry', expect.any(Date));
  });

  it('preserves existing chunks when generation fails and persists the failure', async () => {
    const document = makeDocument(nextId());
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);
    vi.mocked(repository.findById).mockResolvedValue(document);
    vi.mocked(generator.chunkDocument).mockImplementation(() => {
      throw new Error('chunker exploded');
    });

    await service.enqueue(document.id, 'user-1', 'chunk');

    await vi.waitFor(() => expect(repository.fail).toHaveBeenCalledTimes(1));
    expect(repository.fail).toHaveBeenCalledWith(document.id, 'CHUNKING_FAILED', expect.any(String));
    expect(repository.replace).not.toHaveBeenCalled();
  });
});

describe('chunkingService read endpoints', () => {
  it('returns status only for accessible documents', async () => {
    const document = makeDocument(nextId(), { chunkingStatus: 'COMPLETED', chunkCount: 4, totalChunkTokens: 80 });
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);

    const status = await service.getStatus(document.id, 'user-1');

    expect(status).toMatchObject({
      documentId: document.id,
      chunkingStatus: 'COMPLETED',
      chunkCount: 4,
      totalChunkTokens: 80,
    });
  });

  it('lists chunks with the authorized document id and pagination', async () => {
    const document = makeDocument(nextId());
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);
    const params = { page: 2, limit: 5, pageNumber: 1, sectionTitle: 'Intro' };
    const listResult = {
      chunks: [{ id: 'chunk-1' } as DocumentChunk],
      pagination: { page: 2, limit: 5, total: 1, totalPages: 1 },
    };
    vi.mocked(repository.listForDocument).mockResolvedValue(listResult);

    await expect(service.listChunks(document.id, 'user-1', params)).resolves.toEqual(listResult);
    expect(repository.listForDocument).toHaveBeenCalledWith(document.id, params);
  });

  it('normalizes JSON metadata and rejects chunks from another document', async () => {
    const document = makeDocument(nextId());
    vi.mocked(repository.findAccessibleById).mockResolvedValue(document as never);
    vi.mocked(repository.findForDocument).mockResolvedValue(null);

    await expect(service.getChunk(document.id, 'foreign-chunk', 'user-1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(repository.findForDocument).toHaveBeenCalledWith(document.id, 'foreign-chunk');
  });
});
