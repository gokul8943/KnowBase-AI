import { parse } from 'csv-parse';
import { AppError } from '../../../shared/errors/AppError';
import type { DocumentExtractor, ExtractionResult, ExtractorInput } from '../document-processing.types';
import { normalizeExtension } from './document-extractor.interface';

export class CsvExtractor implements DocumentExtractor {
  readonly name = 'csv';

  supports(input: Pick<ExtractorInput, 'mimeType' | 'extension'>): boolean {
    return normalizeExtension(input.extension) === 'csv' || input.mimeType === 'text/csv';
  }

  async extract({ buffer }: ExtractorInput): Promise<ExtractionResult> {
    const records: string[][] = [];

    try {
      // Async iteration avoids blocking the event loop while parsing large CSV files.
      const parser = parse(buffer, {
        bom: true,
        skip_empty_lines: true,
        relax_column_count: true,
        relax_quotes: true,
      });

      for await (const record of parser) {
        records.push((record as unknown[]).map((value) => (value == null ? '' : String(value))));
      }
    } catch {
      throw new AppError('INVALID_CSV', 'The CSV file could not be parsed. Check that it is a valid CSV file.', 422);
    }

    if (records.length === 0) {
      return { text: '', method: 'csv-parse', metadata: { rowCount: 0, columnCount: 0 } };
    }

    const [rawHeaders, ...rows] = records;
    const headers = rawHeaders.map((header, index) => header.trim() || `Column ${index + 1}`);
    const lines = [headers.join(' | ')];

    for (const row of rows) {
      lines.push(
        headers
          .map((header, index) => `${header}: ${row[index] ?? ''}`)
          .join(' | ')
      );
    }

    return {
      text: lines.join('\n'),
      method: 'csv-parse',
      metadata: { rowCount: rows.length, columnCount: headers.length },
    };
  }
}
