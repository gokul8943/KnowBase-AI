import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { workspaceApi } from '../modules/workspaces/api/workspaceApi';
import { useOrganization } from './OrganizationContext';
import { useAuth } from './AuthContext';
import type { WorkspaceResponse } from '../modules/workspaces/types/workspace';
import { getAccessToken } from '../utils/auth';

interface WorkspaceContextType {
  activeWorkspace: WorkspaceResponse | null;
  workspaces: WorkspaceResponse[];
  isLoading: boolean;
  isFetching: boolean;
  setActiveWorkspace: (workspace: WorkspaceResponse) => void;
  refreshWorkspaces: () => Promise<void>;
  createWorkspace: (data: { name: string; description?: string }) => Promise<WorkspaceResponse>;
  updateWorkspace: (workspaceId: string, data: { name?: string; description?: string | null }) => Promise<WorkspaceResponse>;
  deleteWorkspace: (workspaceId: string) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

interface WorkspaceProviderProps {
  children: React.ReactNode;
}

export function WorkspaceProvider({ children }: WorkspaceProviderProps) {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const { activeOrganization } = useOrganization();
  const [activeWorkspace, setActiveWorkspaceState] = useState<WorkspaceResponse | null>(null);
  const initializedRef = React.useRef(false);

  const { data: workspaces = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['workspaces', activeOrganization?.id],
    queryFn: () => workspaceApi.list(activeOrganization!.id),
    staleTime: 5 * 60 * 1000,
    enabled: isAuthenticated && !!getAccessToken() && !!activeOrganization,
  });

  const createMutation = useMutation({
    mutationFn: (data: { name: string; description?: string }) =>
      workspaceApi.create(activeOrganization!.id, data),
    onSuccess: (newWorkspace) => {
      queryClient.setQueryData(['workspaces', activeOrganization?.id], (old: WorkspaceResponse[] = []) => [...old, newWorkspace]);
      setActiveWorkspaceState(newWorkspace);
      localStorage.setItem('activeWorkspaceId', newWorkspace.id);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: { name?: string; description?: string | null } }) =>
      workspaceApi.update(id, data),
    onSuccess: (updatedWorkspace) => {
      queryClient.setQueryData(['workspaces', activeOrganization?.id], (old: WorkspaceResponse[] = []) =>
        old.map((ws) => (ws.id === updatedWorkspace.id ? updatedWorkspace : ws))
      );
      if (activeWorkspace?.id === updatedWorkspace.id) {
        setActiveWorkspaceState(updatedWorkspace);
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (workspaceId: string) => workspaceApi.delete(workspaceId),
    onSuccess: (_, deletedId) => {
      queryClient.setQueryData(['workspaces', activeOrganization?.id], (old: WorkspaceResponse[] = []) =>
        old.filter((ws) => ws.id !== deletedId)
      );
      if (activeWorkspace?.id === deletedId) {
        const remaining = queryClient.getQueryData<WorkspaceResponse[]>(['workspaces', activeOrganization?.id]) || [];
        setActiveWorkspaceState(remaining[0] || null);
        localStorage.removeItem('activeWorkspaceId');
      }
    },
  });

  const refreshWorkspaces = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const setActiveWorkspace = useCallback((workspace: WorkspaceResponse) => {
    setActiveWorkspaceState(workspace);
    localStorage.setItem('activeWorkspaceId', workspace.id);
  }, []);

  const createWorkspace = useCallback(
    async (data: { name: string; description?: string }) => {
      return createMutation.mutateAsync(data);
    },
    [createMutation]
  );

  const updateWorkspace = useCallback(
    async (workspaceId: string, data: { name?: string; description?: string | null }) => {
      return updateMutation.mutateAsync({ id: workspaceId, data });
    },
    [updateMutation]
  );

  const deleteWorkspace = useCallback(
    async (workspaceId: string) => {
      return deleteMutation.mutateAsync(workspaceId);
    },
    [deleteMutation]
  );

  useEffect(() => {
    if (initializedRef.current) return;
    if (!activeOrganization) return;

    const storedWorkspaceId = localStorage.getItem('activeWorkspaceId');
    let initialWorkspace: WorkspaceResponse | null = null;

    if (storedWorkspaceId && workspaces.length > 0) {
      const ws = workspaces.find((w) => w.id === storedWorkspaceId);
      if (ws) {
        initialWorkspace = ws;
      } else if (workspaces[0]) {
        initialWorkspace = workspaces[0];
      }
    } else if (workspaces.length > 0 && !activeWorkspace) {
      initialWorkspace = workspaces[0];
    }

    if (initialWorkspace) {
      const timeoutId = setTimeout(() => {
        setActiveWorkspaceState(initialWorkspace);
        initializedRef.current = true;
      }, 0);

      return () => clearTimeout(timeoutId);
    }
  }, [workspaces, activeOrganization]);

  return (
    <WorkspaceContext.Provider
      value={{
        activeWorkspace,
        workspaces,
        isLoading,
        isFetching,
        setActiveWorkspace,
        refreshWorkspaces,
        createWorkspace,
        updateWorkspace,
        deleteWorkspace,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export const useWorkspace = (): WorkspaceContextType => {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return context;
};