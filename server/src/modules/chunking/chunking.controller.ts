import crypto from 'crypto';
import type { Request, Response } from 'express';
import type { DocumentChunk } from '@prisma/client';
import { asyncHandler } from '../../shared/utils/asyncHandler';
import type { ApiResponse, PaginatedResponse } from '../../shared/types';
import { chunkingService } from './chunking.service';

const generateRequestId = (req: Request): string =>
  (req.headers['x-request-id'] as string) || crypto.randomUUID();

const withMeta = <T>(data: T, req: Request): ApiResponse<T> => ({
  success: true,
  data,
  meta: { timestamp: new Date().toISOString(), requestId: generateRequestId(req) },
});

export const chunkingController = {
  generate: asyncHandler(async (req: Request, res: Response) => {
    const status = await chunkingService.enqueue(req.params.documentId, req.user!.id, 'chunk');
    res.status(202).json(withMeta(status, req));
  }),

  retry: asyncHandler(async (req: Request, res: Response) => {
    const status = await chunkingService.enqueue(req.params.documentId, req.user!.id, 'retry');
    res.status(202).json(withMeta(status, req));
  }),

  getStatus: asyncHandler(async (req: Request, res: Response) => {
    const status = await chunkingService.getStatus(req.params.documentId, req.user!.id);
    res.json(withMeta(status, req));
  }),

  listChunks: asyncHandler(async (req: Request, res: Response) => {
    // `validate` coerces but does not mutate req.query, so defaults live here too.
    const result = await chunkingService.listChunks(req.params.documentId, req.user!.id, {
      page: Number(req.query.page ?? 1),
      limit: Number(req.query.limit ?? 20),
      ...(req.query.pageNumber !== undefined ? { pageNumber: Number(req.query.pageNumber) } : {}),
      ...(req.query.sectionTitle !== undefined ? { sectionTitle: String(req.query.sectionTitle) } : {}),
    });

    const response: PaginatedResponse<DocumentChunk> = {
      success: true,
      data: result.chunks,
      meta: {
        timestamp: new Date().toISOString(),
        requestId: generateRequestId(req),
        pagination: result.pagination,
      },
    };
    res.json(response);
  }),

  getChunk: asyncHandler(async (req: Request, res: Response) => {
    const chunk = await chunkingService.getChunk(req.params.documentId, req.params.chunkId, req.user!.id);
    res.json(withMeta(chunk, req));
  }),
};
