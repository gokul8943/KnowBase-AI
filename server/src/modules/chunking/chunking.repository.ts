import type { Prisma, Document, DocumentChunk } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { ChunkMode } from './chunking.types';
import type { ChunkListResult, GeneratedChunk, ListChunksParams } from './chunking.types';

type AccessibleDocument = Document & { workspace: { organizationId: string } };

export interface ReplaceChunksInput {
  organizationId: string;
  workspaceId: string;
  chunks: GeneratedChunk[];
  totalTokenCount: number;
}

const chunkData = (documentId: string, input: ReplaceChunksInput, chunk: GeneratedChunk) => ({
  documentId,
  organizationId: input.organizationId,
  workspaceId: input.workspaceId,
  chunkIndex: chunk.chunkIndex,
  content: chunk.content,
  tokenCount: chunk.tokenCount,
  characterCount: chunk.characterCount,
  pageNumber: chunk.pageNumber,
  pageStart: chunk.pageStart,
  pageEnd: chunk.pageEnd,
  sectionTitle: chunk.sectionTitle,
  headingPath: chunk.headingPath as unknown as Prisma.InputJsonValue,
  metadata: chunk.metadata as unknown as Prisma.InputJsonValue,
});

export const chunkingRepository = {
  /** Single tenant+workspace query; no organization id is ever trusted from the client. */
  async findAccessibleById(documentId: string, userId: string): Promise<AccessibleDocument | null> {
    return prisma.document.findFirst({
      where: {
        id: documentId,
        deletedAt: null,
        workspace: {
          organization: {
            members: { some: { userId } },
          },
        },
      },
      include: { workspace: { select: { organizationId: true } } },
    });
  },

  /** Worker boundary after authorization has already happened. */
  async findById(documentId: string): Promise<Document | null> {
    return prisma.document.findUnique({ where: { id: documentId } });
  },

  /**
   * Atomic claim: two concurrent requests can never both enter chunk generation.
   * A retry may also take over a stale PROCESSING claim.
   */
  async claim(documentId: string, mode: ChunkMode, staleBefore: Date): Promise<boolean> {
    const claimCondition: Prisma.DocumentWhereInput = mode === 'chunk'
      ? { chunkingStatus: 'NOT_STARTED' }
      : {
          OR: [
            { chunkingStatus: 'FAILED' },
            { chunkingStatus: 'PROCESSING', chunkingStartedAt: { lt: staleBefore } },
          ],
        };

    const result = await prisma.document.updateMany({
      where: {
        id: documentId,
        deletedAt: null,
        extractionStatus: 'COMPLETED',
        ...claimCondition,
      },
      data: {
        chunkingStatus: 'PROCESSING',
        chunkingStartedAt: new Date(),
        chunkingCompletedAt: null,
        chunkingError: null,
        chunkCount: null,
        totalChunkTokens: null,
      },
    });

    return result.count === 1;
  },

  /**
   * Replaces the whole chunk set atomically. If validation or insertion fails, the
   * transaction rolls back and the previous chunks remain intact.
   */
  async replace(documentId: string, input: ReplaceChunksInput): Promise<Document> {
    return prisma.$transaction(async (tx) => {
      await tx.documentChunk.deleteMany({ where: { documentId } });
      if (input.chunks.length) {
        await tx.documentChunk.createMany({
          data: input.chunks.map((chunk) => chunkData(documentId, input, chunk)),
        });
      }

      return tx.document.update({
        where: { id: documentId },
        data: {
          chunkingStatus: 'COMPLETED',
          chunkingCompletedAt: new Date(),
          chunkCount: input.chunks.length,
          totalChunkTokens: input.totalTokenCount,
          chunkingError: null,

          // Replacing chunks invalidates all derived embedding metadata and vectors.
          // Old chunk rows (and their cascading vector rows) were removed above.
          embeddingStatus: 'NOT_STARTED',
          embeddingStartedAt: null,
          embeddingCompletedAt: null,
          embeddingModel: null,
          embeddingDimensions: null,
          embeddedChunkCount: null,
          embeddingError: null,
          vectorStatus: 'PENDING',
          vectorStartedAt: null,
          vectorCompletedAt: null,
          vectorStoredCount: 0,
          vectorFailedCount: 0,
          vectorError: null,
        },
      });
    });
  },

  async fail(documentId: string, code: string, message: string): Promise<Document> {
    return prisma.document.update({
      where: { id: documentId },
      data: {
        chunkingStatus: 'FAILED',
        chunkingCompletedAt: new Date(),
        chunkingError: `${code}: ${message}`,
      },
    });
  },

  async listForDocument(documentId: string, params: ListChunksParams): Promise<ChunkListResult> {
    const where: Prisma.DocumentChunkWhereInput = {
      documentId,
      ...(params.chunkId ? { id: params.chunkId } : {}),
      ...(params.pageNumber !== undefined ? { pageNumber: params.pageNumber } : {}),
      ...(params.sectionTitle ? { sectionTitle: { equals: params.sectionTitle, mode: 'insensitive' } } : {}),
    };

    const [chunks, total] = await Promise.all([
      prisma.documentChunk.findMany({
        where,
        orderBy: { chunkIndex: 'asc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.documentChunk.count({ where }),
    ]);

    return {
      chunks,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  },

  async findForDocument(documentId: string, chunkId: string): Promise<DocumentChunk | null> {
    return prisma.documentChunk.findFirst({ where: { id: chunkId, documentId } });
  },
};
