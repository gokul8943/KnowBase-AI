import mammoth from 'mammoth';
import { AppError } from '../../../shared/errors/AppError';
import type { DocumentExtractor, ExtractionResult, ExtractorInput } from '../document-processing.types';
import { mapExtractionError } from './extractor.errors';
import { normalizeExtension } from './document-extractor.interface';

const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const decodeEntities = (value: string): string =>
  value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, decimal: string) => String.fromCodePoint(parseInt(decimal, 10)));

const stripTags = (value: string): string => decodeEntities(value.replace(/<[^>]*>/g, ''));

/**
 * Mammoth returns semantic HTML. Convert it to plain text while keeping headings,
 * lists and table cells readable instead of flattening the document into one paragraph.
 */
export const htmlToReadableText = (html: string): string => {
  const withoutNoise = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<head[\s\S]*?<\/head>/gi, '');

  return withoutNoise
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_match, level: string, inner: string) => `\n\n${'#'.repeat(Number(level))} ${stripTags(inner)}\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_match, inner: string) => `\n- ${stripTags(inner)}`)
    .replace(/<td[^>]*>([\s\S]*?)<\/td>/gi, (_match, inner: string) => ` ${stripTags(inner)} |`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|table|ul|ol|h[1-6])>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

export class DocxExtractor implements DocumentExtractor {
  readonly name = 'docx';

  supports(input: Pick<ExtractorInput, 'mimeType' | 'extension'>): boolean {
    return normalizeExtension(input.extension) === 'docx' || input.mimeType === DOCX_MIME_TYPE;
  }

  async extract({ buffer }: ExtractorInput): Promise<ExtractionResult> {
    try {
      const converted = await mammoth.convertToHtml({ buffer });
      let text = htmlToReadableText(converted.value);

      if (!text) {
        // Rare DOCX files without usable paragraphs still have text boxes / raw runs.
        const raw = await mammoth.extractRawText({ buffer });
        text = raw.value.trim();
      }

      const warnings = converted.messages
        .filter((message) => message.type === 'warning')
        .map((message) => message.message);

      return {
        text,
        method: 'mammoth',
        metadata: { warnings },
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw mapExtractionError(error, 'DOCX document');
    }
  }
}
