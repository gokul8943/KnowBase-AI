import dotenv from 'dotenv';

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
};

export const validateConfig = (): void => {
  const required = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];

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
};
