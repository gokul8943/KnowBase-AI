import { describe, expect, it, vi } from 'vitest';

vi.mock('pdf-parse', () => ({
  PDFParse: class {
    constructor() {}
    async getText(): Promise<never> {
      throw new Error('Password exception: cannot decrypt document');
    }
    async destroy(): Promise<void> {}
  },
}));

import { PdfExtractor } from './pdf.extractor';

describe('password-protected PDFs', () => {
  it('returns a stable PASSWORD_PROTECTED_DOCUMENT error', async () => {
    await expect(
      new PdfExtractor().extract({
        buffer: Buffer.from('%PDF-1.4 placeholder'),
        mimeType: 'application/pdf',
        extension: 'pdf',
        originalName: 'protected.pdf',
      })
    ).rejects.toMatchObject({ code: 'PASSWORD_PROTECTED_DOCUMENT', statusCode: 422 });
  });
});
