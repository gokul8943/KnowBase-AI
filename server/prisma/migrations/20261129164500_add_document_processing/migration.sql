-- CreateEnum
CREATE TYPE "ProcessingStatus" AS ENUM ('NOT_STARTED', 'PROCESSING', 'COMPLETED', 'FAILED', 'REQUIRES_OCR');

-- CreateEnum
CREATE TYPE "ExtractionStatus" AS ENUM ('NOT_STARTED', 'EXTRACTING', 'COMPLETED', 'FAILED', 'REQUIRES_OCR');

-- AlterTable: extend the existing documents table; upload status/metadata are untouched.
ALTER TABLE "documents"
    ADD COLUMN "processingStatus" "ProcessingStatus" NOT NULL DEFAULT 'NOT_STARTED',
    ADD COLUMN "extractionStatus" "ExtractionStatus" NOT NULL DEFAULT 'NOT_STARTED',
    ADD COLUMN "extractedText" TEXT,
    ADD COLUMN "extractedTextLength" INTEGER,
    ADD COLUMN "extractedWordCount" INTEGER,
    ADD COLUMN "extractionMethod" TEXT,
    ADD COLUMN "extractionError" TEXT,
    ADD COLUMN "extractionMetadata" JSONB,
    ADD COLUMN "processingStartedAt" TIMESTAMP(3),
    ADD COLUMN "processedAt" TIMESTAMP(3),
    ADD COLUMN "processingCompletedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "documents_processingStatus_idx" ON "documents"("processingStatus");

-- CreateIndex
CREATE INDEX "documents_extractionStatus_idx" ON "documents"("extractionStatus");

-- CreateIndex
CREATE INDEX "documents_workspaceId_processingStatus_idx" ON "documents"("workspaceId", "processingStatus");
