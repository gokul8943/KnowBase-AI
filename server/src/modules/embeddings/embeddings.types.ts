import type { EmbeddingStatus, VectorStatus } from '@prisma/client';

export type EmbeddingMode = 'generate' | 'retry';

export interface EmbeddingStatusResponse {
  documentId: string;
  embeddingStatus: EmbeddingStatus;
  embeddingModel: string | null;
  embeddingDimensions: number | null;
  embeddedChunkCount: number | null;
  totalChunks: number | null;
  embeddingStartedAt: Date | null;
  embeddingCompletedAt: Date | null;
  embeddingError: string | null;
  vectorStatus: VectorStatus;
  vectorStoredCount: number | null;
  vectorFailedCount: number | null;
  vectorCompletedAt: Date | null;
  vectorError: string | null;
}

export interface GenerateEmbeddingsResult {
  documentId: string;
  totalChunks: number;
  processedChunks: number;
  failedChunks: number;
  embeddingModel: string;
  dimensions: number;
  status: 'COMPLETED' | 'FAILED';
  vectorStatus: VectorStatus;
  vectorsStored: number;
  vectorsFailed: number;
}