import type { DocumentExtractor, ExtractorInput } from '../document-processing.types';

export type { DocumentExtractor, ExtractorInput };
export type SupportedInput = Pick<ExtractorInput, 'mimeType' | 'extension'>;

export const normalizeExtension = (extension: string): string =>
  extension.toLowerCase().replace(/^\./, '');
