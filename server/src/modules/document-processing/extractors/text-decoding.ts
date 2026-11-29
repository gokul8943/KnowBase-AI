export interface DecodedText {
  text: string;
  encoding: string;
}

/**
 * Safely decodes user-supplied text without throwing on invalid UTF-8.
 * BOMs are honoured; UTF-8 is preferred, then Windows-1252 / Latin-1 as lossless fallbacks.
 */
export const decodeTextBuffer = (buffer: Buffer): DecodedText => {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(buffer.subarray(2)),
      encoding: 'utf-16le',
    };
  }

  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.from(buffer.subarray(2));
    swapped.swap16();
    return {
      text: new TextDecoder('utf-16le').decode(swapped),
      encoding: 'utf-16be',
    };
  }

  const bytes = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf
    ? buffer.subarray(3)
    : buffer;

  try {
    return {
      text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
      encoding: 'utf-8',
    };
  } catch {
    // TextDecoder with full ICU supports windows-1252; latin1 is always available as a last resort.
    try {
      return {
        text: new TextDecoder('windows-1252').decode(bytes),
        encoding: 'windows-1252',
      };
    } catch {
      return {
        text: new TextDecoder('latin1').decode(bytes),
        encoding: 'latin1',
      };
    }
  }
};
