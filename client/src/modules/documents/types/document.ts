export type DocumentStatus = 'PENDING' | 'UPLOADING' | 'UPLOADED' | 'FAILED' | 'DELETING' | 'DELETED';

/** Phase 4: text-extraction status is separate from the upload status above. */
export type ProcessingStatus = 'NOT_STARTED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'REQUIRES_OCR';
export type ExtractionStatus = 'NOT_STARTED' | 'EXTRACTING' | 'COMPLETED' | 'FAILED' | 'REQUIRES_OCR';
/** Phase 5: chunking status is separate from upload and extraction states. */
export type ChunkingStatus = 'NOT_STARTED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type UploadStatus = 'pending' | 'uploading' | 'success' | 'error';

export interface FileWithProgress {
  id: string;
  file: File;
  progress: number;
  status: UploadStatus;
  error?: string;
}

export interface DocumentResponse {
  id: string;
  organizationId: string;
  workspaceId: string;
  uploadedById: string;
  name: string;
  originalName: string;
  storageProvider: string;
  cloudinaryPublicId: string;
  cloudinaryResourceType: string;
  mimeType: string;
  extension: string;
  size: string;
  checksum: string;
  status: DocumentStatus;
  errorMessage: string | null;
  processingStatus: ProcessingStatus;
  extractionStatus: ExtractionStatus;
  extractedTextLength: number | null;
  extractedWordCount: number | null;
  extractionMethod: string | null;
  extractionError: string | null;
  processingStartedAt: string | null;
  processedAt: string | null;
  processingCompletedAt: string | null;
  chunkingStatus: ChunkingStatus;
  chunkCount: number | null;
  totalChunkTokens: number | null;
  chunkingStartedAt: string | null;
  chunkingCompletedAt: string | null;
  chunkingError: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  uploadedBy?: {
    id: string;
    name: string;
    email: string;
  };
}

export interface PaginatedDocumentsResponse {
  documents: DocumentResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface DocumentStatsResponse {
  total: number;
  uploaded: number;
  pending: number;
  failed: number;
  totalSize: string;
  byType: Record<string, number>;
}

export interface ListDocumentsParams {
  page?: number;
  limit?: number;
  search?: string;
  fileType?: string;
  status?: DocumentStatus;
  sortBy?: 'createdAt' | 'updatedAt' | 'name' | 'size';
  sortOrder?: 'asc' | 'desc';
}

export interface UploadResponse {
  uploaded: DocumentResponse[];
  failed: Array<{ filename: string; error: string }>;
  total: number;
  successful: number;
  failedCount: number;
}

export interface DownloadResponse {
  downloadUrl: string;
  filename: string;
  mimeType: string;
  size: string;
}

export interface PreviewResponse {
  previewUrl: string;
  filename: string;
  mimeType: string;
  extension: string;
  size: string;
}

export interface ProcessingStatusResponse {
  documentId: string;
  processingStatus: ProcessingStatus;
  extractionStatus: ExtractionStatus;
  extractedTextLength: number | null;
  extractedWordCount: number | null;
  processingStartedAt: string | null;
  processingCompletedAt: string | null;
  extractionError: string | null;
  extractionMethod: string | null;
}

export interface ExtractedContentParams {
  offset?: number;
  limit?: number;
}

export interface PageOffset {
  pageNumber: number;
  startOffset: number;
  endOffset: number;
}

export interface ExtractedContentResponse {
  documentId: string;
  content: string;
  totalLength: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number | null;
  processingStatus: ProcessingStatus;
  extractedWordCount: number | null;
  pages?: PageOffset[];
}

export interface ChunkingStatusResponse {
  documentId: string;
  chunkingStatus: ChunkingStatus;
  chunkCount: number | null;
  totalChunkTokens: number | null;
  chunkingStartedAt: string | null;
  chunkingCompletedAt: string | null;
  chunkingError: string | null;
}

export interface ChunkSourceMetadata {
  sourceFormat: string;
  boundaryStrategy: 'paragraph' | 'line' | 'sentence' | 'word' | 'character';
  overlapCharacters?: number;
  sourceRows?: { start: number; end: number };
  columnHeaders?: string[];
  isCodeBlock?: boolean;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  organizationId: string;
  workspaceId: string;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  characterCount: number;
  pageNumber: number | null;
  pageStart: number | null;
  pageEnd: number | null;
  sectionTitle: string | null;
  headingPath: string[];
  metadata: ChunkSourceMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface ChunkListParams {
  page?: number;
  limit?: number;
  pageNumber?: number;
  sectionTitle?: string;
}

export interface ChunkListResponse {
  chunks: DocumentChunk[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const CHUNKING_STATUS_LABELS: Record<ChunkingStatus, string> = {
  NOT_STARTED: 'Not chunked',
  PROCESSING: 'Chunking',
  COMPLETED: 'Chunks ready',
  FAILED: 'Chunking failed',
};

export const CHUNKING_STATUS_VARIANTS: Record<ChunkingStatus, 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'info'> = {
  NOT_STARTED: 'secondary',
  PROCESSING: 'info',
  COMPLETED: 'success',
  FAILED: 'destructive',
};

export function canRetryChunking(status: ChunkingStatus): boolean {
  return status === 'FAILED';
}

export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'txt', 'md', 'csv'] as const;
export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

export const FILE_TYPE_LABELS: Record<SupportedExtension, string> = {
  pdf: 'PDF',
  docx: 'Word',
  txt: 'Text',
  md: 'Markdown',
  csv: 'CSV',
};

export const FILE_TYPE_ICONS: Record<SupportedExtension, string> = {
  pdf: 'FileText',
  docx: 'FileText',
  txt: 'FileText',
  md: 'FileText',
  csv: 'Table',
};

export const STATUS_LABELS: Record<DocumentStatus, string> = {
  PENDING: 'Pending',
  UPLOADING: 'Uploading',
  UPLOADED: 'Uploaded',
  FAILED: 'Failed',
  DELETING: 'Deleting',
  DELETED: 'Deleted',
};

export const STATUS_VARIANTS: Record<DocumentStatus, 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'info'> = {
  PENDING: 'warning',
  UPLOADING: 'info',
  UPLOADED: 'success',
  FAILED: 'destructive',
  DELETING: 'warning',
  DELETED: 'secondary',
};

export const PROCESSING_STATUS_LABELS: Record<ProcessingStatus, string> = {
  NOT_STARTED: 'Not processed',
  PROCESSING: 'Processing',
  COMPLETED: 'Text ready',
  FAILED: 'Processing failed',
  REQUIRES_OCR: 'OCR required',
};

export const PROCESSING_STATUS_VARIANTS: Record<ProcessingStatus, 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'info'> = {
  NOT_STARTED: 'secondary',
  PROCESSING: 'info',
  COMPLETED: 'success',
  FAILED: 'destructive',
  REQUIRES_OCR: 'warning',
};

export function canRetryProcessing(status: ProcessingStatus): boolean {
  return status === 'FAILED' || status === 'REQUIRES_OCR';
}

export function formatFileSize(bytes: bigint): string {
  const size = Number(bytes);
  if (size === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(size) / Math.log(k));
  return parseFloat((size / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}