import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../../middleware/auth', () => ({
  authMiddleware: (req: Request, res: Response, next: NextFunction): void => {
    if (req.headers.authorization !== 'Bearer valid-token') {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
      return;
    }
    (req as Request & { user: { id: string } }).user = { id: 'user-1' };
    next();
  },
}));

vi.mock('./document-processing.service', () => ({
  documentProcessingService: {
    enqueue: vi.fn(),
    getStatus: vi.fn(),
    getExtractedContent: vi.fn(),
  },
}));

import { app } from '../../app';
import { documentProcessingService as service } from './document-processing.service';

const status = {
  documentId: 'cabcdefghijklmnopqrstuvwx',
  processingStatus: 'PROCESSING' as const,
  extractionStatus: 'EXTRACTING' as const,
  extractedTextLength: null,
  extractedWordCount: null,
  processingStartedAt: new Date(),
  processingCompletedAt: null,
  extractionError: null,
  extractionMethod: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(service.enqueue).mockResolvedValue(status);
  vi.mocked(service.getStatus).mockResolvedValue(status);
  vi.mocked(service.getExtractedContent).mockResolvedValue({
    documentId: 'cabcdefghijklmnopqrstuvwx',
    content: 'hello world',
    totalLength: 11,
    offset: 0,
    limit: 20,
    hasMore: false,
    nextOffset: null,
    processingStatus: 'COMPLETED',
    extractedWordCount: 2,
  });
});

describe('document processing routes', () => {
  it('requires authentication', async () => {
    await request(app).post('/api/documents/cabcdefghijklmnopqrstuvwx/process').expect(401);
  });

  it('starts processing and reports the claimed status', async () => {
    const response = await request(app)
      .post('/api/documents/cabcdefghijklmnopqrstuvwx/process')
      .set('Authorization', 'Bearer valid-token')
      .expect(202);

    expect(response.body.success).toBe(true);
    expect(response.body.data.processingStatus).toBe('PROCESSING');
    expect(service.enqueue).toHaveBeenCalledWith('cabcdefghijklmnopqrstuvwx', 'user-1', 'process');
  });

  it('retries processing', async () => {
    await request(app)
      .post('/api/documents/cabcdefghijklmnopqrstuvwx/retry-processing')
      .set('Authorization', 'Bearer valid-token')
      .expect(202);

    expect(service.enqueue).toHaveBeenCalledWith('cabcdefghijklmnopqrstuvwx', 'user-1', 'retry');
  });

  it('returns processing status and extracted content', async () => {
    const statusResponse = await request(app)
      .get('/api/documents/cabcdefghijklmnopqrstuvwx/processing-status')
      .set('Authorization', 'Bearer valid-token')
      .expect(200);
    expect(statusResponse.body.data.documentId).toBe('cabcdefghijklmnopqrstuvwx');

    const contentResponse = await request(app)
      .get('/api/documents/cabcdefghijklmnopqrstuvwx/extracted-content?offset=0&limit=20')
      .set('Authorization', 'Bearer valid-token')
      .expect(200);
    expect(contentResponse.body.data.content).toBe('hello world');
    expect(service.getExtractedContent).toHaveBeenCalledWith('cabcdefghijklmnopqrstuvwx', 'user-1', { offset: 0, limit: 20 });
  });

  it('rejects invalid content pagination', async () => {
    await request(app)
      .get('/api/documents/cabcdefghijklmnopqrstuvwx/extracted-content?limit=0')
      .set('Authorization', 'Bearer valid-token')
      .expect(400);
  });
});
