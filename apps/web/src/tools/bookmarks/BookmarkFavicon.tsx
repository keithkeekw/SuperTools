import { useEffect, useState } from 'react';
import type { Bookmark } from '@supertools/shared';
import { FileTextIcon, GlobeIcon, WrenchIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  BOOKMARK_TYPE_CONFLUENCE_ID,
  BOOKMARK_TYPE_TOOL_ID,
  bookmarkFaviconUrl,
} from './bookmark-utils';

export function BookmarkFavicon({
  bookmark,
  className,
}: {
  bookmark: Bookmark;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [bookmark.url]);

  const faviconUrl = bookmarkFaviconUrl(bookmark);
  if (faviconUrl && !failed) {
    return (
      <img
        src={faviconUrl}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={cn('size-4 shrink-0 rounded-sm object-contain', className)}
      />
    );
  }

  if (bookmark.typeId === BOOKMARK_TYPE_TOOL_ID) {
    return (
      <WrenchIcon
        aria-hidden="true"
        className={cn('size-4 text-muted-foreground', className)}
      />
    );
  }

  if (bookmark.typeId === BOOKMARK_TYPE_CONFLUENCE_ID) {
    return (
      <FileTextIcon
        aria-hidden="true"
        className={cn('size-4 text-muted-foreground', className)}
      />
    );
  }
  return (
    <GlobeIcon
      aria-hidden="true"
      className={cn('size-4 text-muted-foreground', className)}
    />
  );
}
