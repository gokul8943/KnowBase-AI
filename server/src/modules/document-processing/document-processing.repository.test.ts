import type { Document } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../config/prisma';
import { documentProcessingRepository as repository } from './document-processing.repository';

const document = {
  id: 'doc-1',
  organizationId: 'org-1',
  workspaceId: 'ws-1',
  status: 'UPLOADED',
} as Document;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('documentProcessingRepository', () => {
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

  it('atomically claims only NOT_STARTED documents for the first processing run', async () => {
    vi.mocked(prisma.document.updateMany).mockResolvedValue({ count: 1 });
    const staleBefore = new Date('2026-01-01T00:00:00.000Z');

    const claimed = await repository.claim('doc-1', 'process', staleBefore);

    expect(claimed).toBe(true);
    expect(prisma.document.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'doc-1',
          deletedAt: null,
          status: 'UPLOADED',
          processingStatus: 'NOT_STARTED',
        }),
      })
    );
  });

  it('allows retries only for FAILED or stale PROCESSING documents', async () => {
    vi.mocked(prisma.document.updateMany).mockResolvedValue({ count: 1 });
    const staleBefore = new Date('2026-01-01T00:00:00.000Z');

    await repository.claim('doc-1', 'retry', staleBefore);

    expect(prisma.document.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { processingStatus: 'FAILED' },
            { processingStatus: 'PROCESSING', processingStartedAt: { lt: staleBefore } },
          ],
        }),
      })
    );
  });

  it('persists status, counts and structural metadata on completion', async () => {
    vi.mocked(prisma.document.update).mockResolvedValue(document);

    await repository.complete('doc-1', {
      extractedText: 'hello world',
      extractedTextLength: 11,
      extractedWordCount: 2,
      extractionMethod: 'txt-utf-8',
      metadata: { pages: [{ pageNumber: 1, startOffset: 0, endOffset: 11 }] },
      processingStatus: 'COMPLETED',
      extractionStatus: 'COMPLETED',
    });

    expect(prisma.document.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          processingStatus: 'COMPLETED',
          extractionStatus: 'COMPLETED',
          extractedTextLength: 11,
          extractedWordCount: 2,
          extractionError: null,
        }),
      })
    );
  });
});
