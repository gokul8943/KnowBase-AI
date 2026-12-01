import { z } from 'zod';
import { documentIdParamSchema } from '../documents/validators/document.validation';

export const generateEmbeddingsQuerySchema = z.object({
  query: z.object({
    force: z.enum(['true', 'false']).optional(),
  }),
});

export { documentIdParamSchema };

export type GenerateEmbeddingsQuery = z.infer<typeof generateEmbeddingsQuerySchema>;