-- Phase 6 (Option A): embedding metadata/state only. No vector storage/pgvector.

CREATE TYPE "EmbeddingStatus" AS ENUM ('NOT_STARTED', 'PROCESSING', 'COMPLETED', 'FAILED');

ALTER TABLE "documents"
  ADD COLUMN "embeddingStatus" "EmbeddingStatus" NOT NULL DEFAULT 'NOT_STARTED',
  ADD COLUMN "embeddingStartedAt" TIMESTAMP(3),
  ADD COLUMN "embeddingCompletedAt" TIMESTAMP(3),
  ADD COLUMN "embeddingModel" TEXT,
  ADD COLUMN "embeddingDimensions" INTEGER,
  ADD COLUMN "embeddedChunkCount" INTEGER,
  ADD COLUMN "embeddingError" TEXT;

CREATE TABLE "document_chunk_embeddings" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "chunkId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "chunkIndex" INTEGER NOT NULL,
  "model" TEXT NOT NULL,
  "dimensions" INTEGER NOT NULL,
  "status" "EmbeddingStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "error" TEXT,
  "embeddedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "document_chunk_embeddings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "document_chunk_embeddings_chunkId_key" ON "document_chunk_embeddings"("chunkId");
CREATE INDEX "document_chunk_embeddings_documentId_idx" ON "document_chunk_embeddings"("documentId");
CREATE INDEX "document_chunk_embeddings_organizationId_idx" ON "document_chunk_embeddings"("organizationId");
CREATE INDEX "document_chunk_embeddings_workspaceId_idx" ON "document_chunk_embeddings"("workspaceId");
CREATE INDEX "document_chunk_embeddings_documentId_status_idx" ON "document_chunk_embeddings"("documentId", "status");

CREATE INDEX "documents_embeddingStatus_idx" ON "documents"("embeddingStatus");
CREATE INDEX "documents_workspaceId_embeddingStatus_idx" ON "documents"("workspaceId", "embeddingStatus");

ALTER TABLE "document_chunk_embeddings"
  ADD CONSTRAINT "document_chunk_embeddings_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "document_chunk_embeddings"
  ADD CONSTRAINT "document_chunk_embeddings_chunkId_fkey"
  FOREIGN KEY ("chunkId") REFERENCES "document_chunks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
