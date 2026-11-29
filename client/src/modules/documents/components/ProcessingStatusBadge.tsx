import { AlertTriangle, CheckCircle2, Clock3, Loader2, ScanLine } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { PROCESSING_STATUS_LABELS, PROCESSING_STATUS_VARIANTS } from '../types/document';
import type { ProcessingStatus } from '../types/document';

interface ProcessingStatusBadgeProps {
  status: ProcessingStatus;
  showLabel?: boolean;
  className?: string;
}

export function ProcessingStatusBadge({ status, showLabel = true, className }: ProcessingStatusBadgeProps) {
  const icon =
    status === 'PROCESSING' ? <Loader2 className="h-3 w-3 animate-spin text-[#3157D5]" /> :
    status === 'COMPLETED' ? <CheckCircle2 className="h-3 w-3" /> :
    status === 'FAILED' ? <AlertTriangle className="h-3 w-3" /> :
    status === 'REQUIRES_OCR' ? <ScanLine className="h-3 w-3" /> :
    <Clock3 className="h-3 w-3" />;

  return (
    <Badge variant={PROCESSING_STATUS_VARIANTS[status]} className={className} aria-label={PROCESSING_STATUS_LABELS[status]}>
      {icon}
      {showLabel && <span>{PROCESSING_STATUS_LABELS[status]}</span>}
    </Badge>
  );
}
