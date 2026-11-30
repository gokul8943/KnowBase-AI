import { useState } from 'react';
import { format } from 'date-fns';
import { X, Download, Eye, Trash2, Edit2, Copy, FileText, Table as TableIcon, Shield, User, Play, RefreshCw, Loader2, AlertTriangle } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Label } from '../../../components/ui/label';
import { Input } from '../../../components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../../components/ui/dialog';
import { Separator } from '../../../components/ui/separator';
import { useDeleteDocument, useUpdateDocument, useProcessingStatus, useProcessDocument, useRetryProcessing } from '../hooks/useDocuments';
import { documentApi } from '../api/documentApi';
import { ProcessingStatusBadge } from './ProcessingStatusBadge';
import { ExtractedContentPreview } from './ExtractedContentPreview';
import { ChunkingPanel } from './ChunkingPanel';
import { ChunkingStatusBadge } from './ChunkingStatusBadge';
import type { DocumentResponse } from '../types/document';
import { STATUS_LABELS, FILE_TYPE_LABELS, formatFileSize, canRetryProcessing } from '../types/document';

const STATUS_VARIANTS = {
  PENDING: 'warning' as const,
  UPLOADING: 'info' as const,
  UPLOADED: 'success' as const,
  FAILED: 'destructive' as const,
  DELETING: 'warning' as const,
  DELETED: 'secondary' as const,
};

interface DocumentDetailsProps {
  document: DocumentResponse | null;
  isOpen: boolean;
  onClose: () => void;
  onRefresh: () => void;
  userRole: 'OWNER' | 'ADMIN' | 'MEMBER';
  currentUserId: string;
}

export function DocumentDetails({ document, isOpen, onClose, onRefresh, userRole, currentUserId }: DocumentDetailsProps) {
  const deleteMutation = useDeleteDocument();
  const updateMutation = useUpdateDocument();
  const processMutation = useProcessDocument();
  const retryMutation = useRetryProcessing();
  const statusQuery = useProcessingStatus(document?.id ?? '');
  const processingStatus = statusQuery.data?.processingStatus ?? document?.processingStatus ?? 'NOT_STARTED';
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');

  const handleProcess = () => {
    if (!document) return;
    processMutation.mutate(document.id, { onSuccess: () => onRefresh() });
  };

  const handleRetry = () => {
    if (!document) return;
    retryMutation.mutate(document.id, { onSuccess: () => onRefresh() });
  };

  const canDelete = userRole === 'OWNER' || userRole === 'ADMIN' || document?.uploadedById === currentUserId;
  const canEdit = userRole === 'OWNER' || userRole === 'ADMIN' || document?.uploadedById === currentUserId;

  const handleDownload = async () => {
    if (!document) return;
    const data = await documentApi.download(document.id);
    if (data?.downloadUrl) {
      window.open(data.downloadUrl, '_blank');
    }
  };

  const handlePreview = async () => {
    if (!document) return;
    const data = await documentApi.preview(document.id);
    if (data?.previewUrl) {
      window.open(data.previewUrl, '_blank');
    }
  };

  const handleDelete = async () => {
    if (!document) return;
    if (confirm(`Are you sure you want to delete "${document?.originalName}"? This action cannot be undone.`)) {
      await deleteMutation.mutateAsync(document!.id);
      onRefresh();
      onClose();
    }
  };

  const handleEditSave = async () => {
    if (!document) return;
    if (editName.trim() && editName !== document?.name) {
      await updateMutation.mutateAsync({ documentId: document!.id, name: editName.trim() });
      onRefresh();
      setIsEditing(false);
    }
  };

  const getFileIcon = (extension: string) => {
    switch (extension) {
      case 'pdf':
        return <FileText className="h-8 w-8 text-red-500" />;
      case 'docx':
        return <FileText className="h-8 w-8 text-blue-500" />;
      case 'txt':
      case 'md':
        return <FileText className="h-8 w-8 text-gray-500" />;
      case 'csv':
        return <TableIcon className="h-8 w-8 text-green-500" />;
      default:
        return <FileText className="h-8 w-8 text-gray-500" />;
    }
  };

  if (!document) {
    return null;
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="flex items-start justify-between">
          <div className="flex items-center gap-4 flex-1">
            <div className="h-16 w-16 rounded-xl bg-muted flex items-center justify-center flex-shrink-0">
              {getFileIcon(document.extension)}
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-xl truncate">{document.originalName}</DialogTitle>
              <p className="text-sm text-muted-foreground">
                {FILE_TYPE_LABELS[document.extension as keyof typeof FILE_TYPE_LABELS] || document.extension.toUpperCase()}
                {' • '}
                {formatFileSize(BigInt(document.size))}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-5 w-5" />
          </Button>
        </DialogHeader>

        <Card className="border-0 shadow-none mt-4">
          <CardContent className="space-y-6 pt-0">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">File Name</Label>
                {isEditing ? (
                  <Input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleEditSave()}
                    onBlur={handleEditSave}
                    autoFocus
                  />
                ) : (
                  <p className="font-medium">{document.name}</p>
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Original Name</Label>
                <p>{document.originalName}</p>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">File Type</Label>
                <Badge variant="secondary" className="gap-1">
                  {FILE_TYPE_LABELS[document.extension as keyof typeof FILE_TYPE_LABELS] || document.extension.toUpperCase()}
                </Badge>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">MIME Type</Label>
                <p className="font-mono text-sm">{document.mimeType}</p>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">File Size</Label>
                <p>{formatFileSize(BigInt(document.size))}</p>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Checksum (SHA-256)</Label>
                <div className="flex items-center gap-2">
                  <code className="font-mono text-sm text-muted-foreground flex-1 break-all">{document.checksum}</code>
                  <Button variant="ghost" size="icon" onClick={() => navigator.clipboard.writeText(document.checksum)} aria-label="Copy checksum">
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>

            <Separator />

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Upload Status</Label>
                <Badge variant={STATUS_VARIANTS[document.status]}>
                  {STATUS_LABELS[document.status]}
                </Badge>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Text Processing</Label>
                <div className="flex items-center gap-2">
                  <ProcessingStatusBadge status={processingStatus} className="gap-1" />
                  {statusQuery.isFetching && processingStatus === 'PROCESSING' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3157D5]" aria-label="Checking status" />
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Extraction Method</Label>
                <p className="font-mono text-sm">{statusQuery.data?.extractionMethod ?? document.extractionMethod ?? '—'}</p>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Extracted Text</Label>
                <p>
                  {(statusQuery.data?.extractedTextLength ?? document.extractedTextLength) != null
                    ? `${(statusQuery.data?.extractedTextLength ?? document.extractedTextLength)!.toLocaleString()} chars`
                    : '—'}
                  {(statusQuery.data?.extractedWordCount ?? document.extractedWordCount) != null && (
                    ` · ${(statusQuery.data?.extractedWordCount ?? document.extractedWordCount)!.toLocaleString()} words`
                  )}
                </p>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Chunking</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <ChunkingStatusBadge status={document.chunkingStatus} />
                  {document.chunkCount != null && (
                    <span className="text-sm text-muted-foreground">
                      {document.chunkCount.toLocaleString()} chunks
                      {document.totalChunkTokens != null && ` · ${document.totalChunkTokens.toLocaleString()} est. tokens`}
                    </span>
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Uploaded By</Label>
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 text-muted-foreground" />
                  <span>{document.uploadedBy?.name || 'Unknown'}</span>
                  {document.uploadedById === currentUserId && (
                    <Badge variant="secondary" className="gap-1">
                      <Shield className="h-3 w-3" />
                      You
                    </Badge>
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Upload Date</Label>
                <p>{format(new Date(document.createdAt), 'PPpp')}</p>
              </div>
              <div className="space-y-1">
                <Label className="text-muted-foreground text-sm">Last Updated</Label>
                <p>{format(new Date(document.updatedAt), 'PPpp')}</p>
              </div>
            </div>

            {document.errorMessage && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-destructive text-sm">
                <strong>Upload error:</strong> {document.errorMessage}
              </div>
            )}

            {(processingStatus === 'FAILED' || processingStatus === 'REQUIRES_OCR') && statusQuery.data?.extractionError && (
              <div className="flex gap-2 p-3 bg-warning-light border border-warning/20 rounded-lg text-warning text-sm">
                <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                <div>
                  <strong>{processingStatus === 'REQUIRES_OCR' ? 'OCR required:' : 'Processing failed:'}</strong>{' '}
                  {statusQuery.data.extractionError}
                  {processingStatus === 'REQUIRES_OCR' && (
                    <span className="block mt-1 text-xs">Upload a text-based version, or retry after enabling OCR in a later phase.</span>
                  )}
                </div>
              </div>
            )}

            {processingStatus === 'PROCESSING' && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-[#3157D5]/10 text-[#3157D5] text-sm">
                <Loader2 className="h-4 w-4 animate-spin" />
                Extracting text in the background. This dialog updates automatically.
              </div>
            )}

            {(processingStatus === 'COMPLETED' || (statusQuery.data?.extractedTextLength ?? 0) > 0) && (
              <div className="space-y-2">
                <Separator />
                <ExtractedContentPreview documentId={document.id} enabled />
              </div>
            )}

            {processingStatus === 'COMPLETED' && (
              <div className="space-y-2">
                <Separator />
                <ChunkingPanel documentId={document.id} />
              </div>
            )}

            <Separator />

            <div className="flex flex-wrap gap-2">
              <Button onClick={handlePreview} className="gap-2">
                <Eye className="h-4 w-4" />
                Preview
              </Button>
              <Button variant="outline" onClick={handleDownload} className="gap-2">
                <Download className="h-4 w-4" />
                Download
              </Button>
              {document.status === 'UPLOADED' && processingStatus === 'NOT_STARTED' && (
                <Button
                  onClick={handleProcess}
                  disabled={processMutation.isPending || retryMutation.isPending}
                  className="gap-2 bg-[#3157D5] text-white hover:bg-[#2848B4]"
                >
                  {processMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                  Process text
                </Button>
              )}
              {document.status === 'UPLOADED' && canRetryProcessing(processingStatus) && (
                <Button
                  variant="outline"
                  onClick={handleRetry}
                  disabled={processMutation.isPending || retryMutation.isPending}
                  className="gap-2 border-[#3157D5] text-[#3157D5]"
                >
                  {retryMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  Retry processing
                </Button>
              )}
              {canEdit && (
                <Button variant="outline" onClick={() => { setEditName(document.name); setIsEditing(true); }} className="gap-2">
                  <Edit2 className="h-4 w-4" />
                  Rename
                </Button>
              )}
              {canDelete && (
                <Button variant="destructive" onClick={handleDelete} disabled={deleteMutation.isPending} className="gap-2 ml-auto">
                  <Trash2 className="h-4 w-4" />
                  {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </DialogContent>
    </Dialog>
  );
}