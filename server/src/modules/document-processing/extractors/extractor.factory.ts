import { AppError } from '../../../shared/errors/AppError';
import type { DocumentExtractor } from '../document-processing.types';
import { normalizeExtension } from './document-extractor.interface';
import { PdfExtractor } from './pdf.extractor';
import { DocxExtractor } from './docx.extractor';
import { MarkdownExtractor } from './markdown.extractor';
import { TxtExtractor } from './txt.extractor';
import { CsvExtractor } from './csv.extractor';

export class ExtractorFactory {
  private readonly extractors: DocumentExtractor[] = [
    new PdfExtractor(),
    new DocxExtractor(),
    // Markdown is checked before TXT so .md files keep their structure-aware extractor.
    new MarkdownExtractor(),
    new TxtExtractor(),
    new CsvExtractor(),
  ];

  getExtractor(extension: string, mimeType: string): DocumentExtractor {
    const input = { extension: normalizeExtension(extension), mimeType };
    const extractor = this.extractors.find((candidate) => candidate.supports(input));

    if (!extractor) {
      throw new AppError('UNSUPPORTED_FORMAT', 'This document format is not supported for text extraction.', 415);
    }

    return extractor;
  }
}

export const extractorFactory = new ExtractorFactory();
