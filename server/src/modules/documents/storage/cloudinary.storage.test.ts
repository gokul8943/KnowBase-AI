import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudinaryStorage } from './cloudinary.storage';
import { AppError } from '../../../shared/errors/AppError';

const originalFetch = globalThis.fetch;
const signedUrl = 'https://res.cloudinary.com/demo/raw/upload/s--signature--/document';

const stubFetch = (response: Response): void => {
  globalThis.fetch = vi.fn().mockResolvedValue(response) as unknown as typeof fetch;
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe('CloudinaryStorage.retrieve', () => {
  it('downloads a bounded buffer from a signed Cloudinary URL without returning that URL', async () => {
    const storage = new CloudinaryStorage();
    vi.spyOn(storage, 'getSecureUrl').mockResolvedValue(signedUrl);

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('hello '));
        controller.enqueue(new TextEncoder().encode('world'));
        controller.close();
      },
    });
    stubFetch(new Response(body, { status: 200, headers: { 'content-type': 'application/pdf' } }));

    const result = await storage.retrieve({
      publicId: 'document',
      resourceType: 'raw',
      maxBytes: 1024,
      timeoutMs: 5000,
    });

    expect(result.buffer.toString()).toBe('hello world');
    expect(result.bytes).toBe(11);
    expect(result.contentType).toBe('application/pdf');
    expect(globalThis.fetch).toHaveBeenCalledWith(signedUrl, expect.objectContaining({ redirect: 'error' }));
  });

  it('rejects untrusted hosts before making a request', async () => {
    const storage = new CloudinaryStorage();
    vi.spyOn(storage, 'getSecureUrl').mockResolvedValue('http://evil.example.com/document');
    stubFetch(new Response(null, { status: 200 }));

    await expect(
      storage.retrieve({ publicId: 'document', resourceType: 'raw', maxBytes: 1024, timeoutMs: 5000 })
    ).rejects.toMatchObject({ code: 'STORAGE_RETRIEVE_FAILED' });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('maps storage HTTP failures without exposing the signed URL', async () => {
    const storage = new CloudinaryStorage();
    vi.spyOn(storage, 'getSecureUrl').mockResolvedValue(signedUrl);
    stubFetch(new Response(null, { status: 404 }));

    try {
      await storage.retrieve({ publicId: 'document', resourceType: 'raw', maxBytes: 1024, timeoutMs: 5000 });
      throw new Error('expected retrieval to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'STORAGE_FILE_UNAVAILABLE', statusCode: 502 });
      expect((error as AppError).message).not.toContain(signedUrl);
    }
  });

  it('enforces the byte limit using content-length', async () => {
    const storage = new CloudinaryStorage();
    vi.spyOn(storage, 'getSecureUrl').mockResolvedValue(signedUrl);
    stubFetch(new Response(null, { status: 200, headers: { 'content-length': '5000' } }));

    await expect(
      storage.retrieve({ publicId: 'document', resourceType: 'raw', maxBytes: 1024, timeoutMs: 5000 })
    ).rejects.toMatchObject({ code: 'EXTRACTION_FILE_TOO_LARGE', statusCode: 413 });
  });
});
