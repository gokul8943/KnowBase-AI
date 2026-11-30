import { z } from 'zod';
import { documentIdParamSchema } from '../documents/validators/document.validation';

export const chunkIdParamSchema = z.object({
  params: z.object({
    documentId: z.string().cuid('Invalid document ID'),
    chunkId: z.string().cuid('Invalid chunk ID'),
  }),
});

export const listChunksQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    pageNumber: z.coerce.number().int().positive().optional(),
    sectionTitle: z.string().trim().min(1).max(200).optional(),
  }),
});

export { documentIdParamSchema };

export type ChunkIdParam = z.infer<typeof chunkIdParamSchema>;
export type ListChunksQuery = z.infer<typeof listChunksQuerySchema>;
