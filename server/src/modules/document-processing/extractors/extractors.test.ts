import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PdfExtractor } from './pdf.extractor';
import { DocxExtractor, htmlToReadableText } from './docx.extractor';
import { TxtExtractor } from './txt.extractor';
import { MarkdownExtractor } from './markdown.extractor';
import { CsvExtractor } from './csv.extractor';
import { extractorFactory } from './extractor.factory';
import { mapExtractionError } from './extractor.errors';

const fixture = (name: string): Buffer => readFileSync(new URL(`../__fixtures__/${name}`, import.meta.url));

describe('document extractors', () => {
  it('extracts PDF text with page numbers', async () => {
    const result = await new PdfExtractor().extract({
      buffer: fixture('sample.pdf'),
      mimeType: 'application/pdf',
      extension: 'pdf',
      originalName: 'sample.pdf',
    });

    expect(result.text).toContain('Hello Phase Four');
    expect(result.method).toBe('pdf-parse');
    expect(result.pages).toHaveLength(1);
    expect(result.pages?.[0]).toMatchObject({ pageNumber: 1 });
    expect(result.metadata?.pageCount).toBe(1);
  });

  it('reports corrupt PDFs with a safe error code', async () => {
    await expect(
      new PdfExtractor().extract({
        buffer: Buffer.from('this is not a pdf'),
        mimeType: 'application/pdf',
        extension: 'pdf',
        originalName: 'bad.pdf',
      })
    ).rejects.toMatchObject({ code: 'CORRUPT_DOCUMENT' });
  });

  it('maps password-protected documents without leaking library details', () => {
    const error = mapExtractionError(new Error('Password exception: cannot decrypt document'), 'PDF');
    expect(error.code).toBe('PASSWORD_PROTECTED_DOCUMENT');
    expect(error.statusCode).toBe(422);
    expect(error.message).not.toContain('Password exception');
  });

  it('extracts DOCX text while keeping headings and list items readable', async () => {
    const result = await new DocxExtractor().extract({
      buffer: fixture('sample.docx'),
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
      originalName: 'sample.docx',
    });

    expect(result.text).toContain('# Quarterly Report');
    expect(result.text).toContain('Revenue increased steadily across all regions.');
    expect(result.text).toContain('North America');
    expect(result.method).toBe('mammoth');
  });

  it('turns semantic list HTML into readable bullet lines', () => {
    expect(htmlToReadableText('<ul><li>North America</li><li>Europe</li></ul>')).toBe(
      '- North America\n- Europe'
    );
  });

  it('extracts UTF-8 TXT and preserves Markdown syntax', async () => {
    const txt = await new TxtExtractor().extract({
      buffer: Buffer.from('  first line\nsecond line  ', 'utf8'),
      mimeType: 'text/plain',
      extension: 'txt',
      originalName: 'notes.txt',
    });
    expect(txt.text).toContain('first line');
    expect(txt.method).toBe('txt-utf-8');

    const markdown = await new MarkdownExtractor().extract({
      buffer: Buffer.from('# Title\n\n- item\n\n```js\nconst x = 1;\n```', 'utf8'),
      mimeType: 'text/markdown',
      extension: 'md',
      originalName: 'notes.md',
    });
    expect(markdown.text).toContain('# Title');
    expect(markdown.text).toContain('const x = 1;');
    expect(markdown.method).toBe('markdown-utf-8');
  });

  it('extracts CSV rows into readable key/value lines', async () => {
    const result = await new CsvExtractor().extract({
      buffer: Buffer.from('name,role\nAda,Engineer\nGrace,Admiral\n', 'utf8'),
      mimeType: 'text/csv',
      extension: 'csv',
      originalName: 'people.csv',
    });

    expect(result.text).toContain('name: Ada | role: Engineer');
    expect(result.text).toContain('name: Grace | role: Admiral');
    expect(result.metadata).toMatchObject({ rowCount: 2, columnCount: 2 });
  });

  it('selects the correct extractor by extension and rejects unsupported formats', () => {
    expect(extractorFactory.getExtractor('PDF', 'application/octet-stream')).toBeInstanceOf(PdfExtractor);
    expect(extractorFactory.getExtractor('md', 'text/plain')).toBeInstanceOf(MarkdownExtractor);
    expect(() => extractorFactory.getExtractor('exe', 'application/octet-stream')).toThrowError(
      expect.objectContaining({ code: 'UNSUPPORTED_FORMAT' })
    );
  });
});
