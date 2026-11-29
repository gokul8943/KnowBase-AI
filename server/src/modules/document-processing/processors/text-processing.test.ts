import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../../../config';
import { documentProcessor } from './document-processor';
import { countWords, cleanText } from './text-cleaner';
import { normalizeText } from './text-normalizer';
import { validateExtractedContent } from './content-validator';

const fixture = (name: string): Buffer => readFileSync(new URL(`../__fixtures__/${name}`, import.meta.url));

const originalMaxLength = config.processing.maxExtractedTextLength;

afterEach(() => {
  config.processing.maxExtractedTextLength = originalMaxLength;
});

describe('text cleaning and normalization', () => {
  it('normalizes line endings and collapses excessive blank lines', () => {
    expect(normalizeText('one\r\n\r\n\r\n\r\ntwo')).toBe('one\n\ntwo');
  });

  it('removes invisible control characters but preserves indentation and code fences', () => {
    const result = normalizeText('  indented\u0000 text\n\n```js\n  const value = 1;  \n```');
    expect(result).toContain('  indented text');
    expect(result).toContain('```js');
    expect(result).toContain('  const value = 1;');
    expect(result).not.toContain('\u0000');
  });

  it('counts words and cleans text consistently', () => {
    expect(cleanText('a  b\n\n c')).toBe('a b\n\n c');
    expect(countWords('  one   two\nthree  ')).toBe(3);
    expect(countWords('')).toBe(0);
  });
});

describe('document processor validation', () => {
  it('processes TXT content end to end', async () => {
    const result = await documentProcessor.process({
      buffer: Buffer.from('Phase four\r\n\r\n\r\nextraction works', 'utf8'),
      mimeType: 'text/plain',
      extension: 'txt',
      originalName: 'notes.txt',
    });

    expect(result.text).toBe('Phase four\n\nextraction works');
    expect(result.wordCount).toBe(4);
    expect(result.method).toBe('txt-utf-8');
  });

  it('marks empty or image-only PDFs as REQUIRES_OCR', async () => {
    await expect(
      documentProcessor.process({
        buffer: fixture('scanned.pdf'),
        mimeType: 'application/pdf',
        extension: 'pdf',
        originalName: 'scanned.pdf',
      })
    ).rejects.toMatchObject({ code: 'REQUIRES_OCR', statusCode: 422 });
  });

  it('rejects empty non-PDF documents', async () => {
    await expect(
      documentProcessor.process({
        buffer: Buffer.from('   \n\n', 'utf8'),
        mimeType: 'text/plain',
        extension: 'txt',
        originalName: 'empty.txt',
      })
    ).rejects.toMatchObject({ code: 'EMPTY_DOCUMENT', statusCode: 422 });
  });

  it('rejects text that exceeds the configured limit', async () => {
    config.processing.maxExtractedTextLength = 20;

    expect(() => validateExtractedContent({ text: 'x'.repeat(21), extension: 'txt' })).toThrowError(
      expect.objectContaining({ code: 'EXTRACTED_TEXT_TOO_LARGE', statusCode: 413 })
    );
  });

  it('keeps PDF page offsets aligned with stored text', async () => {
    const result = await documentProcessor.process({
      buffer: fixture('sample.pdf'),
      mimeType: 'application/pdf',
      extension: 'pdf',
      originalName: 'sample.pdf',
    });

    const pages = result.metadata.pages as Array<{ pageNumber: number; startOffset: number; endOffset: number }>;
    expect(pages).toHaveLength(1);
    expect(result.text.slice(pages[0].startOffset, pages[0].endOffset)).toContain('Hello Phase Four');
  });
});
