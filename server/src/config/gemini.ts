import { GoogleGenAI } from '@google/genai';
import { config } from './index';

let client: GoogleGenAI | null = null;

export const initGemini = (): void => {
  if (!config.embeddings.geminiApiKey) {
    throw new Error('Missing required Gemini configuration: GEMINI_API_KEY');
  }

  // Initialize lazily on first access, but validate eagerly at startup.
  client = new GoogleGenAI({ apiKey: config.embeddings.geminiApiKey });
};

export const getGeminiClient = (): GoogleGenAI => {
  if (!client) {
    if (!config.embeddings.geminiApiKey) {
      throw new Error('Missing required Gemini configuration: GEMINI_API_KEY');
    }
    client = new GoogleGenAI({ apiKey: config.embeddings.geminiApiKey });
  }
  return client;
};

export const getEmbeddingModel = (): string => config.embeddings.model;
export const getEmbeddingDimensions = (): number => config.embeddings.dimensions;
