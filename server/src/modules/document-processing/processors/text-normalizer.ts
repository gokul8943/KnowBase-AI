const stripControlCharacters = (value: string): string =>
  Array.from(value)
    .filter((char) => {
      const code = char.charCodeAt(0);
      return !(
        (code >= 0x0000 && code <= 0x0008) ||
        code === 0x000b ||
        (code >= 0x000e && code <= 0x001f) ||
        code === 0x007f
      );
    })
    .join('');

/**
 * Conservative normalization: removes invisible noise and fixes whitespace without
 * destroying headings, list indentation, punctuation or fenced code blocks.
 */
export const normalizeText = (input: string): string => {
  if (!input) return '';

  const normalized = input
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n\n')
    .replace(/^\uFEFF/, '')
    .normalize('NFC');

  const output: string[] = [];
  let blankRun = 0;
  let inCodeFence = false;

  for (const rawLine of normalized.split('\n')) {
    const line = stripControlCharacters(rawLine).replace(/[ \t]+$/g, '');

    const isFence = /^\s*(```|~~~)/.test(line);
    const preserveLine = inCodeFence || isFence;
    let normalizedLine = line;

    if (!preserveLine) {
      const indentation = line.match(/^[ \t]*/)?.[0] ?? '';
      normalizedLine = indentation + line.slice(indentation.length).replace(/ {2,}/g, ' ');
    }

    if (!preserveLine && normalizedLine.trim() === '') {
      blankRun += 1;
      // Keep at most one blank line between paragraphs.
      if (blankRun > 1) continue;
      output.push('');
      continue;
    }

    blankRun = 0;
    output.push(normalizedLine);

    if (isFence) inCodeFence = !inCodeFence;
  }

  // Trim boundary blank lines without stripping meaningful leading indentation from the first line.
  while (output[0] === '') output.shift();
  while (output[output.length - 1] === '') output.pop();

  return output.join('\n');
};
