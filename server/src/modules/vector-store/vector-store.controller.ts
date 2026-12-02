import crypto from 'crypto';
import type { Request, Response } from 'express';
import { asyncHandler } from '../../shared/utils/asyncHandler';
import type { ApiResponse } from '../../shared/types';
import { vectorStoreService } from './vector-store.service';

const generateRequestId = (req: Request): string =>
  (req.headers['x-request-id'] as string) || crypto.randomUUID();

const withMeta = <T>(data: T, req: Request): ApiResponse<T> => ({
  success: true,
  data,
  meta: { timestamp: new Date().toISOString(), requestId: generateRequestId(req) },
});

export const vectorStoreController = {
  sync: asyncHandler(async (req: Request, res: Response) => {
    const force = String(req.query.force ?? 'false') === 'true';
    const status = await vectorStoreService.syncDocument(req.params.documentId, req.user!.id, { force });
    res.status(202).json(withMeta(status, req));
  }),

  getStatus: asyncHandler(async (req: Request, res: Response) => {
    const status = await vectorStoreService.getStatus(req.params.documentId, req.user!.id);
    res.json(withMeta(status, req));
  }),

  getStats: asyncHandler(async (req: Request, res: Response) => {
    const stats = await vectorStoreService.getStats(req.params.documentId, req.user!.id);
    res.json(withMeta(stats, req));
  }),

  deleteDocumentVectors: asyncHandler(async (req: Request, res: Response) => {
    const result = await vectorStoreService.deleteDocumentVectors(req.params.documentId, req.user!.id);
    res.json(withMeta(result, req));
  }),

  deleteChunkVector: asyncHandler(async (req: Request, res: Response) => {
    const result = await vectorStoreService.deleteChunkVector(
      req.params.documentId,
      req.params.chunkId,
      req.user!.id
    );
    res.json(withMeta(result, req));
  }),
};
