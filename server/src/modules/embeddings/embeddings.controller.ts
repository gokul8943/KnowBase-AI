import crypto from 'crypto';
import type { Request, Response } from 'express';
import { asyncHandler } from '../../shared/utils/asyncHandler';
import { embeddingsService } from './embeddings.service';

const generateRequestId = (req: Request): string =>
  (req.headers['x-request-id'] as string) || crypto.randomUUID();

const withMeta = <T>(data: T, req: Request) => ({
  success: true,
  data,
  meta: { timestamp: new Date().toISOString(), requestId: generateRequestId(req) },
});

export const embeddingsController = {
  generate: asyncHandler(async (req: Request, res: Response) => {
    const force = String(req.query.force ?? 'false') === 'true';
    const status = await embeddingsService.enqueue(req.params.documentId, req.user!.id, 'generate', force);
    res.status(202).json(
      withMeta(
        {
          documentId: status.documentId,
          totalChunks: status.totalChunks ?? 0,
          processedChunks: status.embeddedChunkCount ?? 0,
          failedChunks: 0,
          embeddingModel: status.embeddingModel ?? '',
          dimensions: status.embeddingDimensions ?? 0,
          status: status.embeddingStatus,
          vectorStatus: status.vectorStatus,
          vectorsStored: status.vectorStoredCount ?? 0,
          vectorsFailed: status.vectorFailedCount ?? 0,
        },
        req
      )
    );
  }),

  getStatus: asyncHandler(async (req: Request, res: Response) => {
    const status = await embeddingsService.getStatus(req.params.documentId, req.user!.id);
    res.json(withMeta(status, req));
  }),
};