import { extractorFactory } from '../extractors/extractor.factory';
import type {
  ExtractionMetadata,
  ExtractorInput,
  PageOffset,
} from '../document-processing.types';
import { cleanText, countWords } from './text-cleaner';
import { validateExtractedContent } from './content-validator';

export interface ProcessedDocument {
  text: string;
  method: string;
  wordCount: number;
  metadata: ExtractionMetadata;
}

/**
 * Pure extraction + cleaning + validation boundary. It has no database or storage
 * dependencies, so the same code can be called from an HTTP handler today or a
 * BullMQ worker in Phase 12 without rewriting extraction logic.
 */
export const documentProcessor = {
  async process(input: ExtractorInput): Promise<ProcessedDocument> {
    const extractor = extractorFactory.getExtractor(input.extension, input.mimeType);
    const extracted = await extractor.extract(input);

    const pageCount = typeof extracted.metadata?.pageCount === 'number'
      ? extracted.metadata.pageCount
      : undefined;

    let text: string;
    let pageOffsets: PageOffset[] | undefined;

    if (extracted.pages?.length) {
      // Clean each page separately so stored offsets point at exact page boundaries.
      text = '';
      pageOffsets = [];

      for (const page of extracted.pages) {
        const pageText = cleanText(page.text);
        if (!pageText) continue;

        if (text) {
          text += '\n\n';
        }
        const startOffset = text.length;
        text += pageText;
        pageOffsets.push({ pageNumber: page.pageNumber, startOffset, endOffset: text.length });
      }
    } else {
      text = cleanText(extracted.text);
    }

    validateExtractedContent({ text, extension: input.extension, pageCount });

    const metadata: ExtractionMetadata = {
      ...extracted.metadata,
      ...(extracted.warnings?.length ? { warnings: extracted.warnings } : {}),
      ...(pageOffsets ? { pages: pageOffsets, pageCount: pageCount ?? pageOffsets.length } : {}),
    };

    return {
      text,
      method: extracted.method,
      wordCount: countWords(text),
      metadata,
    };
  },
};
