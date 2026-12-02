import dotenv from 'dotenv';
import { PGVECTOR_EMBEDDING_DIMENSIONS } from '../modules/vector-store/vector-store.constants';

dotenv.config();

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',

  database: {
    url: process.env.DATABASE_URL || '',
  },

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || '',
    refreshSecret: process.env.JWT_REFRESH_SECRET || '',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },

  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379',
  },

  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
    maxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100', 10),
  },

  bcrypt: {
    saltRounds: 12,
  },

  cookie: {
    name: 'refreshToken',
    options: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
    },
  },

  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
    folder: process.env.CLOUDINARY_FOLDER || 'knowbase-ai/documents',
  },

  upload: {
    maxFileSizeMb: parseInt(process.env.MAX_FILE_SIZE_MB || '20', 10),
    maxFilesPerUpload: parseInt(process.env.MAX_FILES_PER_UPLOAD || '5', 10),
  },

  processing: {
    // Extraction limits are independent of upload limits so they can be tuned separately.
    maxFileSizeMb: parseInt(process.env.MAX_EXTRACTION_FILE_SIZE_MB || process.env.MAX_FILE_SIZE_MB || '20', 10),
    maxExtractedTextLength: parseInt(process.env.MAX_EXTRACTED_TEXT_LENGTH || '5000000', 10),
    timeoutMs: parseInt(process.env.DOCUMENT_PROCESSING_TIMEOUT_MS || '120000', 10),
    minExtractedTextLength: parseInt(process.env.MIN_EXTRACTED_TEXT_LENGTH || '10', 10),
    minPdfTextCharsPerPage: parseInt(process.env.MIN_PDF_TEXT_CHARS_PER_PAGE || '10', 10),
    extractedContentMaxChars: parseInt(process.env.EXTRACTED_CONTENT_MAX_CHARS || '100000', 10),
  },

  // Phase 5: CHUNK_SIZE/MIN/MAX/OVERLAP are CHARACTER counts, not token counts.
  // tokenCount is a conservative estimate used as an embedding-model safety ceiling.
  chunking: {
    chunkSize: parseInt(process.env.CHUNK_SIZE || '800', 10),
    chunkOverlap: parseInt(process.env.CHUNK_OVERLAP || '150', 10),
    minChunkSize: parseInt(process.env.MIN_CHUNK_SIZE || '100', 10),
    maxChunkSize: parseInt(process.env.MAX_CHUNK_SIZE || '1000', 10),
    maxEstimatedTokens: parseInt(process.env.CHUNK_MAX_TOKENS || '512', 10),
    charsPerToken: Number(process.env.CHUNK_CHARS_PER_TOKEN || '3'),
    maxChunksPerDocument: parseInt(process.env.MAX_CHUNKS_PER_DOCUMENT || '20000', 10),
    timeoutMs: parseInt(process.env.DOCUMENT_CHUNKING_TIMEOUT_MS || '120000', 10),
  },

  // Phase 6: Gemini embeddings.
  embeddings: {
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
    dimensions: parseInt(process.env.GEMINI_EMBEDDING_DIMENSIONS || '1536', 10),
    batchSize: parseInt(process.env.EMBEDDING_BATCH_SIZE || '50', 10),
    maxRetries: parseInt(process.env.EMBEDDING_MAX_RETRIES || '3', 10),
    retryBaseMs: parseInt(process.env.EMBEDDING_RETRY_BASE_MS || '500', 10),
    timeoutMs: parseInt(process.env.EMBEDDING_TIMEOUT_MS || '120000', 10),
  },

  // Phase 7: pgvector persistence. `dimensions` is fixed by the database migration.
  vectorStore: {
    dimensions: PGVECTOR_EMBEDDING_DIMENSIONS,
    batchSize: parseInt(process.env.VECTOR_STORE_BATCH_SIZE || process.env.EMBEDDING_BATCH_SIZE || '50', 10),
    timeoutMs: parseInt(process.env.VECTOR_STORE_TIMEOUT_MS || '120000', 10),
  },
};

export const validateConfig = (): void => {
  const required = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET', 'GEMINI_API_KEY'];

  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  if (config.jwt.accessSecret.length < 32) {
    throw new Error('JWT_ACCESS_SECRET must be at least 32 characters');
  }

  if (config.jwt.refreshSecret.length < 32) {
    throw new Error('JWT_REFRESH_SECRET must be at least 32 characters');
  }

  if (config.upload.maxFileSizeMb < 1 || config.upload.maxFileSizeMb > 100) {
    throw new Error('MAX_FILE_SIZE_MB must be between 1 and 100');
  }

  if (config.upload.maxFilesPerUpload < 1 || config.upload.maxFilesPerUpload > 20) {
    throw new Error('MAX_FILES_PER_UPLOAD must be between 1 and 20');
  }

  const { processing } = config;
  if (!Number.isInteger(processing.maxFileSizeMb) || processing.maxFileSizeMb < 1 || processing.maxFileSizeMb > 100) {
    throw new Error('MAX_EXTRACTION_FILE_SIZE_MB must be between 1 and 100');
  }
  if (!Number.isInteger(processing.maxExtractedTextLength) || processing.maxExtractedTextLength < 100 || processing.maxExtractedTextLength > 50000000) {
    throw new Error('MAX_EXTRACTED_TEXT_LENGTH must be between 100 and 50000000');
  }
  if (!Number.isInteger(processing.timeoutMs) || processing.timeoutMs < 1000 || processing.timeoutMs > 600000) {
    throw new Error('DOCUMENT_PROCESSING_TIMEOUT_MS must be between 1000 and 600000');
  }
  if (!Number.isInteger(processing.minExtractedTextLength) || processing.minExtractedTextLength < 0 || processing.minExtractedTextLength > 1000) {
    throw new Error('MIN_EXTRACTED_TEXT_LENGTH must be between 0 and 1000');
  }
  if (!Number.isInteger(processing.minPdfTextCharsPerPage) || processing.minPdfTextCharsPerPage < 0 || processing.minPdfTextCharsPerPage > 1000) {
    throw new Error('MIN_PDF_TEXT_CHARS_PER_PAGE must be between 0 and 1000');
  }
  if (!Number.isInteger(processing.extractedContentMaxChars) || processing.extractedContentMaxChars < 1000 || processing.extractedContentMaxChars > 1000000) {
    throw new Error('EXTRACTED_CONTENT_MAX_CHARS must be between 1000 and 1000000');
  }

  const { chunking } = config;
  if (!Number.isInteger(chunking.chunkSize) || chunking.chunkSize < 50 || chunking.chunkSize > 8000) {
    throw new Error('CHUNK_SIZE must be between 50 and 8000 characters');
  }
  if (!Number.isInteger(chunking.chunkOverlap) || chunking.chunkOverlap < 0 || chunking.chunkOverlap >= chunking.chunkSize) {
    throw new Error('CHUNK_OVERLAP must be non-negative and smaller than CHUNK_SIZE');
  }
  if (!Number.isInteger(chunking.minChunkSize) || chunking.minChunkSize < 1 || chunking.minChunkSize > chunking.chunkSize) {
    throw new Error('MIN_CHUNK_SIZE must be between 1 and CHUNK_SIZE');
  }
  if (!Number.isInteger(chunking.maxChunkSize) || chunking.maxChunkSize < chunking.chunkSize || chunking.maxChunkSize > 16000) {
    throw new Error('MAX_CHUNK_SIZE must be at least CHUNK_SIZE and at most 16000 characters');
  }
  if (!Number.isInteger(chunking.maxEstimatedTokens) || chunking.maxEstimatedTokens < 32 || chunking.maxEstimatedTokens > 8192) {
    throw new Error('CHUNK_MAX_TOKENS must be between 32 and 8192');
  }
  if (!Number.isFinite(chunking.charsPerToken) || chunking.charsPerToken < 1 || chunking.charsPerToken > 10) {
    throw new Error('CHUNK_CHARS_PER_TOKEN must be between 1 and 10');
  }
  if (!Number.isInteger(chunking.maxChunksPerDocument) || chunking.maxChunksPerDocument < 1 || chunking.maxChunksPerDocument > 100000) {
    throw new Error('MAX_CHUNKS_PER_DOCUMENT must be between 1 and 100000');
  }
  if (!Number.isInteger(chunking.timeoutMs) || chunking.timeoutMs < 1000 || chunking.timeoutMs > 600000) {
    throw new Error('DOCUMENT_CHUNKING_TIMEOUT_MS must be between 1000 and 600000');
  }

  const { embeddings } = config;
  if (!embeddings.model.trim()) {
    throw new Error('GEMINI_EMBEDDING_MODEL must be a non-empty string');
  }
  if (!Number.isInteger(embeddings.dimensions) || embeddings.dimensions < 128 || embeddings.dimensions > 3072) {
    throw new Error('GEMINI_EMBEDDING_DIMENSIONS must be between 128 and 3072');
  }
  if (!Number.isInteger(embeddings.batchSize) || embeddings.batchSize < 1 || embeddings.batchSize > 100) {
    throw new Error('EMBEDDING_BATCH_SIZE must be between 1 and 100');
  }
  if (!Number.isInteger(embeddings.maxRetries) || embeddings.maxRetries < 0 || embeddings.maxRetries > 10) {
    throw new Error('EMBEDDING_MAX_RETRIES must be between 0 and 10');
  }
  if (!Number.isInteger(embeddings.retryBaseMs) || embeddings.retryBaseMs < 100 || embeddings.retryBaseMs > 60000) {
    throw new Error('EMBEDDING_RETRY_BASE_MS must be between 100 and 60000');
  }
  if (!Number.isInteger(embeddings.timeoutMs) || embeddings.timeoutMs < 1000 || embeddings.timeoutMs > 600000) {
    throw new Error('EMBEDDING_TIMEOUT_MS must be between 1000 and 600000');
  }
  if (embeddings.dimensions !== PGVECTOR_EMBEDDING_DIMENSIONS) {
    throw new Error(
      `GEMINI_EMBEDDING_DIMENSIONS must be ${PGVECTOR_EMBEDDING_DIMENSIONS} to match the pgvector column. ` +
        'Changing dimensions requires a new PostgreSQL migration.'
    );
  }

  const { vectorStore } = config;
  if (!Number.isInteger(vectorStore.batchSize) || vectorStore.batchSize < 1 || vectorStore.batchSize > 100) {
    throw new Error('VECTOR_STORE_BATCH_SIZE must be between 1 and 100');
  }
  if (!Number.isInteger(vectorStore.timeoutMs) || vectorStore.timeoutMs < 1000 || vectorStore.timeoutMs > 600000) {
    throw new Error('VECTOR_STORE_TIMEOUT_MS must be between 1000 and 600000');
  }
};
