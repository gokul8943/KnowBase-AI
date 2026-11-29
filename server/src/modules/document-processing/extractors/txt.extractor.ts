import type { DocumentExtractor, ExtractionResult, ExtractorInput } from '../document-processing.types';
import { normalizeExtension } from './document-extractor.interface';
import { decodeTextBuffer } from './text-decoding';

export class TxtExtractor implements DocumentExtractor {
  readonly name = 'txt';

  supports(input: Pick<ExtractorInput, 'mimeType' | 'extension'>): boolean {
    return normalizeExtension(input.extension) === 'txt' || input.mimeType === 'text/plain';
  }

  async extract({ buffer }: ExtractorInput): Promise<ExtractionResult> {
    const { text, encoding } = decodeTextBuffer(buffer);
    return {
      text,
      method: `txt-${encoding}`,
      metadata: { encoding },
    };
  }
}
