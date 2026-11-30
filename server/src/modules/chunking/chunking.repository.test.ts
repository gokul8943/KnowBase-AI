import type { Document, DocumentChunk } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../config/prisma';
import { chunkingRepository as repository } from './chunking.repository';
import type { GeneratedChunk } from './chunking.types';

const document = {
  id: 'doc-1',
  organizationId: 'org-1',
  workspaceId: 'ws-1',
  status: 'UPLOADED',
  chunkingStatus: 'NOT_STARTED',
} as Document;

const chunk: GeneratedChunk = {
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
};

const replaceInput = {
  organizationId: 'org-1',
  workspaceId: 'ws-1',
  chunks: [chunk],
  totalTokenCount: 2,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('chunkingRepository', () => {
  it('only finds documents in an organization the user belongs to', async () => {
    vi.mocked(prisma.document.findFirst).mockResolvedValue(document);

    await repository.findAccessibleById('doc-1', 'user-1');

    expect(prisma.document.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'doc-1',
        deletedAt: null,
        workspace: {
          organization: {
            members: { some: { userId: 'user-1' } },
          },
        },
      },
      include: { workspace: { select: { organizationId: true } } },
    });
  });

  it('atomically claims only extracted NOT_STARTED documents', async () => {
    vi.mocked(prisma.document.updateMany).mockResolvedValue({ count: 1 });
    const staleBefore = new Date('2026-01-01T00:00:00.000Z');

    const claimed = await repository.claim('doc-1', 'chunk', staleBefore);

    expect(claimed).toBe(true);
    expect(prisma.document.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'doc-1',
          deletedAt: null,
          extractionStatus: 'COMPLETED',
          chunkingStatus: 'NOT_STARTED',
        }),
        data: expect.objectContaining({
          chunkingStatus: 'PROCESSING',
          chunkCount: null,
          totalChunkTokens: null,
        }),
      })
    );
  });

  it('allows retries only for FAILED or stale PROCESSING claims', async () => {
    vi.mocked(prisma.document.updateMany).mockResolvedValue({ count: 1 });
    const staleBefore = new Date('2026-01-01T00:00:00.000Z');

    await repository.claim('doc-1', 'retry', staleBefore);

    expect(prisma.document.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { chunkingStatus: 'FAILED' },
            { chunkingStatus: 'PROCESSING', chunkingStartedAt: { lt: staleBefore } },
          ],
        }),
      })
    );
  });

  it('replaces the old chunk set and status in one transaction', async () => {
    const tx = {
      documentChunk: {
        deleteMany: vi.fn().mockResolvedValue({ count: 3 }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      document: { update: vi.fn().mockResolvedValue(document) },
    };
    vi.mocked(prisma.$transaction).mockImplementationOnce((callback) => callback(tx) as never);

    await repository.replace('doc-1', replaceInput);

    expect(tx.documentChunk.deleteMany).toHaveBeenCalledWith({ where: { documentId: 'doc-1' } });
    expect(tx.documentChunk.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            documentId: 'doc-1',
            organizationId: 'org-1',
            workspaceId: 'ws-1',
            chunkIndex: 0,
            content: 'hello',
          }),
        ],
      })
    );
    expect(tx.document.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          chunkingStatus: 'COMPLETED',
          chunkCount: 1,
          totalChunkTokens: 2,
        }),
      })
    );
  });

  it('does not update document status if replacement insertion fails', async () => {
    const tx = {
      documentChunk: {
        deleteMany: vi.fn().mockResolvedValue({ count: 3 }),
        createMany: vi.fn().mockRejectedValue(new Error('insert failed')),
      },
      document: { update: vi.fn().mockResolvedValue(document) },
    };
    vi.mocked(prisma.$transaction).mockImplementationOnce((callback) => callback(tx) as never);

    await expect(repository.replace('doc-1', replaceInput)).rejects.toThrow('insert failed');
    expect(tx.document.update).not.toHaveBeenCalled();
  });

  it('scopes chunk listing to the authorized document with filters and ordering', async () => {
    vi.mocked(prisma.documentChunk.findMany).mockResolvedValue([{ ...chunk, id: 'chunk-1' } as DocumentChunk]);
    vi.mocked(prisma.documentChunk.count).mockResolvedValue(1);

    const result = await repository.listForDocument('doc-1', {
      page: 2,
      limit: 5,
      pageNumber: 3,
      sectionTitle: 'Intro',
    });

    expect(prisma.documentChunk.findMany).toHaveBeenCalledWith({
      where: {
        documentId: 'doc-1',
        pageNumber: 3,
        sectionTitle: { equals: 'Intro', mode: 'insensitive' },
      },
      orderBy: { chunkIndex: 'asc' },
      skip: 5,
      take: 5,
    });
    expect(result.pagination).toEqual({ page: 2, limit: 5, total: 1, totalPages: 1 });
  });

  it('requires both chunk id and document id for individual access', async () => {
    vi.mocked(prisma.documentChunk.findFirst).mockResolvedValue(null);

    await repository.findForDocument('doc-1', 'chunk-1');

    expect(prisma.documentChunk.findFirst).toHaveBeenCalledWith({
      where: { id: 'chunk-1', documentId: 'doc-1' },
    });
  });
});
