import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { embeddingsController } from './embeddings.controller';
import { documentIdParamSchema, generateEmbeddingsQuerySchema } from './embeddings.validator';

const router = Router();
router.use(authMiddleware);

/**
 * @openapi
 * /api/embeddings/documents/{documentId}/generate:
 *   post:
 *     tags: [Embeddings]
 *     summary: Generate Gemini embeddings for a document's chunks (Phase 6, Option A metadata only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *       - in: query
 *         name: force
 *         schema: { type: string, enum: ['true','false'] }
 *         description: Regenerate even if already completed
 *     responses:
 *       202:
 *         description: Embedding generation claimed/scheduled
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Document not ready or embedding already running
 */
router.post(
  '/documents/:documentId/generate',
  validate(documentIdParamSchema),
  validate(generateEmbeddingsQuerySchema),
  embeddingsController.generate
);

/**
 * @openapi
 * /api/embeddings/documents/{documentId}/status:
 *   get:
 *     tags: [Embeddings]
 *     summary: Get embedding generation status for a document
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *     responses:
 *       200:
 *         description: Embedding status
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get('/documents/:documentId/status', validate(documentIdParamSchema), embeddingsController.getStatus);

export { router as embeddingsRoutes };