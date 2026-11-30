import { useState } from 'react';
import { AlertTriangle, Layers3, Loader2, Play, RefreshCw } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Pagination } from '../../../components/ui/pagination';
import { Separator } from '../../../components/ui/separator';
import {
  useChunkDocument,
  useChunkingStatus,
  useDocumentChunks,
  useRetryChunking,
} from '../hooks/useDocuments';
import { canRetryChunking } from '../types/document';
import { ChunkingStatusBadge } from './ChunkingStatusBadge';

interface ChunkingPanelProps {
  documentId: string;
}

export function ChunkingPanel({ documentId }: ChunkingPanelProps) {
  const [page, setPage] = useState(1);
  const statusQuery = useChunkingStatus(documentId);
  const chunkMutation = useChunkDocument();
  const retryMutation = useRetryChunking();

  const status = statusQuery.data?.chunkingStatus ?? 'NOT_STARTED';
  const chunksQuery = useDocumentChunks(documentId, { page, limit: 5 }, status === 'COMPLETED');
  const chunks = chunksQuery.data?.chunks ?? [];
  const pagination = chunksQuery.data?.pagination;
  const isBusy = status === 'PROCESSING' || chunkMutation.isPending || retryMutation.isPending;

  const generate = () => {
    if (status === 'FAILED') {
      retryMutation.mutate(documentId);
      return;
    }
    chunkMutation.mutate(documentId);
  };

  return (
    <div className="space-y-3" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Layers3 className="h-4 w-4 text-[#3157D5]" />
          Text chunks
          <ChunkingStatusBadge status={status} />
          {statusQuery.isFetching && status === 'PROCESSING' && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3157D5]" aria-label="Checking chunking status" />
          )}
        </div>
        {(status === 'NOT_STARTED' || canRetryChunking(status)) && (
          <Button
            type="button"
            size="sm"
            onClick={generate}
            disabled={isBusy}
            className="gap-2 bg-[#3157D5] text-white hover:bg-[#2848B4]"
          >
            {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : status === 'FAILED' ? <RefreshCw className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {status === 'FAILED' ? 'Retry chunking' : 'Generate chunks'}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span>Chunks: <strong className="text-foreground">{statusQuery.data?.chunkCount ?? 0}</strong></span>
        <span>Est. tokens: <strong className="text-foreground">{(statusQuery.data?.totalChunkTokens ?? 0).toLocaleString()}</strong></span>
      </div>

      {status === 'PROCESSING' && (
        <div className="space-y-1.5 rounded-lg bg-[#3157D5]/10 p-3 text-sm text-[#3157D5]">
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Generating chunks in the background. This dialog updates automatically.
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#3157D5]/20">
            <div className="h-full w-1/3 animate-pulse rounded-full bg-[#3157D5]" />
          </div>
        </div>
      )}

      {status === 'FAILED' && (
        <div className="flex gap-2 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>{statusQuery.data?.chunkingError ?? 'Chunking failed. You can safely retry.'}</span>
        </div>
      )}

      {status === 'COMPLETED' && (
        <div className="space-y-3">
          <Separator />
          {chunksQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading chunks…</p>
          ) : chunks.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No chunks are available yet.
            </p>
          ) : (
            <div className="space-y-3">
              {chunks.map((chunk) => (
                <div key={chunk.id} className="rounded-lg border bg-muted/20 p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <Badge variant="info">Chunk #{chunk.chunkIndex + 1}</Badge>
                    {chunk.pageNumber != null && <Badge variant="secondary">Page {chunk.pageNumber}</Badge>}
                    {chunk.sectionTitle && <Badge variant="secondary">{chunk.sectionTitle}</Badge>}
                    {chunk.metadata.sourceRows && (
                      <Badge variant="secondary">Rows {chunk.metadata.sourceRows.start}–{chunk.metadata.sourceRows.end}</Badge>
                    )}
                    <span className="ml-auto text-[11px] text-muted-foreground">
                      {chunk.characterCount} chars · {chunk.tokenCount} est. tokens
                    </span>
                  </div>
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed">
                    {chunk.content}
                  </pre>
                </div>
              ))}
              {pagination && pagination.totalPages > 1 && (
                <Pagination currentPage={page} totalPages={pagination.totalPages} onPageChange={setPage} />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
