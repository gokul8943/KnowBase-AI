import { AlertTriangle, CheckCircle2, Clock3, Loader2 } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { CHUNKING_STATUS_LABELS, CHUNKING_STATUS_VARIANTS } from '../types/document';
import type { ChunkingStatus } from '../types/document';

interface ChunkingStatusBadgeProps {
  status: ChunkingStatus;
  showLabel?: boolean;
  className?: string;
}

export function ChunkingStatusBadge({ status, showLabel = true, className }: ChunkingStatusBadgeProps) {
  const icon =
    status === 'PROCESSING' ? <Loader2 className="h-3 w-3 animate-spin text-[#3157D5]" /> :
    status === 'COMPLETED' ? <CheckCircle2 className="h-3 w-3" /> :
    status === 'FAILED' ? <AlertTriangle className="h-3 w-3" /> :
    <Clock3 className="h-3 w-3" />;

  return (
    <Badge variant={CHUNKING_STATUS_VARIANTS[status]} className={className} aria-label={CHUNKING_STATUS_LABELS[status]}>
      {icon}
      {showLabel && <span>{CHUNKING_STATUS_LABELS[status]}</span>}
    </Badge>
  );
}
