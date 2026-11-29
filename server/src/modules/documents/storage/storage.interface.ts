export interface StorageMetadata {
  publicId: string;
  resourceType: string;
  format: string;
  bytes: number;
  width?: number;
  height?: number;
  url: string;
  secureUrl: string;
  createdAt: string;
  etag: string;
}

export interface UploadOptions {
  filePath: string;
  originalName: string;
  mimeType: string;
  folder?: string;
  publicId?: string;
}

export interface DeleteOptions {
  publicId: string;
  resourceType: string;
}

export interface SecureUrlOptions {
  publicId: string;
  resourceType: string;
  expiresIn?: number;
  attachment?: boolean;
  filename?: string;
}

export interface FileMetadata {
  publicId: string;
  resourceType: string;
  format: string;
  bytes: number;
  width?: number;
  height?: number;
  createdAt: string;
  etag: string;
}

export interface RetrieveOptions {
  publicId: string;
  resourceType: string;
  /** Hard ceiling for the downloaded bytes; prevents memory exhaustion. */
  maxBytes: number;
  timeoutMs: number;
}

export interface RetrievedFile {
  buffer: Buffer;
  bytes: number;
  contentType?: string;
}

export interface IStorageProvider {
  upload(options: UploadOptions): Promise<StorageMetadata>;
  delete(options: DeleteOptions): Promise<void>;
  getSecureUrl(options: SecureUrlOptions): Promise<string>;
  getFileMetadata(publicId: string, resourceType: string): Promise<FileMetadata>;
  /** Retrieves a private file into memory using a short-lived signed URL. Never returns the URL. */
  retrieve(options: RetrieveOptions): Promise<RetrievedFile>;
}

export const STORAGE_PROVIDER = 'cloudinary';