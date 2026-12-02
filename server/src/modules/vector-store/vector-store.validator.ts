import { z } from 'zod';
import { documentIdParamSchema } from '../documents/validators/document.validation';

export const syncVectorsQuerySchema = z.object({
  query: z.object({
    force: z.enum(['true', 'false']).optional(),
  }),
});

export const documentChunkParamSchema = z.object({
  params: z.object({
    documentId: z.string().cuid('Invalid document ID'),
    chunkId: z.string().cuid('Invalid chunk ID'),
  }),
});

export { documentIdParamSchema };

export type SyncVectorsQuery = z.infer<typeof syncVectorsQuerySchema>;
export type DocumentChunkParam = z.infer<typeof documentChunkParamSchema>;
