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

vi.mock('./chunking.service', () => ({
  chunkingService: {
    enqueue: vi.fn(),
    getStatus: vi.fn(),
    listChunks: vi.fn(),
    getChunk: vi.fn(),
  },
}));

import { app } from '../../app';
import { chunkingService as service } from './chunking.service';

const documentId = 'cabcdefghijklmnopqrstuvwx';
const chunkId = 'cdefghijklmnopqrstuvwxy';

const status = {
  documentId,
  chunkingStatus: 'PROCESSING' as const,
  chunkCount: null,
  totalChunkTokens: null,
  chunkingStartedAt: new Date(),
  chunkingCompletedAt: null,
  chunkingError: null,
};

const chunk = {
  id: chunkId,
  documentId,
  organizationId: 'org-1',
  workspaceId: 'ws-1',
  chunkIndex: 0,
  content: 'hello world',
  tokenCount: 3,
  characterCount: 11,
  pageNumber: null,
  pageStart: null,
  pageEnd: null,
  sectionTitle: null,
  headingPath: [],
  metadata: { sourceFormat: 'txt', boundaryStrategy: 'sentence' },
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(service.enqueue).mockResolvedValue(status);
  vi.mocked(service.getStatus).mockResolvedValue(status);
  vi.mocked(service.listChunks).mockResolvedValue({
    chunks: [chunk],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  });
  vi.mocked(service.getChunk).mockResolvedValue(chunk);
});

describe('chunking routes', () => {
  it('requires authentication on every endpoint', async () => {
    await request(app).post(`/api/documents/${documentId}/chunk`).expect(401);
    await request(app).post(`/api/documents/${documentId}/retry-chunking`).expect(401);
    await request(app).get(`/api/documents/${documentId}/chunking-status`).expect(401);
    await request(app).get(`/api/documents/${documentId}/chunks`).expect(401);
    await request(app).get(`/api/documents/${documentId}/chunks/${chunkId}`).expect(401);
  });

  it('starts chunking and returns the claimed status', async () => {
    const response = await request(app)
      .post(`/api/documents/${documentId}/chunk`)
      .set('Authorization', 'Bearer valid-token')
      .expect(202);

    expect(response.body.success).toBe(true);
    expect(response.body.data.chunkingStatus).toBe('PROCESSING');
    expect(service.enqueue).toHaveBeenCalledWith(documentId, 'user-1', 'chunk');
  });

  it('retries chunking through the same guarded path', async () => {
    await request(app)
      .post(`/api/documents/${documentId}/retry-chunking`)
      .set('Authorization', 'Bearer valid-token')
      .expect(202);

    expect(service.enqueue).toHaveBeenCalledWith(documentId, 'user-1', 'retry');
  });

  it('returns chunking status', async () => {
    const response = await request(app)
      .get(`/api/documents/${documentId}/chunking-status`)
      .set('Authorization', 'Bearer valid-token')
      .expect(200);

    expect(response.body.data.documentId).toBe(documentId);
    expect(service.getStatus).toHaveBeenCalledWith(documentId, 'user-1');
  });

  it('lists chunks with validated pagination metadata', async () => {
    const response = await request(app)
      .get(`/api/documents/${documentId}/chunks?page=2&limit=5&pageNumber=3&sectionTitle=Intro`)
      .set('Authorization', 'Bearer valid-token')
      .expect(200);

    expect(response.body.data).toHaveLength(1);
    expect(response.body.meta.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    expect(service.listChunks).toHaveBeenCalledWith(documentId, 'user-1', {
      page: 2,
      limit: 5,
      pageNumber: 3,
      sectionTitle: 'Intro',
    });
  });

  it('rejects invalid pagination and document ids', async () => {
    await request(app)
      .get(`/api/documents/${documentId}/chunks?limit=0`)
      .set('Authorization', 'Bearer valid-token')
      .expect(400);
    await request(app)
      .get(`/api/documents/${documentId}/chunks?limit=101`)
      .set('Authorization', 'Bearer valid-token')
      .expect(400);
    await request(app)
      .post('/api/documents/not-a-cuid/chunk')
      .set('Authorization', 'Bearer valid-token')
      .expect(400);
  });

  it('returns a single chunk scoped to the authorized document', async () => {
    const response = await request(app)
      .get(`/api/documents/${documentId}/chunks/${chunkId}`)
      .set('Authorization', 'Bearer valid-token')
      .expect(200);

    expect(response.body.data.id).toBe(chunkId);
    expect(service.getChunk).toHaveBeenCalledWith(documentId, chunkId, 'user-1');
  });

  it('rejects an invalid chunk id', async () => {
    await request(app)
      .get(`/api/documents/${documentId}/chunks/not-a-cuid`)
      .set('Authorization', 'Bearer valid-token')
      .expect(400);
  });
});
