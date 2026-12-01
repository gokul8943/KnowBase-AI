import type { Document, DocumentChunk, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { EmbeddingMode } from './embeddings.types';

type AccessibleDocument = Document & { workspace: { organizationId: string } };

export interface CompleteEmbeddingInput {
  embeddedChunkCount: number;
  model: string;
  dimensions: number;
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
    const claimCondition: Prisma.DocumentWhereInput =
      mode === 'generate'
        ? { embeddingStatus: { in: ['NOT_STARTED', 'FAILED'] } }
        : {
            OR: [
              { embeddingStatus: 'FAILED' },
              { embeddingStatus: 'PROCESSING', embeddingStartedAt: { lt: staleBefore } },
            ],
          };

    const result = await prisma.document.updateMany({
      where: {
        id: documentId,
        deletedAt: null,
        status: 'UPLOADED',
        extractionStatus: 'COMPLETED',
        chunkingStatus: 'COMPLETED',
        ...claimCondition,
      },
      data: {
        embeddingStatus: 'PROCESSING',
        embeddingStartedAt: new Date(),
        embeddingCompletedAt: null,
        embeddingError: null,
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

  async complete(documentId: string, input: CompleteEmbeddingInput): Promise<Document> {
    return prisma.document.update({
      where: { id: documentId },
      data: {
        embeddingStatus: 'COMPLETED',
        embeddingCompletedAt: new Date(),
        embeddingError: null,
        embeddingModel: input.model,
        embeddingDimensions: input.dimensions,
        embeddedChunkCount: input.embeddedChunkCount,
      },
    });
  },

  async fail(documentId: string, code: string, message: string): Promise<Document> {
    return prisma.document.update({
      where: { id: documentId },
      data: {
        embeddingStatus: 'FAILED',
        embeddingCompletedAt: new Date(),
        embeddingError: `${code}: ${message}`,
      },
    });
  },
};