import { useCallback, useEffect, useState } from 'react';
import type {
  CreateVaultFolderRequest,
  UpdateVaultFileRequest,
  UpdateVaultFolderRequest,
  UploadVaultFileRequest,
  VaultFile,
  VaultFolder,
  VaultTag,
} from '@supertools/shared';
import {
  createVaultFolder,
  deleteVaultFile,
  deleteVaultFolder,
  deleteVaultTag,
  getVaultFiles,
  getVaultFolders,
  getVaultTags,
  renameVaultTag,
  updateVaultFile,
  updateVaultFolder,
  uploadVaultFile,
} from '@/api';
import { collectDescendantFolderIds, errorMessage } from './vault-utils';

export type VaultLoadStatus = 'loading' | 'ready' | 'error';

function sortFolders(folders: VaultFolder[]): VaultFolder[] {
  return [...folders].sort((left, right) =>
    left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }),
  );
}

export function useVault() {
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [folders, setFolders] = useState<VaultFolder[]>([]);
  const [tags, setTags] = useState<VaultTag[]>([]);
  const [status, setStatus] = useState<VaultLoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    Promise.all([getVaultFiles(), getVaultFolders(), getVaultTags()]).then(
      ([fileList, folderList, tagList]) => {
        if (cancelled) {
          return;
        }
        setFiles(fileList);
        setFolders(sortFolders(folderList));
        setTags(tagList);
        setStatus('ready');
      },
      (requestError: unknown) => {
        if (cancelled) {
          return;
        }
        setStatus('error');
        setError(errorMessage(requestError));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  const refreshTags = useCallback(async () => {
    setTags(await getVaultTags());
  }, []);

  const addFile = useCallback(
    async (input: UploadVaultFileRequest) => {
      const created = await uploadVaultFile(input);
      setFiles((current) => [created, ...current]);
      await refreshTags();
      return created;
    },
    [refreshTags],
  );

  const editFile = useCallback(
    async (id: string, input: UpdateVaultFileRequest) => {
      const updated = await updateVaultFile(id, input);
      setFiles((current) =>
        current.map((file) => (file.id === updated.id ? updated : file)),
      );
      await refreshTags();
      return updated;
    },
    [refreshTags],
  );

  const removeFile = useCallback(
    async (id: string) => {
      await deleteVaultFile(id);
      setFiles((current) => current.filter((file) => file.id !== id));
      await refreshTags();
    },
    [refreshTags],
  );

  const addFolder = useCallback(async (input: CreateVaultFolderRequest) => {
    const created = await createVaultFolder(input);
    setFolders((current) => sortFolders([...current, created]));
    return created;
  }, []);

  const editFolder = useCallback(
    async (id: string, input: UpdateVaultFolderRequest) => {
      const updated = await updateVaultFolder(id, input);
      setFolders((current) =>
        sortFolders(
          current.map((folder) => (folder.id === updated.id ? updated : folder)),
        ),
      );
      setFiles((current) =>
        current.map((file) =>
          file.folderId === updated.id
            ? { ...file, folderName: updated.name }
            : file,
        ),
      );
      return updated;
    },
    [],
  );

  const removeFolder = useCallback(
    async (id: string) => {
      const removedIds = collectDescendantFolderIds(folders, id);
      await deleteVaultFolder(id);
      setFolders((current) =>
        current.filter((folder) => !removedIds.has(folder.id)),
      );
      setFiles((current) =>
        current.map((file) =>
          file.folderId && removedIds.has(file.folderId)
            ? { ...file, folderId: null, folderName: null }
            : file,
        ),
      );
    },
    [folders],
  );

  const editTag = useCallback(async (id: string, name: string) => {
    const oldTag = tags.find((tag) => tag.id === id);
    const updated = await renameVaultTag(id, name);
    setTags((current) =>
      current
        .map((tag) => (tag.id === updated.id ? updated : tag))
        .sort((left, right) =>
          left.name.localeCompare(right.name, undefined, {
            sensitivity: 'base',
          }),
        ),
    );
    if (oldTag) {
      setFiles((current) =>
        current.map((file) => ({
          ...file,
          tags: file.tags.map((tag) => (tag === oldTag.name ? updated.name : tag)),
        })),
      );
    }
    return updated;
  }, [tags]);

  const removeTag = useCallback(
    async (id: string) => {
      const removedTag = tags.find((tag) => tag.id === id);
      await deleteVaultTag(id);
      setTags((current) => current.filter((tag) => tag.id !== id));
      if (removedTag) {
        setFiles((current) =>
          current.map((file) => ({
            ...file,
            tags: file.tags.filter((tag) => tag !== removedTag.name),
          })),
        );
      }
    },
    [tags],
  );

  return {
    files,
    folders,
    tags,
    status,
    error,
    reload,
    addFile,
    editFile,
    removeFile,
    addFolder,
    editFolder,
    removeFolder,
    editTag,
    removeTag,
  };
}
