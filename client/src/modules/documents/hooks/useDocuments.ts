import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { documentApi } from '../api/documentApi';
import type { ChunkListParams, ExtractedContentParams, ListDocumentsParams } from '../types/document';

export function useDocuments(params: ListDocumentsParams = {}) {
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  return useQuery({
    queryKey: ['documents', workspaceId, params],
    queryFn: () => documentApi.list(workspaceId!, params),
    enabled: !!workspaceId,
    staleTime: 30000,
    refetchInterval: (query) =>
      query.state.data?.documents.some((item) => item.processingStatus === 'PROCESSING') ? 3000 : false,
  });
}

export function useDocument(documentId: string) {
  return useQuery({
    queryKey: ['document', documentId],
    queryFn: () => documentApi.get(documentId),
    enabled: !!documentId,
    staleTime: 60000,
  });
}

export function useDocumentStats() {
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  return useQuery({
    queryKey: ['documentStats', workspaceId],
    queryFn: () => documentApi.getStats(workspaceId!),
    enabled: !!workspaceId,
    staleTime: 60000,
  });
}

export function useUploadDocuments() {
  const queryClient = useQueryClient();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  return useMutation({
    mutationFn: (files: File[]) => documentApi.upload(workspaceId!, files),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents', workspaceId] });
      queryClient.invalidateQueries({ queryKey: ['documentStats', workspaceId] });
    },
  });
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  return useMutation({
    mutationFn: (documentId: string) => documentApi.delete(documentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents', workspaceId] });
      queryClient.invalidateQueries({ queryKey: ['documentStats', workspaceId] });
    },
  });
}

export function useUpdateDocument() {
  const queryClient = useQueryClient();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  return useMutation({
    mutationFn: ({ documentId, name }: { documentId: string; name: string }) => documentApi.update(documentId, name),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['documents', workspaceId] });
      queryClient.invalidateQueries({ queryKey: ['document', variables.documentId] });
    },
  });
}

export function useDocumentDownload(documentId: string) {
  return useQuery({
    queryKey: ['documentDownload', documentId],
    queryFn: () => documentApi.download(documentId),
    enabled: !!documentId,
    staleTime: 300000,
  });
}

export function useDocumentPreview(documentId: string) {
  return useQuery({
    queryKey: ['documentPreview', documentId],
    queryFn: () => documentApi.preview(documentId),
    enabled: !!documentId,
    staleTime: 300000,
  });
}

/** Polls only while a job is actively processing; static statuses are cached. */
export function useProcessingStatus(documentId: string) {
  return useQuery({
    queryKey: ['documentProcessingStatus', documentId],
    queryFn: () => documentApi.getProcessingStatus(documentId),
    enabled: !!documentId,
    staleTime: 1000,
    refetchInterval: (query) => (query.state.data?.processingStatus === 'PROCESSING' ? 2000 : false),
  });
}

export function useExtractedContent(
  documentId: string,
  params: ExtractedContentParams = {},
  enabled = true
) {
  return useQuery({
    queryKey: ['documentExtractedContent', documentId, params],
    queryFn: () => documentApi.getExtractedContent(documentId, params),
    enabled: !!documentId && enabled,
    staleTime: 60000,
  });
}

export function useProcessDocument() {
  const queryClient = useQueryClient();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  return useMutation({
    mutationFn: (documentId: string) => documentApi.process(documentId),
    onSuccess: (_, documentId) => {
      queryClient.invalidateQueries({ queryKey: ['documentProcessingStatus', documentId] });
      queryClient.invalidateQueries({ queryKey: ['document', documentId] });
      queryClient.invalidateQueries({ queryKey: ['documents', workspaceId] });
    },
  });
}

export function useRetryProcessing() {
  const queryClient = useQueryClient();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  return useMutation({
    mutationFn: (documentId: string) => documentApi.retryProcessing(documentId),
    onSuccess: (_, documentId) => {
      queryClient.invalidateQueries({ queryKey: ['documentProcessingStatus', documentId] });
      queryClient.invalidateQueries({ queryKey: ['document', documentId] });
      queryClient.invalidateQueries({ queryKey: ['documents', workspaceId] });
    },
  });
}

/** Phase 5: polls only while chunk generation is active. */
export function useChunkingStatus(documentId: string) {
  return useQuery({
    queryKey: ['documentChunkingStatus', documentId],
    queryFn: () => documentApi.getChunkingStatus(documentId),
    enabled: !!documentId,
    staleTime: 1000,
    refetchInterval: (query) => (query.state.data?.chunkingStatus === 'PROCESSING' ? 2000 : false),
  });
}

export function useDocumentChunks(documentId: string, params: ChunkListParams = {}, enabled = true) {
  return useQuery({
    queryKey: ['documentChunks', documentId, params],
    queryFn: () => documentApi.getChunks(documentId, params),
    enabled: !!documentId && enabled,
    staleTime: 60000,
  });
}

const invalidateChunking = (queryClient: ReturnType<typeof useQueryClient>, documentId: string, workspaceId?: string) => {
  queryClient.invalidateQueries({ queryKey: ['documentChunkingStatus', documentId] });
  queryClient.invalidateQueries({ queryKey: ['documentChunks', documentId] });
  queryClient.invalidateQueries({ queryKey: ['document', documentId] });
  queryClient.invalidateQueries({ queryKey: ['documents', workspaceId] });
};

export function useChunkDocument() {
  const queryClient = useQueryClient();
  const { activeWorkspace } = useWorkspace();

  return useMutation({
    mutationFn: (documentId: string) => documentApi.chunk(documentId),
    onSuccess: (_, documentId) => invalidateChunking(queryClient, documentId, activeWorkspace?.id),
  });
}

export function useRetryChunking() {
  const queryClient = useQueryClient();
  const { activeWorkspace } = useWorkspace();

  return useMutation({
    mutationFn: (documentId: string) => documentApi.retryChunking(documentId),
    onSuccess: (_, documentId) => invalidateChunking(queryClient, documentId, activeWorkspace?.id),
  });
}