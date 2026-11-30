import { effectiveChunkLimit, packingLimit, type ChunkingConfig } from '../chunking.config';
import type { ChunkSourceMetadata, TextSpan } from '../chunking.types';

type Boundary = ChunkSourceMetadata['boundaryStrategy'];

export interface TextUnit extends TextSpan {
  boundary: Boundary;
}

export interface PackedChunk {
  start: number;
  end: number;
  content: string;
  overlapCharacters: number;
  boundaryStrategy: Boundary;
}

const span = (text: string, base: number, start: number, end: number, boundary: Boundary): TextUnit => ({
  text: text.slice(start, end),
  start: base + start,
  end: base + end,
  boundary,
});

const sentenceSpans = (text: string, base: number): TextUnit[] => {
  const units: TextUnit[] = [];
  const separator = /[.!?。！？…]+(?:\s+|$)/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = separator.exec(text)) !== null) {
    const end = match.index + match[0].length;
    if (text.slice(cursor, end).trim()) units.push(span(text, base, cursor, end, 'sentence'));
    cursor = end;
  }

  if (cursor < text.length && text.slice(cursor).trim()) {
    units.push(span(text, base, cursor, text.length, 'sentence'));
  }

  return units;
};

const wordSpans = (text: string, base: number): TextUnit[] => {
  const units: TextUnit[] = [];
  const separator = /\S+\s*/g;
  let match: RegExpExecArray | null;

  while ((match = separator.exec(text)) !== null) {
    units.push(span(text, base, match.index, match.index + match[0].length, 'word'));
  }

  return units;
};

const lineSpans = (text: string, base: number): TextUnit[] => {
  const units: TextUnit[] = [];
  let cursor = 0;

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '\n') continue;
    const end = index + 1;
    if (text.slice(cursor, end).trim()) units.push(span(text, base, cursor, end, 'line'));
    cursor = end;
  }

  if (cursor < text.length && text.slice(cursor).trim()) {
    units.push(span(text, base, cursor, text.length, 'line'));
  }

  return units;
};

/** CSV rows are emitted as `Header: value | Header: value`; split between fields, never mid-value. */
const fieldSpans = (text: string, base: number): TextUnit[] => {
  const units: TextUnit[] = [];
  let cursor = 0;

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '|') continue;
    const end = index + 1;
    if (text.slice(cursor, end).trim()) units.push(span(text, base, cursor, end, 'word'));
    cursor = end;
  }

  if (cursor < text.length && text.slice(cursor).trim()) {
    units.push(span(text, base, cursor, text.length, 'word'));
  }

  return units;
};

const characterSpans = (text: string, base: number, limit: number): TextUnit[] => {
  const units: TextUnit[] = [];
  for (let index = 0; index < text.length; index += limit) {
    units.push(span(text, base, index, Math.min(index + limit, text.length), 'character'));
  }
  return units;
};

/**
 * Boundary priority: sentence/line/field -> word -> character.
 * Oversized atomic units are recursively split with the next boundary only.
 */
export const splitIntoUnits = (
  source: TextSpan,
  kind: 'paragraph' | 'heading' | 'list' | 'code' | 'row',
  limit: number
): TextUnit[] => {
  const primary = kind === 'code' ? lineSpans(source.text, source.start) : kind === 'row'
    ? fieldSpans(source.text, source.start)
    : sentenceSpans(source.text, source.start);

  const units: TextUnit[] = [];

  for (const candidate of primary) {
    if (candidate.text.length <= limit) {
      units.push(candidate);
      continue;
    }

    for (const word of wordSpans(candidate.text, candidate.start)) {
      if (word.text.length <= limit) {
        units.push(word);
        continue;
      }
      units.push(...characterSpans(word.text, word.start, limit));
    }
  }

  return units;
};

const totalLength = (units: TextUnit[]): number => units.reduce((sum, unit) => sum + unit.text.length, 0);

const tailUnits = (units: TextUnit[], overlap: number): { units: TextUnit[]; characters: number } => {
  const tail: TextUnit[] = [];
  let characters = 0;

  for (let index = units.length - 1; index >= 0; index -= 1) {
    const unit = units[index];
    if (characters + unit.text.length > overlap) break;
    tail.unshift(unit);
    characters += unit.text.length;
  }

  return { units: tail, characters };
};

/**
 * Greedy packing that keeps chunks at CHUNK_SIZE characters where possible, uses
 * trailing sentence/word units for overlap and never exceeds the hard limit.
 */
export const packUnits = (
  source: TextSpan,
  units: TextUnit[],
  options: ChunkingConfig
): PackedChunk[] => {
  if (units.length === 0) return [];

  const target = packingLimit(options);
  const hardLimit = effectiveChunkLimit(options);
  const packed: PackedChunk[] = [];

  let current: TextUnit[] = [];
  let currentLength = 0;
  let overlapCharacters = 0;

  const emit = (): void => {
    if (!current.length) return;
    const start = current[0].start;
    const end = current[current.length - 1].end;
    packed.push({
      start,
      end,
      content: source.text.slice(start - source.start, end - source.start),
      overlapCharacters,
      boundaryStrategy: current[current.length - 1].boundary,
    });
  };

  for (const unit of units) {
    if (current.length && currentLength + unit.text.length > target) {
      emit();
      const tail = tailUnits(current, options.chunkOverlap);
      current = tail.units;
      overlapCharacters = tail.characters;
      currentLength = totalLength(current);

      // Never let overlap prevent progress or exceed the absolute ceiling.
      while (current.length && currentLength + unit.text.length > hardLimit) {
        current.shift();
        currentLength = totalLength(current);
        overlapCharacters = currentLength;
      }
      while (current.length && currentLength + unit.text.length > target) {
        current.shift();
        currentLength = totalLength(current);
        overlapCharacters = currentLength;
      }
      if (!current.length) overlapCharacters = 0;
    }

    current.push(unit);
    currentLength += unit.text.length;
  }

  emit();
  return packed;
};
