import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { vectorStoreController } from './vector-store.controller';
import {
  documentChunkParamSchema,
  documentIdParamSchema,
  syncVectorsQuerySchema,
} from './vector-store.validator';

const router = Router();
router.use(authMiddleware);

/**
 * @openapi
 * /api/vector-store/documents/{documentId}/sync:
 *   post:
 *     tags: [Vector Store]
 *     summary: Generate missing embeddings and persist validated vectors (Phase 7)
 *     description: Reuses the Phase 6 Gemini service. Idempotent; already stored chunks are skipped unless force=true.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *       - in: query
 *         name: force
 *         schema: { type: string, enum: ['true', 'false'] }
 *         description: Regenerate and replace all vectors for the configured model
 *     responses:
 *       202:
 *         description: Synchronization claimed and scheduled
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/VectorStoreStatus'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Document not ready or vector synchronization already running
 */
router.post(
  '/documents/:documentId/sync',
  validate(documentIdParamSchema),
  validate(syncVectorsQuerySchema),
  vectorStoreController.sync
);

/**
 * @openapi
 * /api/vector-store/documents/{documentId}/status:
 *   get:
 *     tags: [Vector Store]
 *     summary: Get vector persistence progress
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *     responses:
 *       200:
 *         description: Vector storage status without embedding arrays
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/VectorStoreStatus'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get(
  '/documents/:documentId/status',
  validate(documentIdParamSchema),
  vectorStoreController.getStatus
);

/**
 * @openapi
 * /api/vector-store/documents/{documentId}/stats:
 *   get:
 *     tags: [Vector Store]
 *     summary: Get vector storage statistics grouped by embedding model
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *     responses:
 *       200:
 *         description: Vector counts and model metadata
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/VectorStoreStats'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get(
  '/documents/:documentId/stats',
  validate(documentIdParamSchema),
  vectorStoreController.getStats
);

/**
 * @openapi
 * /api/vector-store/documents/{documentId}/chunks/{chunkId}:
 *   delete:
 *     tags: [Vector Store]
 *     summary: Delete one chunk's vector
 *     description: Requires OWNER, ADMIN, or the document uploader.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *       - in: path
 *         name: chunkId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Vector deleted
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/DeleteVectorsResponse'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.delete(
  '/documents/:documentId/chunks/:chunkId',
  validate(documentChunkParamSchema),
  vectorStoreController.deleteChunkVector
);

/**
 * @openapi
 * /api/vector-store/documents/{documentId}:
 *   delete:
 *     tags: [Vector Store]
 *     summary: Delete all vectors for a document
 *     description: Requires OWNER, ADMIN, or the document uploader.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *     responses:
 *       200:
 *         description: All vectors deleted and vector status reset to PENDING
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/DeleteVectorsResponse'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Vector synchronization is currently running
 */
router.delete(
  '/documents/:documentId',
  validate(documentIdParamSchema),
  vectorStoreController.deleteDocumentVectors
);

export { router as vectorStoreRoutes };
