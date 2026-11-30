import { describe, expect, it } from 'vitest';
import { documentChunkingService } from './services/document-chunking.service';
import { estimateTokenCount } from './utils/token-counter';
import type { ChunkingConfig } from './chunking.config';
import type { ChunkingInput } from './chunking.types';

const options: Partial<ChunkingConfig> = {
  chunkSize: 200,
  chunkOverlap: 30,
  minChunkSize: 50,
  maxChunkSize: 300,
  maxEstimatedTokens: 512,
  charsPerToken: 3,
  maxChunksPerDocument: 1000,
};

const run = (input: Partial<ChunkingInput>) =>
  documentChunkingService.chunkDocument({
    extension: 'txt',
    text: '',
    ...input,
    options: { ...options, ...input.options },
  });

const paragraphs = [
  'The onboarding guide explains how teams create their first workspace. Each workspace keeps its own documents and members isolated from every other organization.',
  'Administrators invite teammates by email. invitations expire after seven days and can be revoked at any time from the organization settings page.',
  'Documents are uploaded to secure storage. Text extraction runs in the background and stores the cleaned result next to the original document record.',
];

describe('document chunking algorithm', () => {
  it('chunks normal paragraphs without losing content or exceeding limits', () => {
    const text = paragraphs.join('\n\n');
    const result = run({ text });

    expect(result.chunks.length).toBeGreaterThan(1);
    expect(result.stats.chunkCount).toBe(result.chunks.length);
    result.chunks.forEach((chunk, index) => {
      expect(chunk.chunkIndex).toBe(index);
      expect(chunk.content.length).toBeGreaterThan(0);
      expect(chunk.characterCount).toBe(chunk.content.length);
      expect(chunk.characterCount).toBeLessThanOrEqual(300);
      expect(chunk.tokenCount).toBe(estimateTokenCount(chunk.content, 3));
    });

    const joined = result.chunks.map((chunk) => chunk.content).join(' ').replace(/\s+/g, ' ');
    for (const paragraph of paragraphs) {
      expect(joined).toContain(paragraph.slice(0, 40));
    }
  });

  it('preserves heading hierarchy and section titles', () => {
    const text = '# Onboarding\n\nCreate a workspace first.\n\n## Invite members\n\nSend invitations from settings.';
    const result = run({ extension: 'md', text });

    expect(result.chunks.some((chunk) => chunk.sectionTitle === 'Onboarding')).toBe(true);
    expect(result.chunks.some((chunk) => chunk.sectionTitle === 'Invite members')).toBe(true);
    expect(result.chunks.some((chunk) => chunk.headingPath.includes('Onboarding'))).toBe(true);
  });

  it('prefers sentence boundaries over arbitrary character cuts', () => {
    const text = Array.from({ length: 8 }, (_, index) => `Sentence number ${index + 1} explains one complete idea.`).join(' ');
    const result = run({ text, options: { chunkSize: 150, chunkOverlap: 0 } });

    expect(result.chunks.length).toBeGreaterThan(1);
    expect(result.chunks.slice(0, -1).every((chunk) => chunk.content.trim().endsWith('.'))).toBe(true);
  });

  it('applies overlap using complete trailing units', () => {
    const sentences = Array.from({ length: 10 }, (_, index) => `Detail ${index + 1} is important here.`);
    const result = run({ text: sentences.join(' '), options: { chunkSize: 150, chunkOverlap: 45 } });

    expect(result.chunks.length).toBeGreaterThan(1);
    const firstTail = result.chunks[0].content.trim().split(/(?<=\.)\s+/).slice(-1)[0];
    expect(result.chunks[1].content).toContain(firstTail);
  });

  it('merges short chunks up to the configured minimum', () => {
    const text = [
      'Short note one about workspace setup.',
      'Short note two about member invitations.',
      'Short note three about document upload.',
    ].join('\n\n');
    const result = run({ text, options: { chunkSize: 200, chunkOverlap: 0, minChunkSize: 100 } });

    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0].characterCount).toBeGreaterThanOrEqual(100);
  });

  it('keeps estimated tokens within the embedding safety ceiling', () => {
    const text = Array.from({ length: 12 }, (_, index) => `Token safety paragraph number ${index + 1}.`).join('\n\n');
    const result = run({ text, options: { chunkSize: 200, maxEstimatedTokens: 24, charsPerToken: 3 } });

    expect(result.chunks.length).toBeGreaterThan(1);
    result.chunks.forEach((chunk) => {
      expect(chunk.tokenCount).toBeLessThanOrEqual(24);
      expect(chunk.tokenCount).not.toBe(chunk.characterCount);
    });
  });

  it('preserves PDF page boundaries and page ranges', () => {
    const pageOne = 'First page describes the project goals and scope in detail.';
    const pageTwo = 'Second page lists the rollout steps and owners for each task.';
    const text = `${pageOne}\n\n${pageTwo}`;
    const offsets = [
      { pageNumber: 1, startOffset: 0, endOffset: pageOne.length },
      { pageNumber: 2, startOffset: pageOne.length + 2, endOffset: text.length },
    ];

    const result = run({ extension: 'pdf', text, extractionMetadata: { pages: offsets } });

    expect(result.chunks).toHaveLength(2);
    expect(result.chunks[0].pageNumber).toBe(1);
    expect(result.chunks[0].pageStart).toBe(0);
    expect(result.chunks[1].pageNumber).toBe(2);
    expect(result.chunks[1].pageEnd).toBe(text.length);
  });

  it('preserves DOCX heading metadata', () => {
    const text = '# Quarterly Report\n\nRevenue increased steadily.\n\n## Risks\n\nSupply costs remain volatile.';
    const result = run({ extension: 'docx', text });

    expect(result.chunks.some((chunk) => chunk.headingPath[0] === 'Quarterly Report')).toBe(true);
    expect(result.chunks.some((chunk) => chunk.sectionTitle === 'Risks')).toBe(true);
  });

  it('handles markdown sections, lists and code blocks', () => {
    const text = [
      '# API Guide',
      '',
      '## Authentication',
      '',
      '- Send a bearer token',
      '- Refresh when expired',
      '',
      '```ts',
      'const token = getToken();',
      '```',
    ].join('\n');
    const result = run({ extension: 'md', text, options: { chunkOverlap: 0, minChunkSize: 20 } });

    expect(result.chunks.length).toBeGreaterThan(0);
    expect(result.chunks.some((chunk) => chunk.metadata.sourceFormat === 'markdown')).toBe(true);
    expect(result.chunks.some((chunk) => chunk.headingPath.includes('API Guide'))).toBe(true);
    expect(result.chunks.some((chunk) => chunk.content.includes('getToken'))).toBe(true);
  });

  it('preserves CSV rows and row ranges', () => {
    const text = [
      'Name | Role | Team | Location | Notes',
      'Asha | Administrator | Platform Engineering | London | Owns the ingestion pipeline',
      'Ben | Member | Search Relevance | Berlin | Reviews ranking quality',
      'Cara | Member | Growth Analytics | Toronto | Builds adoption reports',
    ].join('\n');
    const result = run({ extension: 'csv', text, options: { chunkSize: 150, chunkOverlap: 0, minChunkSize: 20 } });

    expect(result.chunks.length).toBeGreaterThan(1);
    expect(result.chunks.every((chunk) => chunk.content.includes(' | '))).toBe(true);
    expect(result.chunks.every((chunk) => !chunk.content.trim().startsWith('|'))).toBe(true);
    expect(result.chunks.some((chunk) => chunk.metadata.sourceRows?.start === 1)).toBe(true);
    expect(result.chunks.some((chunk) => chunk.metadata.sourceRows?.end === 3)).toBe(true);
    expect(result.chunks.every((chunk) => chunk.metadata.columnHeaders?.length === 5)).toBe(true);
  });

  it('rejects empty extracted content', () => {
    expect(() => run({ text: '   \n\n' })).toThrowError(/no usable text/i);
  });

  it('handles very large documents with sequential indexes', () => {
    const paragraph = 'A detailed paragraph about enterprise search and retrieval quality. '.repeat(4);
    const text = Array.from({ length: 600 }, () => paragraph).join('\n\n');

    const result = run({
      text,
      options: { ...options, chunkSize: 800, chunkOverlap: 150, maxChunkSize: 1000, maxChunksPerDocument: 5000 },
    });

    expect(result.chunks.length).toBeGreaterThan(100);
    result.chunks.forEach((chunk, index) => expect(chunk.chunkIndex).toBe(index));
  });
});
