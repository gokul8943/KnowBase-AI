import { z } from 'zod';
import { config } from '../../config';
import { documentIdParamSchema } from '../documents/validators/document.validation';

export const extractedContentQuerySchema = z.object({
  query: z.object({
    offset: z.coerce.number().int().nonnegative().default(0),
    limit: z.coerce
      .number()
      .int()
      .positive()
      .max(config.processing.extractedContentMaxChars)
      .default(20000),
  }),
});

export { documentIdParamSchema };

export type DocumentIdParam = z.infer<typeof documentIdParamSchema>;
export type ExtractedContentQuery = z.infer<typeof extractedContentQuerySchema>;
