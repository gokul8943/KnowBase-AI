import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, FileText, Loader2 } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { useExtractedContent } from '../hooks/useDocuments';

interface ExtractedContentPreviewProps {
  documentId: string;
  enabled?: boolean;
  limit?: number;
}

export function ExtractedContentPreview({ documentId, enabled = true, limit = 5000 }: ExtractedContentPreviewProps) {
  // Keying pagination state by document avoids resetting state inside an effect.
  const [pagination, setPagination] = useState({ documentId, offset: 0 });
  const offset = pagination.documentId === documentId ? pagination.offset : 0;
  const setOffset = (update: number | ((current: number) => number)) =>
    setPagination({
      documentId,
      offset: typeof update === 'number' ? update : update(offset),
    });

  const params = useMemo(() => ({ offset, limit }), [offset, limit]);
  const { data, isLoading, isFetching, error } = useExtractedContent(documentId, params, enabled);

  if (!enabled) {
    return (
      <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        Extracted text will appear here once processing completes.
      </div>
    );
  }

  return (
    <div className="space-y-3" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <FileText className="h-4 w-4 text-[#3157D5]" />
          Extracted text
          {data && (
            <span className="text-xs font-normal text-muted-foreground">
              {data.totalLength.toLocaleString()} chars
              {data.extractedWordCount != null && ` · ${data.extractedWordCount.toLocaleString()} words`}
            </span>
          )}
        </div>
        {isFetching && !isLoading && <Loader2 className="h-4 w-4 animate-spin text-[#3157D5]" />}
      </div>

      <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 font-mono text-xs leading-relaxed">
        {isLoading ? 'Loading extracted text…' : data?.content || 'No text is available for this document yet.'}
      </pre>

      {data?.pages && data.pages.length > 0 && (
        <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
          <span>Page boundaries:</span>
          {data.pages.slice(0, 12).map((page) => (
            <span key={page.pageNumber} className="rounded border px-1.5 py-0.5">
              p{page.pageNumber} ({page.startOffset}–{page.endOffset})
            </span>
          ))}
          {data.pages.length > 12 && <span>+{data.pages.length - 12} more</span>}
        </div>
      )}

      {error && (
        <p className="text-sm text-destructive">
          {(error as Error).message || 'The extracted text could not be loaded.'}
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={offset === 0 || isFetching}
          onClick={() => setOffset((current) => Math.max(0, current - limit))}
          className="gap-1.5"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Previous
        </Button>
        <span className="text-xs text-muted-foreground">
          {data ? `${data.offset.toLocaleString()}–${(data.offset + data.content.length).toLocaleString()}` : '0'}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!data?.hasMore || isFetching}
          onClick={() => setOffset(data?.nextOffset ?? offset + limit)}
          className="gap-1.5"
        >
          Next
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
