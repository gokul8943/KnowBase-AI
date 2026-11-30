import type { SourceBlock, SourceFormat } from '../chunking.types';

interface DocumentLine {
  text: string;
  start: number;
  end: number;
}

interface Heading {
  level: number;
  title: string;
}

export interface ParsedDocument {
  blocks: SourceBlock[];
  columnHeaders?: string[];
}

const HEADING_PATTERN = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE_PATTERN = /^\s*(```|~~~)/;
const LIST_PATTERN = /^\s*(?:[-*+]|\d+[.)])\s+/;

export const getSourceFormat = (extension: string): SourceFormat => {
  const normalized = extension.replace(/^\./, '').toLowerCase();
  switch (normalized) {
    case 'pdf':
    case 'docx':
    case 'txt':
    case 'csv':
      return normalized;
    case 'md':
    case 'markdown':
      return 'markdown';
    default:
      return 'unknown';
  }
};

const linesWithOffsets = (text: string): DocumentLine[] => {
  const lines: DocumentLine[] = [];
  let offset = 0;

  for (const lineText of text.split('\n')) {
    lines.push({ text: lineText, start: offset, end: offset + lineText.length });
    offset += lineText.length + 1;
  }

  return lines;
};

/**
 * Groups consecutive lines into paragraphs. Blank lines are boundaries, except inside
 * fenced code blocks where they are meaningful content.
 */
const groupLines = (lines: DocumentLine[]): DocumentLine[][] => {
  const groups: DocumentLine[][] = [];
  let current: DocumentLine[] = [];
  let inFence = false;

  for (const line of lines) {
    const isFence = FENCE_PATTERN.test(line.text);

    if (isFence && !inFence) {
      if (current.length) groups.push(current);
      current = [line];
      inFence = true;
      continue;
    }

    if (isFence && inFence) {
      current.push(line);
      groups.push(current);
      current = [];
      inFence = false;
      continue;
    }

    if (inFence) {
      current.push(line);
      continue;
    }

    if (!line.text.trim()) {
      if (current.length) groups.push(current);
      current = [];
      continue;
    }

    current.push(line);
  }

  if (current.length) groups.push(current);
  return groups;
};

const groupText = (group: DocumentLine[]): string =>
  group.map((line) => line.text).join('\n');

/**
 * Parses extracted text into structure-preserving blocks with absolute source offsets.
 * Markdown/DOCX heading lines update the heading stack; CSV rows stay atomic.
 */
export const parseDocument = (text: string, format: SourceFormat): ParsedDocument => {
  const allLines = linesWithOffsets(text);
  if (allLines.every((line) => line.text.trim() === '')) return { blocks: [] };

  if (format === 'csv') {
    const lines = allLines.filter((line) => line.text.trim() !== '');
    const headerLine = lines[0];
    const columnHeaders = headerLine.text
      .split('|')
      .map((column) => column.trim())
      .filter(Boolean);

    const blocks: SourceBlock[] = lines.map((line, index) => ({
      text: line.text,
      start: line.start,
      end: line.end,
      kind: 'row',
      headingPath: [],
      sectionTitle: null,
      rowNumber: index, // 0 = header row; data rows start at 1.
      columnHeaders,
    }));

    return { blocks, columnHeaders };
  }

  const headingStack: Heading[] = [];
  const blocks: SourceBlock[] = [];

  for (const group of groupLines(allLines)) {
    const firstLine = group[0];
    const isCode = FENCE_PATTERN.test(firstLine.text);
    const headingMatch = !isCode ? HEADING_PATTERN.exec(firstLine.text) : null;

    if (headingMatch) {
      const level = headingMatch[1].length;
      const title = headingMatch[2].trim();
      while (headingStack.length && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, title });
    }

    const lastLine = group[group.length - 1];
    blocks.push({
      text: groupText(group),
      start: firstLine.start,
      end: lastLine.end,
      kind: headingMatch ? 'heading' : isCode ? 'code' : LIST_PATTERN.test(firstLine.text) ? 'list' : 'paragraph',
      headingPath: headingStack.map((heading) => heading.title),
      sectionTitle: headingStack.length ? headingStack[headingStack.length - 1].title : null,
    });
  }

  return { blocks };
};
