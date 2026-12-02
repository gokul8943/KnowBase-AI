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

vi.mock('./vector-store.service', () => ({
  vectorStoreService: {
    syncDocument: vi.fn(),
    getStatus: vi.fn(),
    getStats: vi.fn(),
    deleteDocumentVectors: vi.fn(),
    deleteChunkVector: vi.fn(),
  },
}));

import { app } from '../../app';
import { vectorStoreService as service } from './vector-store.service';

const documentId = 'cabcdefghijklmnopqrstuvwx';
const chunkId = 'cdefghijklmnopqrstuvwxy';

const status = {
  documentId,
  vectorStatus: 'PROCESSING' as const,
  totalChunks: 2,
  embeddedChunkCount: 2,
  vectorStoredCount: 1,
  vectorFailedCount: 1,
  embeddingModel: 'gemini-embedding-001',
  embeddingDimensions: 1536,
  vectorStartedAt: new Date(),
  vectorCompletedAt: null,
  vectorError: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(service.syncDocument).mockResolvedValue(status);
  vi.mocked(service.getStatus).mockResolvedValue(status);
  vi.mocked(service.getStats).mockResolvedValue({
    ...status,
    organizationId: 'org-1',
    models: [
      {
        embeddingModel: 'gemini-embedding-001',
        dimensions: 1536,
        vectorCount: 1,
        lastStoredAt: new Date(),
      },
    ],
    isComplete: false,
  });
  vi.mocked(service.deleteDocumentVectors).mockResolvedValue({
    documentId,
    deletedCount: 2,
    vectorStatus: 'PENDING',
  });
  vi.mocked(service.deleteChunkVector).mockResolvedValue({
    documentId,
    deletedCount: 1,
    vectorStatus: 'PARTIALLY_COMPLETED',
  });
});

describe('vector-store routes', () => {
  it('requires authentication on every endpoint', async () => {
    await request(app).post(`/api/vector-store/documents/${documentId}/sync`).expect(401);
    await request(app).get(`/api/vector-store/documents/${documentId}/status`).expect(401);
    await request(app).get(`/api/vector-store/documents/${documentId}/stats`).expect(401);
    await request(app).delete(`/api/vector-store/documents/${documentId}/chunks/${chunkId}`).expect(401);
    await request(app).delete(`/api/vector-store/documents/${documentId}`).expect(401);
  });

  it('schedules sync and forwards the force flag', async () => {
    const response = await request(app)
      .post(`/api/vector-store/documents/${documentId}/sync?force=true`)
      .set('Authorization', 'Bearer valid-token')
      .expect(202);

    expect(response.body.success).toBe(true);
    expect(response.body.data.vectorStatus).toBe('PROCESSING');
    expect(service.syncDocument).toHaveBeenCalledWith(documentId, 'user-1', { force: true });
  });

  it('returns status and statistics without vector arrays', async () => {
    const statusResponse = await request(app)
      .get(`/api/vector-store/documents/${documentId}/status`)
      .set('Authorization', 'Bearer valid-token')
      .expect(200);
    const statsResponse = await request(app)
      .get(`/api/vector-store/documents/${documentId}/stats`)
      .set('Authorization', 'Bearer valid-token')
      .expect(200);

    expect(statusResponse.body.data.vectorStoredCount).toBe(1);
    expect(statusResponse.body.data).not.toHaveProperty('embedding');
    expect(statsResponse.body.data.models[0].vectorCount).toBe(1);
    expect(statsResponse.body.data).not.toHaveProperty('embedding');
  });

  it('deletes document and chunk vectors through authorized service methods', async () => {
    const documentResponse = await request(app)
      .delete(`/api/vector-store/documents/${documentId}`)
      .set('Authorization', 'Bearer valid-token')
      .expect(200);
    const chunkResponse = await request(app)
      .delete(`/api/vector-store/documents/${documentId}/chunks/${chunkId}`)
      .set('Authorization', 'Bearer valid-token')
      .expect(200);

    expect(documentResponse.body.data.deletedCount).toBe(2);
    expect(chunkResponse.body.data.deletedCount).toBe(1);
    expect(service.deleteDocumentVectors).toHaveBeenCalledWith(documentId, 'user-1');
    expect(service.deleteChunkVector).toHaveBeenCalledWith(documentId, chunkId, 'user-1');
  });

  it('validates path ids', async () => {
    await request(app)
      .post('/api/vector-store/documents/not-a-cuid/sync')
      .set('Authorization', 'Bearer valid-token')
      .expect(400);
  });
});
