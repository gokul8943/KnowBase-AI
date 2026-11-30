import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { chunkingController } from './chunking.controller';
import { chunkIdParamSchema, documentIdParamSchema, listChunksQuerySchema } from './chunking.validator';

const router = Router();

router.use(authMiddleware);

/**
 * @openapi
 * /api/documents/{documentId}/chunk:
 *   post:
 *     tags: [Document Chunking]
 *     summary: Generate retrieval chunks for a successfully extracted document
 *     description: Chunk sizes are character-based. tokenCount is a conservative estimate. Concurrent generation is rejected with 409.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *     responses:
 *       202:
 *         description: Chunking claimed and scheduled. Poll chunking-status for the result.
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/ChunkingStatus'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Extraction is incomplete or chunking is already running
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       422:
 *         description: Extracted text is empty or unusable
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
router.post(
  '/:documentId/chunk',
  validate(documentIdParamSchema),
  chunkingController.generate
);

/**
 * @openapi
 * /api/documents/{documentId}/chunking-status:
 *   get:
 *     tags: [Document Chunking]
 *     summary: Get chunking status and statistics
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *     responses:
 *       200:
 *         description: Current chunking status
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/ChunkingStatus'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get(
  '/:documentId/chunking-status',
  validate(documentIdParamSchema),
  chunkingController.getStatus
);

/**
 * @openapi
 * /api/documents/{documentId}/chunks:
 *   get:
 *     tags: [Document Chunking]
 *     summary: List chunks for an authorized document in index order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: pageNumber
 *         schema: { type: integer, minimum: 1 }
 *         description: Optional PDF source-page filter
 *       - in: query
 *         name: sectionTitle
 *         schema: { type: string }
 *         description: Optional case-insensitive section-title filter
 *     responses:
 *       200:
 *         description: Paginated chunks
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/DocumentChunk'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get(
  '/:documentId/chunks',
  validate(documentIdParamSchema),
  validate(listChunksQuerySchema),
  chunkingController.listChunks
);

/**
 * @openapi
 * /api/documents/{documentId}/chunks/{chunkId}:
 *   get:
 *     tags: [Document Chunking]
 *     summary: Get one chunk. The chunk must belong to the authorized document.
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
 *         description: Chunk content and metadata
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/DocumentChunk'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get(
  '/:documentId/chunks/:chunkId',
  validate(chunkIdParamSchema),
  chunkingController.getChunk
);

/**
 * @openapi
 * /api/documents/{documentId}/retry-chunking:
 *   post:
 *     tags: [Document Chunking]
 *     summary: Safely retry failed or stale chunking
 *     description: Existing chunks are only replaced after a complete, validated replacement set is ready.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *     responses:
 *       202:
 *         description: Retry claimed and scheduled
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/ChunkingStatus'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Document is not eligible for retry
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
router.post(
  '/:documentId/retry-chunking',
  validate(documentIdParamSchema),
  chunkingController.retry
);

export { router as chunkingRoutes };
