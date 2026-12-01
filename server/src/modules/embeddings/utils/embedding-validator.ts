import { AppError } from '../../../shared/errors/AppError';

export interface EmbeddingVectorRecord {
  chunkId: string;
  chunkIndex: number;
  vector: number[];
}

export const validateEmbeddingBatch = (params: {
  expectedChunkIds: string[];
  expectedChunkIndexes: number[];
  embeddings: Array<{ values?: number[] | null; index?: number | null } | null | undefined>;
  expectedDimensions: number;
}): EmbeddingVectorRecord[] => {
  const { expectedChunkIds, expectedChunkIndexes, embeddings, expectedDimensions } = params;

  if (!Array.isArray(embeddings)) {
    throw new AppError('INVALID_EMBEDDING_RESPONSE', 'Embedding provider returned an invalid response.', 502);
  }

  if (embeddings.length !== expectedChunkIds.length) {
    throw new AppError(
      'EMBEDDING_COUNT_MISMATCH',
      `Expected ${expectedChunkIds.length} embeddings but received ${embeddings.length}.`,
      502
    );
  }

  const seenIndexes = new Set<number>();
  const records: EmbeddingVectorRecord[] = [];

  embeddings.forEach((entry, responsePosition) => {
    const index = typeof entry?.index === 'number' ? entry.index : responsePosition;
    if (!Number.isInteger(index) || index < 0 || index >= expectedChunkIds.length) {
      throw new AppError('INVALID_EMBEDDING_INDEX', 'Embedding response contained an invalid index.', 502);
    }
    if (seenIndexes.has(index)) {
      throw new AppError('DUPLICATE_EMBEDDING_INDEX', 'Embedding response contained duplicate indexes.', 502);
    }
    seenIndexes.add(index);

    const values = entry?.values;
    if (!Array.isArray(values)) {
      throw new AppError('INVALID_EMBEDDING_VECTOR', 'Embedding vector is missing or invalid.', 502);
    }
    if (values.length !== expectedDimensions) {
      throw new AppError(
        'INVALID_EMBEDDING_DIMENSIONS',
        `Expected ${expectedDimensions} dimensions but received ${values.length}.`,
        502
      );
    }
    for (let i = 0; i < values.length; i += 1) {
      const value = values[i];
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new AppError('INVALID_EMBEDDING_VALUE', 'Embedding vector contains a non-finite value.', 502);
      }
    }

    records.push({
      chunkId: expectedChunkIds[index],
      chunkIndex: expectedChunkIndexes[index],
      vector: values,
    });
  });

  if (records.length !== expectedChunkIds.length) {
    throw new AppError('EMBEDDING_MAPPING_INCOMPLETE', 'Not all chunks were mapped to embeddings.', 502);
  }

  return records.sort((a, b) => a.chunkIndex - b.chunkIndex);
};