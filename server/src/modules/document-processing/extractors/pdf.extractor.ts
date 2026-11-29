import { PDFParse } from 'pdf-parse';
import { AppError } from '../../../shared/errors/AppError';
import type { DocumentExtractor, ExtractionResult, ExtractorInput } from '../document-processing.types';
import { mapExtractionError } from './extractor.errors';
import { normalizeExtension } from './document-extractor.interface';

/**
 * Extracts text page by page so page numbers can be stored as offsets for future citations.
 * Image-only pages produce no text and are reported through `pages`/empty text; OCR is not
 * performed in Phase 4.
 */
export class PdfExtractor implements DocumentExtractor {
  readonly name = 'pdf';

  supports(input: Pick<ExtractorInput, 'mimeType' | 'extension'>): boolean {
    return normalizeExtension(input.extension) === 'pdf' || input.mimeType === 'application/pdf';
  }

  async extract({ buffer }: ExtractorInput): Promise<ExtractionResult> {
    let parser: PDFParse | undefined;

    try {
      parser = new PDFParse({ data: new Uint8Array(buffer), verbosity: 0 });
      const result = await parser.getText();

      const pages = result.pages
        .map((page) => ({ pageNumber: page.num, text: page.text || '' }))
        .sort((a, b) => a.pageNumber - b.pageNumber);

      // Joining pages with a consistent separator lets the processor build exact page offsets.
      const text = pages.map((page) => page.text).join('\n\n') || result.text || '';

      return {
        text,
        method: 'pdf-parse',
        pages,
        metadata: { pageCount: result.total || pages.length },
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw mapExtractionError(error, 'PDF');
    } finally {
      if (parser) {
        await parser.destroy().catch(() => undefined);
      }
    }
  }
}
