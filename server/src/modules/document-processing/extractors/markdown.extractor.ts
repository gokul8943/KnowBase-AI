import type { DocumentExtractor, ExtractionResult, ExtractorInput } from '../document-processing.types';
import { normalizeExtension } from './document-extractor.interface';
import { decodeTextBuffer } from './text-decoding';

export class MarkdownExtractor implements DocumentExtractor {
  readonly name = 'markdown';

  supports(input: Pick<ExtractorInput, 'mimeType' | 'extension'>): boolean {
    return normalizeExtension(input.extension) === 'md' || input.mimeType === 'text/markdown';
  }

  async extract({ buffer }: ExtractorInput): Promise<ExtractionResult> {
    const { text, encoding } = decodeTextBuffer(buffer);
    // Markdown syntax is meaningful content: headings, lists and fenced code blocks are kept verbatim.
    return {
      text,
      method: `markdown-${encoding}`,
      metadata: { encoding },
    };
  }
}
