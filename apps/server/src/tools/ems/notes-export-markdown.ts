import MarkdownIt, { type Token } from 'markdown-it';

export interface ExportInlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: string;
}

export interface ExportListItem {
  level: number;
  marker: string;
  runs: ExportInlineRun[];
}

export type ExportMarkdownBlock =
  | { type: 'heading'; level: number; runs: ExportInlineRun[] }
  | { type: 'paragraph'; runs: ExportInlineRun[] }
  | { type: 'list'; items: ExportListItem[] }
  | { type: 'code'; text: string }
  | { type: 'quote'; blocks: ExportMarkdownBlock[] }
  | { type: 'hr' }
  | {
      type: 'table';
      header: ExportInlineRun[][];
      rows: ExportInlineRun[][][];
    };

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false,
});

function sameRunStyle(
  left: ExportInlineRun,
  right: ExportInlineRun,
): boolean {
  return (
    Boolean(left.bold) === Boolean(right.bold) &&
    Boolean(left.italic) === Boolean(right.italic) &&
    Boolean(left.strike) === Boolean(right.strike) &&
    Boolean(left.code) === Boolean(right.code) &&
    left.link === right.link
  );
}

function pushRun(runs: ExportInlineRun[], run: ExportInlineRun): void {
  if (run.text.length === 0) {
    return;
  }
  const previous = runs[runs.length - 1];
  if (previous && sameRunStyle(previous, run)) {
    previous.text += run.text;
    return;
  }
  runs.push({ ...run });
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

export function parseInlineTokens(
  tokens: readonly Token[],
): ExportInlineRun[] {
  const runs: ExportInlineRun[] = [];
  const style = {
    bold: 0,
    italic: 0,
    strike: 0,
  };
  const links: string[] = [];

  const currentStyle = () => ({
    bold: style.bold > 0 ? true : undefined,
    italic: style.italic > 0 ? true : undefined,
    strike: style.strike > 0 ? true : undefined,
    link: links[links.length - 1],
  });

  for (const token of tokens) {
    switch (token.type) {
      case 'text':
        pushRun(runs, { text: token.content, ...currentStyle() });
        break;
      case 'code_inline':
        pushRun(runs, {
          text: token.content,
          code: true,
          link: links[links.length - 1],
        });
        break;
      case 'strong_open':
        style.bold += 1;
        break;
      case 'strong_close':
        style.bold = Math.max(0, style.bold - 1);
        break;
      case 'em_open':
        style.italic += 1;
        break;
      case 'em_close':
        style.italic = Math.max(0, style.italic - 1);
        break;
      case 's_open':
        style.strike += 1;
        break;
      case 's_close':
        style.strike = Math.max(0, style.strike - 1);
        break;
      case 'link_open': {
        const href = token.attrGet('href');
        links.push(href == null ? '' : String(href));
        break;
      }
      case 'link_close':
        links.pop();
        break;
      case 'softbreak':
        pushRun(runs, { text: ' ', ...currentStyle() });
        break;
      case 'hardbreak':
        pushRun(runs, { text: '\n', ...currentStyle() });
        break;
      case 'image': {
        const rawSrc = token.attrGet('src');
        const src = rawSrc == null ? '' : String(rawSrc);
        const alt = token.content.trim();
        const label = alt.length > 0 ? `[Image: ${alt}]` : '[Image]';
        pushRun(runs, {
          text: label,
          link: isHttpUrl(src) ? src : undefined,
        });
        break;
      }
      default:
        break;
    }
  }
  return runs;
}

function collectList(
  tokens: readonly Token[],
  startIndex: number,
  ordered: boolean,
  level: number,
  items: ExportListItem[],
): number {
  const closeType = ordered ? 'ordered_list_close' : 'bullet_list_close';
  const openToken = tokens[startIndex];
  const rawStart = openToken?.attrGet('start');
  const startAttr = ordered ? Number(rawStart ?? 1) : 1;
  let counter = Number.isFinite(startAttr) ? startAttr : 1;
  let index = startIndex + 1;

  while (index < tokens.length && tokens[index]!.type !== closeType) {
    const token = tokens[index]!;
    if (token.type !== 'list_item_open') {
      index += 1;
      continue;
    }
    const marker = ordered ? `${counter}.` : '•';
    if (ordered) {
      counter += 1;
    }
    index += 1;
    let firstContent = true;

    while (index < tokens.length && tokens[index]!.type !== 'list_item_close') {
      const inner = tokens[index]!;
      if (inner.type === 'paragraph_open') {
        const inline = tokens[index + 1];
        if (inline?.type === 'inline') {
          items.push({
            level,
            marker: firstContent ? marker : '',
            runs: parseInlineTokens(inline.children ?? []),
          });
          firstContent = false;
        }
        index += 2;
        if (tokens[index]?.type === 'paragraph_close') {
          index += 1;
        }
        continue;
      }
      if (inner.type === 'inline') {
        items.push({
          level,
          marker: firstContent ? marker : '',
          runs: parseInlineTokens(inner.children ?? []),
        });
        firstContent = false;
        index += 1;
        continue;
      }
      if (inner.type === 'bullet_list_open') {
        index = collectList(tokens, index, false, level + 1, items);
        continue;
      }
      if (inner.type === 'ordered_list_open') {
        index = collectList(tokens, index, true, level + 1, items);
        continue;
      }
      if (inner.type === 'fence' || inner.type === 'code_block') {
        items.push({
          level: level + 1,
          marker: '',
          runs: [{ text: inner.content.replace(/\n$/, ''), code: true }],
        });
        firstContent = false;
        index += 1;
        continue;
      }
      if (inner.type === 'blockquote_open') {
        const result = parseBlockTokens(
          tokens,
          index + 1,
          'blockquote_close',
        );
        const runs = blocksToPlainRuns(result.blocks);
        if (runs.length > 0) {
          items.push({
            level: level + 1,
            marker: '',
            runs,
          });
          firstContent = false;
        }
        index = result.next;
        continue;
      }
      index += 1;
    }
    // Skip list_item_close.
    index += 1;
  }
  // Skip list close.
  return index + 1;
}

function blocksToPlainRuns(
  blocks: readonly ExportMarkdownBlock[],
): ExportInlineRun[] {
  const runs: ExportInlineRun[] = [];
  for (const block of blocks) {
    if (block.type === 'heading' || block.type === 'paragraph') {
      if (runs.length > 0) {
        runs.push({ text: '\n' });
      }
      runs.push(...block.runs);
    } else if (block.type === 'code') {
      runs.push({ text: block.text, code: true });
    } else if (block.type === 'list') {
      for (const item of block.items) {
        if (runs.length > 0) {
          runs.push({ text: '\n' });
        }
        if (item.marker) {
          runs.push({ text: `${item.marker} ` });
        }
        runs.push(...item.runs);
      }
    } else if (block.type === 'quote') {
      const inner = blocksToPlainRuns(block.blocks);
      if (inner.length > 0) {
        if (runs.length > 0) {
          runs.push({ text: '\n' });
        }
        runs.push(...inner);
      }
    }
  }
  return runs;
}

function parseTable(
  tokens: readonly Token[],
  startIndex: number,
): { block: ExportMarkdownBlock; next: number } {
  let index = startIndex + 1;
  let inHead = false;
  let currentRow: ExportInlineRun[][] | null = null;
  let currentIsHeader = false;
  const headerRows: ExportInlineRun[][][] = [];
  const bodyRows: ExportInlineRun[][][] = [];

  while (index < tokens.length && tokens[index]!.type !== 'table_close') {
    const token = tokens[index]!;
    if (token.type === 'thead_open') {
      inHead = true;
    } else if (token.type === 'thead_close') {
      inHead = false;
    } else if (token.type === 'tr_open') {
      currentRow = [];
      currentIsHeader = inHead;
    } else if (token.type === 'tr_close') {
      if (currentRow) {
        if (currentIsHeader) {
          headerRows.push(currentRow);
        } else {
          bodyRows.push(currentRow);
        }
      }
      currentRow = null;
    } else if (
      (token.type === 'th_open' || token.type === 'td_open') &&
      currentRow
    ) {
      const inline = tokens[index + 1];
      currentRow.push(
        inline?.type === 'inline'
          ? parseInlineTokens(inline.children ?? [])
          : [],
      );
      const closeType = token.type === 'th_open' ? 'th_close' : 'td_close';
      while (index < tokens.length && tokens[index]!.type !== closeType) {
        index += 1;
      }
    }
    index += 1;
  }

  return {
    block: {
      type: 'table',
      header: headerRows[0] ?? [],
      rows: [...headerRows.slice(1), ...bodyRows],
    },
    next: index + 1,
  };
}

function parseBlockTokens(
  tokens: readonly Token[],
  startIndex: number,
  stopType?: string,
): { blocks: ExportMarkdownBlock[]; next: number } {
  const blocks: ExportMarkdownBlock[] = [];
  let index = startIndex;

  const skipTo = (closeType: string): number => {
    while (index < tokens.length && tokens[index]!.type !== closeType) {
      index += 1;
    }
    return Math.min(index + 1, tokens.length);
  };

  while (index < tokens.length) {
    const token = tokens[index]!;
    if (stopType && token.type === stopType) {
      return { blocks, next: index + 1 };
    }
    if (token.type === 'heading_open') {
      const inline = tokens[index + 1];
      const level = Number(token.tag.slice(1)) || 1;
      blocks.push({
        type: 'heading',
        level: Math.min(6, Math.max(1, level)),
        runs:
          inline?.type === 'inline'
            ? parseInlineTokens(inline.children ?? [])
            : [],
      });
      index = skipTo('heading_close');
      continue;
    }
    if (token.type === 'paragraph_open') {
      const inline = tokens[index + 1];
      if (inline?.type === 'inline') {
        blocks.push({
          type: 'paragraph',
          runs: parseInlineTokens(inline.children ?? []),
        });
      }
      index = skipTo('paragraph_close');
      continue;
    }
    if (token.type === 'bullet_list_open') {
      const items: ExportListItem[] = [];
      index = collectList(tokens, index, false, 0, items);
      if (items.length > 0) {
        blocks.push({ type: 'list', items });
      }
      continue;
    }
    if (token.type === 'ordered_list_open') {
      const items: ExportListItem[] = [];
      index = collectList(tokens, index, true, 0, items);
      if (items.length > 0) {
        blocks.push({ type: 'list', items });
      }
      continue;
    }
    if (token.type === 'fence' || token.type === 'code_block') {
      blocks.push({
        type: 'code',
        text: token.content.replace(/\n$/, ''),
      });
      index += 1;
      continue;
    }
    if (token.type === 'blockquote_open') {
      const result = parseBlockTokens(tokens, index + 1, 'blockquote_close');
      if (result.blocks.length > 0) {
        blocks.push({ type: 'quote', blocks: result.blocks });
      }
      index = result.next;
      continue;
    }
    if (token.type === 'hr') {
      blocks.push({ type: 'hr' });
      index += 1;
      continue;
    }
    if (token.type === 'table_open') {
      const result = parseTable(tokens, index);
      blocks.push(result.block);
      index = result.next;
      continue;
    }
    index += 1;
  }
  return { blocks, next: index };
}

export function parseMarkdownBlocks(markdownText: string): ExportMarkdownBlock[] {
  const source = markdownText.trim();
  if (source.length === 0) {
    return [];
  }
  const tokens = markdown.parse(source, {});
  return parseBlockTokens(tokens, 0).blocks;
}
