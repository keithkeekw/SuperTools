import { useCallback, useEffect, useState } from 'react';
import type {
  Bookmark,
  BookmarkCategory,
  BookmarkType,
  CreateBookmarkRequest,
  UpdateBookmarkRequest,
} from '@supertools/shared';
import {
  createBookmark,
  createBookmarkCategory,
  createBookmarkType,
  deleteBookmark,
  deleteBookmarkCategory,
  deleteBookmarkType,
  getBookmarkCategories,
  getBookmarks,
  getBookmarkTypes,
  updateBookmark,
} from '@/api';
import { errorMessage, sortBookmarks } from './bookmark-utils';

export type BookmarksLoadStatus = 'loading' | 'ready' | 'error';

export function useBookmarks() {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [categories, setCategories] = useState<BookmarkCategory[]>([]);
  const [types, setTypes] = useState<BookmarkType[]>([]);
  const [status, setStatus] = useState<BookmarksLoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);

    Promise.all([getBookmarks(), getBookmarkCategories(), getBookmarkTypes()]).then(
      ([bookmarkList, categoryList, typeList]) => {
        if (cancelled) {
          return;
        }
        setBookmarks(sortBookmarks(bookmarkList));
        setCategories(categoryList);
        setTypes(typeList);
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

  const addBookmark = useCallback(async (input: CreateBookmarkRequest) => {
    const created = await createBookmark(input);
    setBookmarks((current) => sortBookmarks([...current, created]));
    return created;
  }, []);

  const editBookmark = useCallback(
    async (id: string, input: UpdateBookmarkRequest) => {
      const updated = await updateBookmark(id, input);
      setBookmarks((current) =>
        sortBookmarks(
          current.map((bookmark) =>
            bookmark.id === updated.id ? updated : bookmark,
          ),
        ),
      );
      return updated;
    },
    [],
  );

  const removeBookmark = useCallback(async (id: string) => {
    await deleteBookmark(id);
    setBookmarks((current) =>
      current.filter((bookmark) => bookmark.id !== id),
    );
  }, []);

  const addCategory = useCallback(async (name: string) => {
    const created = await createBookmarkCategory(name);
    setCategories((current) =>
      [...current, created].sort((left, right) =>
        left.name.localeCompare(right.name, undefined, {
          sensitivity: 'base',
        }),
      ),
    );
    return created;
  }, []);

  const removeCategory = useCallback(async (id: string) => {
    await deleteBookmarkCategory(id);
    setCategories((current) =>
      current.filter((category) => category.id !== id),
    );
  }, []);

  const addType = useCallback(async (name: string) => {
    const created = await createBookmarkType(name);
    setTypes((current) => [...current, created]);
    return created;
  }, []);

  const removeType = useCallback(async (id: string) => {
    await deleteBookmarkType(id);
    setTypes((current) => current.filter((type) => type.id !== id));
  }, []);

  return {
    bookmarks,
    categories,
    types,
    status,
    error,
    reload,
    addBookmark,
    editBookmark,
    removeBookmark,
    addCategory,
    removeCategory,
    addType,
    removeType,
  };
}
