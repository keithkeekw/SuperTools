const CHUNK_SIZE = 1000;
const CHUNK_OVERLAP = 150;
const MAX_CHUNKS = 200;

export function chunkText(raw: string): string[] {
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length === 0) {
    return [];
  }
  if (text.length <= CHUNK_SIZE) {
    return [text];
  }

  const chunks: string[] = [];
  let start = 0;
  while (start < text.length && chunks.length < MAX_CHUNKS) {
    let end = Math.min(start + CHUNK_SIZE, text.length);
    if (end < text.length) {
      const minimumBreak = start + Math.floor(CHUNK_SIZE * 0.7);
      const newlineBreak = text.lastIndexOf('\n', end);
      const spaceBreak = text.lastIndexOf(' ', end);
      if (newlineBreak >= minimumBreak) {
        end = newlineBreak;
      } else if (spaceBreak >= minimumBreak) {
        end = spaceBreak;
      }
    }
    const piece = text.slice(start, end).trim();
    if (piece.length > 0) {
      chunks.push(piece);
    }
    if (end >= text.length) {
      break;
    }
    const nextStart = Math.max(end - CHUNK_OVERLAP, start + 1);
    start = nextStart;
  }
  return chunks;
}
