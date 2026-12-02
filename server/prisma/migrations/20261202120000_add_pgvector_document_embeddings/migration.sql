-- Phase 7: PostgreSQL + pgvector vector storage.
--
-- The extension must be installed on the PostgreSQL server (the pgvector/pgvector
-- Docker image includes it). Creating an extension normally requires a superuser
-- or an account with CREATE on the database. In managed PostgreSQL, enable the
-- "vector" extension through the provider before running this migration.
CREATE EXTENSION IF NOT EXISTS vector;

-- Phase 7 vector persistence lifecycle.
CREATE TYPE "VectorStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED');

ALTER TABLE "documents"
  ADD COLUMN "vectorStatus" "VectorStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "vectorStartedAt" TIMESTAMP(3),
  ADD COLUMN "vectorCompletedAt" TIMESTAMP(3),
  ADD COLUMN "vectorStoredCount" INTEGER,
  ADD COLUMN "vectorFailedCount" INTEGER,
  ADD COLUMN "vectorError" TEXT;

CREATE INDEX "documents_vectorStatus_idx" ON "documents"("vectorStatus");
CREATE INDEX "documents_workspaceId_vectorStatus_idx" ON "documents"("workspaceId", "vectorStatus");

-- Gemini embedding-001 is configured by Phase 6 with outputDimensionality = 1536.
-- This dimension is static in PostgreSQL; changing GEMINI_EMBEDDING_DIMENSIONS
-- requires a new migration with an explicit vector column type change.
CREATE TABLE "document_embeddings" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "chunkId" TEXT NOT NULL,
  "embedding" vector(1536) NOT NULL,
  "embeddingModel" TEXT NOT NULL,
  "dimensions" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "document_embeddings_pkey" PRIMARY KEY ("id")
);

-- One active vector per chunk and model. Regenerating the same model updates in place.
CREATE UNIQUE INDEX "document_embeddings_chunkId_embeddingModel_key"
  ON "document_embeddings"("chunkId", "embeddingModel");

-- Tenant and document lookups.
CREATE INDEX "document_embeddings_organizationId_idx" ON "document_embeddings"("organizationId");
CREATE INDEX "document_embeddings_documentId_idx" ON "document_embeddings"("documentId");
CREATE INDEX "document_embeddings_chunkId_idx" ON "document_embeddings"("chunkId");
CREATE INDEX "document_embeddings_embeddingModel_idx" ON "document_embeddings"("embeddingModel");

-- Phase 8 similarity search index. Cosine distance (<=>) matches vector_cosine_ops.
-- HNSW is preferred over IVFFlat here because it works well before a large corpus
-- exists and does not require choosing a list count based on row volume.
CREATE INDEX "document_embeddings_embedding_hnsw_idx"
  ON "document_embeddings"
  USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

ALTER TABLE "document_embeddings"
  ADD CONSTRAINT "document_embeddings_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "document_embeddings"
  ADD CONSTRAINT "document_embeddings_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "documents"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "document_embeddings"
  ADD CONSTRAINT "document_embeddings_chunkId_fkey"
  FOREIGN KEY ("chunkId") REFERENCES "document_chunks"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
