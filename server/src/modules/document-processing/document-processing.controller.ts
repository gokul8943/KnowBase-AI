import type { Request, Response } from 'express';
import crypto from 'crypto';
import { asyncHandler } from '../../shared/utils/asyncHandler';
import type { ApiResponse } from '../../shared/types';
import { documentProcessingService } from './document-processing.service';

const generateRequestId = (req: Request): string =>
  (req.headers['x-request-id'] as string) || crypto.randomUUID();

export const documentProcessingController = {
  process: asyncHandler(async (req: Request, res: Response) => {
    const status = await documentProcessingService.enqueue(req.params.documentId, req.user!.id, 'process');

    const response: ApiResponse = {
      success: true,
      data: status,
      meta: { timestamp: new Date().toISOString(), requestId: generateRequestId(req) },
    };
    res.status(202).json(response);
  }),

  retry: asyncHandler(async (req: Request, res: Response) => {
    const status = await documentProcessingService.enqueue(req.params.documentId, req.user!.id, 'retry');

    const response: ApiResponse = {
      success: true,
      data: status,
      meta: { timestamp: new Date().toISOString(), requestId: generateRequestId(req) },
    };
    res.status(202).json(response);
  }),

  getStatus: asyncHandler(async (req: Request, res: Response) => {
    const status = await documentProcessingService.getStatus(req.params.documentId, req.user!.id);

    const response: ApiResponse = {
      success: true,
      data: status,
      meta: { timestamp: new Date().toISOString(), requestId: generateRequestId(req) },
    };
    res.json(response);
  }),

  getExtractedContent: asyncHandler(async (req: Request, res: Response) => {
    // `validate` checks/coerces values but does not mutate req.query, so defaults live here too.
    const offset = Number(req.query.offset ?? 0);
    const limit = Number(req.query.limit ?? 20000);
    const content = await documentProcessingService.getExtractedContent(req.params.documentId, req.user!.id, {
      offset,
      limit,
    });

    const response: ApiResponse = {
      success: true,
      data: content,
      meta: { timestamp: new Date().toISOString(), requestId: generateRequestId(req) },
    };
    res.json(response);
  }),
};
