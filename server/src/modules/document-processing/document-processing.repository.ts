import { prisma } from '../../config/prisma';
import { Prisma } from '@prisma/client';
import type { Document } from '@prisma/client';
import type { ExtractionMetadata, ProcessingMode } from './document-processing.types';

type AccessibleDocument = Document & { workspace: { organizationId: string } };

export interface CompleteProcessingInput {
  extractedText: string;
  extractedTextLength: number;
  extractedWordCount: number;
  extractionMethod: string;
  metadata: ExtractionMetadata;
  processingStatus: 'COMPLETED';
  extractionStatus: 'COMPLETED';
}

export interface FailProcessingInput {
  processingStatus: 'FAILED' | 'REQUIRES_OCR';
  extractionStatus: 'FAILED' | 'REQUIRES_OCR';
  code: string;
  message: string;
}

export const documentProcessingRepository = {
  /**
   * Tenant + workspace check in a single query: the user must be a member of the
   * organization that owns the document's workspace. No orgId is trusted from the client.
   */
  async findAccessibleById(documentId: string, userId: string): Promise<AccessibleDocument | null> {
    return prisma.document.findFirst({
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
        workspace: { select: { organizationId: true } },
      },
    });
  },

  /** Used by the worker boundary after authorization has already happened. */
  async findById(documentId: string): Promise<Document | null> {
    return prisma.document.findUnique({ where: { id: documentId } });
  },

  /**
   * Atomically claims a document. The conditional update prevents two API requests
   * (or a request and a worker) from processing the same document at once.
   */
  async claim(documentId: string, mode: ProcessingMode, staleBefore: Date): Promise<boolean> {
    const claimCondition: Prisma.DocumentWhereInput = mode === 'process'
      ? { processingStatus: 'NOT_STARTED' }
      : {
          OR: [
            { processingStatus: 'FAILED' },
            { processingStatus: 'PROCESSING', processingStartedAt: { lt: staleBefore } },
          ],
        };

    const result = await prisma.document.updateMany({
      where: {
        id: documentId,
        deletedAt: null,
        status: 'UPLOADED',
        ...claimCondition,
      },
      data: {
        processingStatus: 'PROCESSING',
        extractionStatus: 'EXTRACTING',
        processingStartedAt: new Date(),
        processingCompletedAt: null,
        processedAt: null,
        extractionError: null,
        extractedText: null,
        extractedTextLength: null,
        extractedWordCount: null,
        extractionMethod: null,
        extractionMetadata: Prisma.DbNull,
      },
    });

    return result.count === 1;
  },

  async complete(documentId: string, data: CompleteProcessingInput): Promise<Document> {
    const now = new Date();
    return prisma.document.update({
      where: { id: documentId },
      data: {
        processingStatus: data.processingStatus,
        extractionStatus: data.extractionStatus,
        extractedText: data.extractedText,
        extractedTextLength: data.extractedTextLength,
        extractedWordCount: data.extractedWordCount,
        extractionMethod: data.extractionMethod,
        extractionError: null,
        extractionMetadata: data.metadata as Prisma.InputJsonValue,
        processedAt: now,
        processingCompletedAt: now,
      },
    });
  },

  async fail(documentId: string, data: FailProcessingInput): Promise<Document> {
    return prisma.document.update({
      where: { id: documentId },
      data: {
        processingStatus: data.processingStatus,
        extractionStatus: data.extractionStatus,
        extractionError: `${data.code}: ${data.message}`,
        processingCompletedAt: new Date(),
      },
    });
  },
};
