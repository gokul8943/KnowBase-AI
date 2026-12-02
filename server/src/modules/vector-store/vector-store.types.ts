import type { Document, MemberRole, VectorStatus } from '@prisma/client';

export interface ValidatedVectorRecord {
  chunkId: string;
  chunkIndex: number;
  vector: number[];
}

export interface PersistVectorBatchInput {
  documentId: string;
  organizationId: string;
  model: string;
  dimensions: number;
  records: ValidatedVectorRecord[];
}

export interface PersistVectorBatchResult {
  requested: number;
  stored: number;
  storedChunkIds: string[];
}

export interface VectorModelStats {
  embeddingModel: string;
  dimensions: number;
  vectorCount: number;
  lastStoredAt: Date | null;
}

export interface VectorStatusResponse {
  documentId: string;
  vectorStatus: VectorStatus;
  totalChunks: number;
  embeddedChunkCount: number | null;
  vectorStoredCount: number;
  vectorFailedCount: number;
  embeddingModel: string;
  embeddingDimensions: number;
  vectorStartedAt: Date | null;
  vectorCompletedAt: Date | null;
  vectorError: string | null;
}

export interface VectorStatsResponse extends VectorStatusResponse {
  organizationId: string;
  models: VectorModelStats[];
  /** True when the configured model/dimensions exactly cover every chunk once. */
  isComplete: boolean;
}

export interface DeleteVectorsResult {
  documentId: string;
  deletedCount: number;
  vectorStatus: VectorStatus;
}

export interface VectorSyncOptions {
  force?: boolean;
}

export interface AccessibleVectorDocument {
  document: Document & { workspace: { organizationId: string } };
  memberRole: MemberRole;
}

export interface SimilaritySearchParams {
  organizationId: string;
  queryVector: number[];
  model: string;
  dimensions: number;
  limit?: number;
  documentId?: string;
  workspaceId?: string;
}

export interface SimilaritySearchResult {
  chunkId: string;
  documentId: string;
  organizationId: string;
  workspaceId: string;
  chunkIndex: number;
  cosineDistance: number;
}


