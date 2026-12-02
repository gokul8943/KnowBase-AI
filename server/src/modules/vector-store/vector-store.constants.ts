/**
 * Phase 6 configures Gemini `gemini-embedding-001` with
 * `outputDimensionality: 1536`. The pgvector column is static, so this value
 * MUST match the migration (`vector(1536)`) and `GEMINI_EMBEDDING_DIMENSIONS`.
 * A dimension change requires a dedicated ALTER TABLE migration.
 */
export const PGVECTOR_EMBEDDING_DIMENSIONS = 1536;

/** pgvector operator class `vector_cosine_ops` corresponds to cosine distance (<=>). */
export const VECTOR_DISTANCE_METRIC = 'cosine' as const;

export const VECTOR_INDEX_TYPE = 'hnsw' as const;
