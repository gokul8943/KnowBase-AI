import type { Document, DocumentChunk, Prisma, VectorStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { EmbeddingMode } from './embeddings.types';

type AccessibleDocument = Document & { workspace: { organizationId: string } };

export interface VectorCompletionState {
  status: Extract<VectorStatus, 'COMPLETED' | 'PARTIALLY_COMPLETED' | 'FAILED'>;
  storedCount: number;
  failedCount: number;
}

export interface CompleteEmbeddingInput {
  embeddedChunkCount: number;
  model: string;
  dimensions: number;
  vector: VectorCompletionState;
}

export const embeddingsRepository = {
  async findAccessibleById(documentId: string, userId: string): Promise<AccessibleDocument | null> {
    return prisma.document.findFirst({
      where: {
        id: documentId,
        deletedAt: null,
        workspace: {
          organization: { members: { some: { userId } } },
        },
      },
      include: { workspace: { select: { organizationId: true } } },
    });
  },

  async findById(documentId: string): Promise<Document | null> {
    return prisma.document.findUnique({ where: { id: documentId } });
  },

  async claim(documentId: string, mode: EmbeddingMode, staleBefore: Date): Promise<boolean> {
    // A Phase 6-completed document without persisted vectors is still eligible:
    // it needs regeneration before Phase 7 can store vectors.
    const claimCondition: Prisma.DocumentWhereInput =
      mode === 'generate'
        ? {
            OR: [
              { embeddingStatus: { in: ['NOT_STARTED', 'FAILED'] } },
              { embeddingStatus: 'COMPLETED', vectorStatus: { not: 'COMPLETED' } },
            ],
          }
        : {
            OR: [
              { embeddingStatus: 'FAILED' },
              { embeddingStatus: 'PROCESSING', embeddingStartedAt: { lt: staleBefore } },
              { vectorStatus: { in: ['FAILED', 'PARTIALLY_COMPLETED'] } },
            ],
          };

    // Phase 6 and Phase 7 share the vector state. Do not start generation while a
    // vector-only sync holds a fresh claim, or both pipelines would call Gemini.
    const vectorNotBusy: Prisma.DocumentWhereInput = {
      OR: [
        { vectorStatus: { not: 'PROCESSING' } },
        { vectorStatus: 'PROCESSING', vectorStartedAt: null },
        { vectorStatus: 'PROCESSING', vectorStartedAt: { lt: staleBefore } },
      ],
    };

    const result = await prisma.document.updateMany({
      where: {
        id: documentId,
        deletedAt: null,
        status: 'UPLOADED',
        extractionStatus: 'COMPLETED',
        chunkingStatus: 'COMPLETED',
        AND: [claimCondition, vectorNotBusy],
      },
      data: {
        embeddingStatus: 'PROCESSING',
        embeddingStartedAt: new Date(),
        embeddingCompletedAt: null,
        embeddingError: null,
        vectorStatus: 'PROCESSING',
        vectorStartedAt: new Date(),
        vectorCompletedAt: null,
        vectorError: null,
      },
    });
    return result.count === 1;
  },

  async listChunks(documentId: string): Promise<DocumentChunk[]> {
    return prisma.documentChunk.findMany({
      where: { documentId },
      orderBy: { chunkIndex: 'asc' },
    });
  },

  async markChunksEmbedded(params: {
    documentId: string;
    organizationId: string;
    workspaceId: string;
    model: string;
    dimensions: number;
    chunks: Array<{ chunkId: string; chunkIndex: number }>;
  }): Promise<void> {
    const { documentId, organizationId, workspaceId, model, dimensions, chunks } = params;
    if (!chunks.length) return;

    await prisma.$transaction(async (tx) => {
      for (const chunk of chunks) {
        await tx.documentChunkEmbedding.upsert({
          where: { chunkId: chunk.chunkId },
          create: {
            documentId,
            chunkId: chunk.chunkId,
            organizationId,
            workspaceId,
            chunkIndex: chunk.chunkIndex,
            model,
            dimensions,
            status: 'COMPLETED',
            embeddedAt: new Date(),
            error: null,
          },
          update: {
            model,
            dimensions,
            status: 'COMPLETED',
            embeddedAt: new Date(),
            error: null,
            chunkIndex: chunk.chunkIndex,
          },
        });
      }

      const embeddedChunkCount = await tx.documentChunkEmbedding.count({
        where: { documentId, status: 'COMPLETED' },
      });

      await tx.document.update({
        where: { id: documentId },
        data: { embeddedChunkCount },
      });
    });
  },

  async markVectorProgress(documentId: string, storedCount: number, failedCount: number): Promise<Document> {
    return prisma.document.update({
      where: { id: documentId },
      data: {
        vectorStoredCount: storedCount,
        vectorFailedCount: failedCount,
      },
    });
  },

  async complete(documentId: string, input: CompleteEmbeddingInput): Promise<Document> {
    const isFullyPersisted = input.vector.status === 'COMPLETED';
    return prisma.document.update({
      where: { id: documentId },
      data: {
        // The Phase 6 lifecycle is only COMPLETED when every expected vector is
        // persisted. A partial vector write keeps the pipeline retryable.
        embeddingStatus: isFullyPersisted ? 'COMPLETED' : 'FAILED',
        embeddingCompletedAt: new Date(),
        embeddingError: isFullyPersisted
          ? null
          : `VECTOR_STORE_INCOMPLETE: ${input.vector.failedCount} vector(s) were not persisted.`,
        embeddingModel: input.model,
        embeddingDimensions: input.dimensions,
        embeddedChunkCount: input.embeddedChunkCount,
        vectorStatus: input.vector.status,
        vectorCompletedAt: new Date(),
        vectorStoredCount: input.vector.storedCount,
        vectorFailedCount: input.vector.failedCount,
        vectorError: isFullyPersisted
          ? null
          : `VECTOR_STORE_INCOMPLETE: ${input.vector.failedCount} vector(s) were not persisted.`,
      },
    });
  },

  async fail(
    documentId: string,
    code: string,
    message: string,
    vector?: VectorCompletionState
  ): Promise<Document> {
    const error = `${code}: ${message}`;
    return prisma.document.update({
      where: { id: documentId },
      data: {
        embeddingStatus: 'FAILED',
        embeddingCompletedAt: new Date(),
        embeddingError: error,
        ...(vector
          ? {
              vectorStatus: vector.status,
              vectorCompletedAt: new Date(),
              vectorStoredCount: vector.storedCount,
              vectorFailedCount: vector.failedCount,
              vectorError: error,
            }
          : {}),
      },
    });
  },
};