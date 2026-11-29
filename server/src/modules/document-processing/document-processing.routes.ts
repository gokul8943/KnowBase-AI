import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { documentProcessingController } from './document-processing.controller';
import { documentIdParamSchema, extractedContentQuerySchema } from './document-processing.validator';

const router = Router();

router.use(authMiddleware);

/**
 * @openapi
 * /api/documents/{documentId}/process:
 *   post:
 *     tags: [Document Processing]
 *     summary: Start text extraction for an uploaded document
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *     responses:
 *       202:
 *         description: Processing claimed and scheduled. Poll processing-status for the result.
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/ProcessingStatus'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Document is not uploaded or processing is already running
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       415:
 *         description: Unsupported document format
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
router.post(
  '/:documentId/process',
  validate(documentIdParamSchema),
  documentProcessingController.process
);

/**
 * @openapi
 * /api/documents/{documentId}/processing-status:
 *   get:
 *     tags: [Document Processing]
 *     summary: Get processing and extraction status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *     responses:
 *       200:
 *         description: Current processing status
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/ProcessingStatus'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get(
  '/:documentId/processing-status',
  validate(documentIdParamSchema),
  documentProcessingController.getStatus
);

/**
 * @openapi
 * /api/documents/{documentId}/extracted-content:
 *   get:
 *     tags: [Document Processing]
 *     summary: Read a page of extracted text (authorized tenant/workspace members only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/DocumentIdParam'
 *       - in: query
 *         name: offset
 *         schema: { type: integer, minimum: 0, default: 0 }
 *         description: Character offset within the extracted text
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100000, default: 20000 }
 *         description: Maximum number of characters to return
 *     responses:
 *       200:
 *         description: Extracted text page
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/ExtractedContent'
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
  '/:documentId/extracted-content',
  validate(documentIdParamSchema),
  validate(extractedContentQuerySchema),
  documentProcessingController.getExtractedContent
);

/**
 * @openapi
 * /api/documents/{documentId}/retry-processing:
 *   post:
 *     tags: [Document Processing]
 *     summary: Retry a failed or stale processing job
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
 *                       $ref: '#/components/schemas/ProcessingStatus'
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
  '/:documentId/retry-processing',
  validate(documentIdParamSchema),
  documentProcessingController.retry
);

export { router as documentProcessingRoutes };
