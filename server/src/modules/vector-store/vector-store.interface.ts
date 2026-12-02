import type {
  PersistVectorBatchInput,
  PersistVectorBatchResult,
  SimilaritySearchParams,
  SimilaritySearchResult,
  VectorModelStats,
} from './vector-store.types';

/**
 * Storage contract used by Phase 7. Phase 8 will consume `searchSimilar`; it is
 * deliberately not exposed through an HTTP endpoint yet.
 */
export interface VectorStoreInterface {
  persistBatch(input: PersistVectorBatchInput): Promise<PersistVectorBatchResult>;
  deleteByDocument(documentId: string, organizationId: string): Promise<number>;
  deleteByChunk(chunkId: string, documentId: string, organizationId: string): Promise<number>;
  countStored(documentId: string, model: string): Promise<number>;
  getModelStats(documentId: string): Promise<VectorModelStats[]>;
  searchSimilar(params: SimilaritySearchParams): Promise<SimilaritySearchResult[]>;
}
