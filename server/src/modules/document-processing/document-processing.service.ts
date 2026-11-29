import { config } from '../../config';
import { cloudinaryStorage } from '../documents/storage/cloudinary.storage';
import { AppError, ConflictError, NotFoundError, AuthorizationError } from '../../shared/errors/AppError';
import { documentProcessingRepository as repository } from './document-processing.repository';
import { documentProcessor } from './processors/document-processor';
import { extractorFactory } from './extractors/extractor.factory';
import type {
  ExtractedContentResponse,
  ExtractionMetadata,
  ProcessingMode,
  ProcessingStatusResponse,
} from './document-processing.types';
import type { Document } from '@prisma/client';

/** In-process guard. Phase 12 can replace it with a queue-owned lease without touching extraction code. */
const activeProcessing = new Set<string>();

const toStatusResponse = (document: Document): ProcessingStatusResponse => ({
  documentId: document.id,
  processingStatus: document.processingStatus,
  extractionStatus: document.extractionStatus,
  extractedTextLength: document.extractedTextLength,
  extractedWordCount: document.extractedWordCount,
  processingStartedAt: document.processingStartedAt,
  processingCompletedAt: document.processingCompletedAt,
  extractionError: document.extractionError,
  extractionMethod: document.extractionMethod,
});

const isRetryableErrorCode = (code: string): boolean =>
  code === 'REQUIRES_OCR' || code === 'SCANNED_PDF' || code === 'EMPTY_PDF';

export const documentProcessingService = {
  /**
   * Authorizes, claims and schedules processing. Does not wait for extraction to finish.
   * A 202 response means the claim succeeded, not that text has been persisted yet.
   */
  async enqueue(documentId: string, userId: string, mode: ProcessingMode): Promise<ProcessingStatusResponse> {
    const document = await repository.findAccessibleById(documentId, userId);
    if (!document) throw new NotFoundError('Document');
    if (document.organizationId !== document.workspace.organizationId) {
      throw new AuthorizationError('Document organization and workspace do not match');
    }
    if (document.status !== 'UPLOADED') {
      throw new AppError('DOCUMENT_NOT_UPLOADED', 'Only uploaded documents can be processed.', 409);
    }

    // Validate the format before claiming the job.
    extractorFactory.getExtractor(document.extension, document.mimeType);

    if (activeProcessing.has(documentId)) {
      throw new ConflictError('This document is already being processed');
    }

    const staleBefore = new Date(Date.now() - config.processing.timeoutMs * 2);
    const claimed = await repository.claim(documentId, mode, staleBefore);
    if (!claimed) {
      throw new ConflictError(
        mode === 'retry'
          ? 'This document cannot be retried. Only failed or stale processing jobs are eligible.'
          : 'Processing has already been started for this document'
      );
    }

    if (mode === 'retry' && document.extractionError) {
      // Keep a lightweight audit trail of the previous failure; never log document content.
      console.info(`[document-processing] retrying ${documentId}; previous error: ${document.extractionError}`);
    }

    activeProcessing.add(documentId);
    // Keep the HTTP response fast: extraction starts on the next event-loop tick.
    setImmediate(() => {
      void documentProcessingService.runProcessing(documentId).finally(() => {
        activeProcessing.delete(documentId);
      });
    });

    return toStatusResponse({
      ...document,
      processingStatus: 'PROCESSING',
      extractionStatus: 'EXTRACTING',
      processingStartedAt: new Date(),
      processingCompletedAt: null,
      extractionError: null,
    });
  },

  /**
   * Worker boundary: given an already-authorized document id, retrieves, extracts,
   * validates and persists text. Safe to call from a future background worker.
   */
  async runProcessing(documentId: string): Promise<void> {
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        expired = true;
        reject(new AppError('PROCESSING_TIMEOUT', 'Document processing exceeded the configured timeout.', 504));
      }, config.processing.timeoutMs);
    });

    const perform = async (): Promise<void> => {
      const document = await repository.findById(documentId);
      if (!document || document.deletedAt || document.status !== 'UPLOADED') {
        throw new AppError('DOCUMENT_UNAVAILABLE', 'The document is no longer available for processing.', 409);
      }

      // No temporary files are written: the file is streamed into a bounded buffer and released after use.
      const file = await cloudinaryStorage.retrieve({
        publicId: document.cloudinaryPublicId,
        resourceType: document.cloudinaryResourceType,
        maxBytes: config.processing.maxFileSizeMb * 1024 * 1024,
        timeoutMs: config.processing.timeoutMs,
      });

      const processed = await documentProcessor.process({
        buffer: file.buffer,
        mimeType: document.mimeType,
        extension: document.extension,
        originalName: document.originalName,
      });

      if (expired) {
        throw new AppError('PROCESSING_TIMEOUT', 'Document processing exceeded the configured timeout.', 504);
      }

      // The timeout covers retrieval + extraction; do not let it interrupt persistence and
      // leave a half-written status. Failures in the write below are still persisted as FAILED.
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }

      await repository.complete(documentId, {
        extractedText: processed.text,
        extractedTextLength: processed.text.length,
        extractedWordCount: processed.wordCount,
        extractionMethod: processed.method,
        metadata: processed.metadata as ExtractionMetadata,
        processingStatus: 'COMPLETED',
        extractionStatus: 'COMPLETED',
      });

      console.info(`[document-processing] completed ${documentId} (${processed.method}, ${processed.text.length} chars)`);
    };

    try {
      await Promise.race([perform(), timeout]);
    } catch (error) {
      const appError = error instanceof AppError
        ? error
        : new AppError('PROCESSING_FAILED', 'Document processing failed.', 500);

      const requiresOcr = isRetryableErrorCode(appError.code);
      try {
        await repository.fail(documentId, {
          processingStatus: requiresOcr ? 'REQUIRES_OCR' : 'FAILED',
          extractionStatus: requiresOcr ? 'REQUIRES_OCR' : 'FAILED',
          code: appError.code,
          message: appError.message,
        });
      } catch (persistError) {
        console.error(`[document-processing] could not persist failure for ${documentId}:`, persistError instanceof Error ? persistError.message : 'unknown error');
      }

      // Never log extracted content or raw library stack traces.
      console.error(`[document-processing] failed ${documentId}: ${appError.code}: ${appError.message}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  async getStatus(documentId: string, userId: string): Promise<ProcessingStatusResponse> {
    const document = await repository.findAccessibleById(documentId, userId);
    if (!document) throw new NotFoundError('Document');
    return toStatusResponse(document);
  },

  async getExtractedContent(
    documentId: string,
    userId: string,
    { offset, limit }: { offset: number; limit: number }
  ): Promise<ExtractedContentResponse> {
    const document = await repository.findAccessibleById(documentId, userId);
    if (!document) throw new NotFoundError('Document');

    const text = document.extractedText ?? '';
    const content = text.slice(offset, offset + limit);
    const nextOffset = offset + content.length;

    let pages: Array<{ pageNumber: number; startOffset: number; endOffset: number }> | undefined;
    if (document.extractionMetadata && typeof document.extractionMetadata === 'object') {
      const metadata = document.extractionMetadata as ExtractionMetadata;
      if (Array.isArray(metadata.pages)) pages = metadata.pages;
    }

    return {
      documentId,
      content,
      totalLength: text.length,
      offset,
      limit,
      hasMore: nextOffset < text.length,
      nextOffset: nextOffset < text.length ? nextOffset : null,
      processingStatus: document.processingStatus,
      extractedWordCount: document.extractedWordCount,
      ...(pages ? { pages } : {}),
    };
  },
};
