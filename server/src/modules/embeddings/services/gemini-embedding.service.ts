import { getGeminiClient } from '../../../config/gemini';
import { config } from '../../../config';
import { AppError } from '../../../shared/errors/AppError';
import { validateEmbeddingBatch, type EmbeddingVectorRecord } from '../utils/embedding-validator';

interface ChunkInput {
  chunkId: string;
  chunkIndex: number;
  content: string;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const isRetryable = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const status = (error as { status?: number; code?: number })?.status ?? (error as { status?: number; code?: number })?.code;
  if (status === 429 || (typeof status === 'number' && status >= 500)) return true;
  return ['429', 'rate', 'timeout', 'timed out', 'temporar', 'unavailable', 'econnreset', 'network'].some((s) =>
    message.includes(s)
  );
};

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new AppError('EMBEDDING_TIMEOUT', 'Embedding request timed out.', 504)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

export const geminiEmbeddingService = {
  async embedBatch(chunks: ChunkInput[]): Promise<EmbeddingVectorRecord[]> {
    const { embeddings } = config;
    const client = getGeminiClient();
    const contents = chunks.map((c) => c.content);

    let attempt = 0;
    let lastError: unknown;

    while (attempt <= embeddings.maxRetries) {
      try {
        const response = await withTimeout(
          client.models.embedContent({
            model: embeddings.model,
            contents,
            config: { outputDimensionality: embeddings.dimensions },
          }),
          embeddings.timeoutMs
        );

        const responseEmbeddings = (response as { embeddings?: Array<{ values?: number[]; index?: number }> }).embeddings;
        return validateEmbeddingBatch({
          expectedChunkIds: chunks.map((c) => c.chunkId),
          expectedChunkIndexes: chunks.map((c) => c.chunkIndex),
          embeddings: responseEmbeddings ?? [],
          expectedDimensions: embeddings.dimensions,
        });
      } catch (error) {
        lastError = error;
        if (error instanceof AppError && !['EMBEDDING_TIMEOUT'].includes(error.code)) {
          throw error;
        }
        if (attempt >= embeddings.maxRetries || !isRetryable(error)) {
          break;
        }
        const backoff = embeddings.retryBaseMs * Math.pow(2, attempt);
        const jitter = Math.floor(Math.random() * 100);
        await sleep(backoff + jitter);
        attempt += 1;
      }
    }

    if (lastError instanceof AppError) throw lastError;
    const message = lastError instanceof Error ? lastError.message : 'Embedding generation failed.';
    throw new AppError('EMBEDDING_PROVIDER_ERROR', message, 502);
  },
};