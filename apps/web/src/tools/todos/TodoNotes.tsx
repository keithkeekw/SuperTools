const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;

function trimTrailingPunctuation(url: string): string {
  return url.replace(/[.,;:!?)]+$/g, '');
}

export function extractLinks(text: string): string[] {
  const links: string[] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = trimTrailingPunctuation(match[0]);
    if (url.length > 0 && !links.includes(url)) {
      links.push(url);
    }
  }
  return links;
}

export function NotesWithLinks({ text }: { text: string }) {
  const segments: Array<{ text: string; url?: string }> = [];
  let lastIndex = 0;

  for (const match of text.matchAll(URL_PATTERN)) {
    const raw = match[0];
    const url = trimTrailingPunctuation(raw);
    const index = match.index ?? 0;
    if (index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, index) });
    }
    segments.push({ text: url, url });
    const trailing = raw.slice(url.length);
    if (trailing.length > 0) {
      segments.push({ text: trailing });
    }
    lastIndex = index + raw.length;
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex) });
  }

  return (
    <>
      {segments.map((segment, index) =>
        segment.url ? (
          <a
            key={index}
            href={segment.url}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open ${segment.url} in a new tab`}
            onClick={(event) => event.stopPropagation()}
            className="text-primary underline underline-offset-2 hover:text-primary/80"
          >
            {segment.text}
          </a>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}
