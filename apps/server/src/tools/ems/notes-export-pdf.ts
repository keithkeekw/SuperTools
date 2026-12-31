import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import PDFDocument from 'pdfkit';
import type {
  ExportDocument,
  ExportMetaField,
} from './notes-export-model.ts';
import type {
  ExportInlineRun,
  ExportMarkdownBlock,
} from './notes-export-markdown.ts';

const require = createRequire(import.meta.url);
const FONT_DIR = join(
  dirname(require.resolve('dejavu-fonts-ttf/package.json')),
  'ttf',
);

const FONT_FILES = {
  Body: 'DejaVuSans.ttf',
  Bold: 'DejaVuSans-Bold.ttf',
  Italic: 'DejaVuSans-Oblique.ttf',
  BoldItalic: 'DejaVuSans-BoldOblique.ttf',
  Mono: 'DejaVuSansMono.ttf',
  MonoBold: 'DejaVuSansMono-Bold.ttf',
} as const;

const SLATE = '#0f172a';
const MUTED = '#475569';
const SUBTLE = '#64748b';
const COBALT = '#1d4ed8';
const BORDER = '#cbd5e1';
const CODE_BACKGROUND = '#f1f5f9';
const HEADER_BACKGROUND = '#eef2f7';

interface InlineDrawOptions {
  x: number;
  width: number;
  size: number;
  color: string;
  bold?: boolean;
  italics?: boolean;
  lineGap?: number;
  suppressPageBreak?: boolean;
}

interface StyledToken {
  kind: 'text' | 'space' | 'break';
  text: string;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
  link?: string;
}

interface TableCellModel {
  runs: ExportInlineRun[];
  bold?: boolean;
  muted?: boolean;
  fill?: string;
}

interface BlockDrawOptions {
  quote?: boolean;
}

function plainText(runs: readonly ExportInlineRun[]): string {
  return runs.map((run) => run.text).join('');
}

function isSafeLink(link: string | undefined): link is string {
  return typeof link === 'string' && /^(https?:|mailto:)/i.test(link);
}

function fontFor(run: ExportInlineRun, bold: boolean, italics: boolean): string {
  if (run.code) {
    return bold ? 'MonoBold' : 'Mono';
  }
  if (bold && italics) {
    return 'BoldItalic';
  }
  if (bold) {
    return 'Bold';
  }
  if (italics) {
    return 'Italic';
  }
  return 'Body';
}

function tokenizeInlineRuns(
  runs: readonly ExportInlineRun[],
  baseBold: boolean,
  baseItalic: boolean,
): StyledToken[] {
  const tokens: StyledToken[] = [];
  for (const run of runs) {
    const bold = baseBold || run.bold === true;
    const italic = baseItalic || run.italic === true;
    const link =
      isSafeLink(run.link) && run.code !== true ? run.link : undefined;
    const lines = run.text.split('\n');
    lines.forEach((line, lineIndex) => {
      if (lineIndex > 0) {
        tokens.push({
          kind: 'break',
          text: '',
          bold,
          italic,
          strike: false,
          code: false,
        });
      }
      for (const part of line.split(/(\s+)/)) {
        if (part.length === 0) {
          continue;
        }
        const isSpace = /^\s+$/.test(part);
        tokens.push({
          kind: isSpace ? 'space' : 'text',
          text: part,
          bold,
          italic,
          strike: run.strike === true,
          code: run.code === true,
          link,
        });
      }
    });
  }
  return tokens;
}

export async function buildNotesPdf(
  document: ExportDocument,
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 56, bottom: 64, left: 50, right: 50 },
    bufferPages: true,
    info: {
      Title: document.title,
      Author: 'SuperTools',
      Subject: document.description,
    },
  });

  for (const [name, file] of Object.entries(FONT_FILES)) {
    doc.registerFont(name, join(FONT_DIR, file));
  }

  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const margin = doc.page.margins.left;
  const contentWidth = doc.page.width - margin - doc.page.margins.right;
  const pageBottom = () => doc.page.height - doc.page.margins.bottom;

  const ensureSpace = (height: number) => {
    if (doc.y + height > pageBottom()) {
      doc.addPage();
      doc.x = margin;
    }
  };

  const addSpace = (amount: number) => {
    doc.y += amount;
  };

  const drawInline = (
    runs: readonly ExportInlineRun[],
    options: InlineDrawOptions,
  ) => {
    const tokens = tokenizeInlineRuns(
      runs,
      options.bold === true,
      options.italics === true,
    );
    if (tokens.length === 0) {
      return;
    }
    const startX = options.x;
    const maxWidth = Math.max(10, options.width);
    const lineGap = options.lineGap ?? 2;
    const lineHeight = Math.round(options.size * 1.35 + lineGap);
    let curX = startX;
    let curY = doc.y;
    let lineHasContent = false;

    const tokenFont = (token: StyledToken): string =>
      fontFor(token, token.bold, token.italic);
    const tokenSize = (token: StyledToken): number =>
      token.code ? options.size - 0.5 : options.size;
    const measureText = (token: StyledToken, text: string): number => {
      doc.font(tokenFont(token)).fontSize(tokenSize(token));
      return doc.widthOfString(text);
    };
    const breakPageIfNeeded = () => {
      if (options.suppressPageBreak) {
        return;
      }
      if (curY + lineHeight > pageBottom()) {
        doc.addPage();
        curY = doc.page.margins.top;
      }
    };
    const startNewLine = () => {
      curX = startX;
      curY += lineHeight;
      lineHasContent = false;
      breakPageIfNeeded();
    };
    const drawToken = (token: StyledToken, text: string, x: number) => {
      const isLink = token.link !== undefined;
      doc
        .font(tokenFont(token))
        .fontSize(tokenSize(token))
        .fillColor(token.code || isLink ? COBALT : options.color);
      const textOptions: PDFKit.Mixins.TextOptions = { lineBreak: false };
      if (isLink) {
        textOptions.link = token.link;
        textOptions.underline = true;
      }
      if (token.strike) {
        textOptions.strike = true;
      }
      doc.text(text, x, curY, textOptions);
    };

    if (curY + lineHeight > pageBottom() && !options.suppressPageBreak) {
      doc.addPage();
      curY = doc.page.margins.top;
    }

    for (const token of tokens) {
      if (token.kind === 'break') {
        startNewLine();
        continue;
      }
      if (token.kind === 'space') {
        if (!lineHasContent) {
          continue;
        }
        const width = measureText(token, token.text);
        if (curX + width > startX + maxWidth + 0.01) {
          startNewLine();
          continue;
        }
        curX += width;
        continue;
      }
      const width = measureText(token, token.text);
      if (curX + width <= startX + maxWidth + 0.01) {
        drawToken(token, token.text, curX);
        curX += width;
        lineHasContent = true;
        continue;
      }
      if (lineHasContent) {
        startNewLine();
        if (curX + width <= startX + maxWidth + 0.01) {
          drawToken(token, token.text, curX);
          curX += width;
          lineHasContent = true;
          continue;
        }
      }
      // Very long word: split by characters across lines.
      let chunk = '';
      for (const char of Array.from(token.text)) {
        const candidate = chunk + char;
        const candidateWidth = measureText(token, candidate);
        if (candidateWidth > maxWidth && chunk.length > 0) {
          const chunkWidth = measureText(token, chunk);
          drawToken(token, chunk, curX);
          curX += chunkWidth;
          startNewLine();
          chunk = char;
        } else {
          chunk = candidate;
        }
      }
      if (chunk.length > 0) {
        const chunkWidth = measureText(token, chunk);
        drawToken(token, chunk, curX);
        curX += chunkWidth;
        lineHasContent = true;
      }
    }

    doc.x = margin;
    doc.y = curY + lineHeight;
  };

  const drawGridTable = (rows: readonly TableCellModel[][]) => {
    if (rows.length === 0) {
      return;
    }
    const columnCount = Math.max(1, ...rows.map((row) => row.length));
    const weights = Array.from({ length: columnCount }, (_, column) => {
      let maxLength = 4;
      for (const row of rows) {
        const text = plainText(row[column]?.runs ?? []).trim();
        if (text.length > maxLength) {
          maxLength = Math.min(text.length, 70);
        }
      }
      return maxLength;
    });
    const weightTotal = weights.reduce((sum, value) => sum + value, 0);
    const widths = weights.map((weight) =>
      Math.max(48, (contentWidth * weight) / weightTotal),
    );
    const widthTotal = widths.reduce((sum, value) => sum + value, 0);
    const scale = contentWidth / widthTotal;
    const columnWidths = widths.map((value) => value * scale);

    for (const row of rows) {
      const cells = Array.from(
        { length: columnCount },
        (_, column): TableCellModel => row[column] ?? { runs: [] },
      );
      const textHeight = (cell: TableCellModel, width: number): number => {
        const text = plainText(cell.runs).trim();
        if (text.length === 0) {
          return 0;
        }
        doc.font(cell.bold ? 'Bold' : 'Body').fontSize(9);
        return doc.heightOfString(text, {
          width: Math.max(10, width - 8),
          lineGap: 1.5,
        });
      };
      const heights = cells.map((cell, column) =>
        textHeight(cell, columnWidths[column] ?? 48),
      );
      const rowHeight = Math.max(
        20,
        ...heights.map((height) => height * 1.2 + 8),
      );
      ensureSpace(rowHeight);
      const rowY = doc.y;

      cells.forEach((cell, column) => {
        if (!cell.fill) {
          return;
        }
        const cellX =
          margin +
          columnWidths.slice(0, column).reduce((sum, value) => sum + value, 0);
        doc
          .save()
          .rect(cellX, rowY, columnWidths[column] ?? 0, rowHeight)
          .fill(cell.fill)
          .restore();
      });

      doc
        .save()
        .lineWidth(0.5)
        .strokeColor(BORDER)
        .rect(margin, rowY, contentWidth, rowHeight)
        .stroke();
      let lineX = margin;
      for (let column = 0; column < columnCount - 1; column += 1) {
        lineX += columnWidths[column] ?? 0;
        doc
          .moveTo(lineX, rowY)
          .lineTo(lineX, rowY + rowHeight)
          .strokeColor(BORDER)
          .stroke();
      }
      doc.restore();

      let cellX = margin;
      cells.forEach((cell, column) => {
        const columnWidth = columnWidths[column] ?? 0;
        if (cell.runs.length > 0) {
          doc.y = rowY + 4;
          drawInline(cell.runs, {
            x: cellX + 4,
            width: Math.max(10, columnWidth - 8),
            size: 9,
            color: cell.muted ? MUTED : SLATE,
            bold: cell.bold === true,
            lineGap: 1.5,
            suppressPageBreak: true,
          });
        }
        cellX += columnWidth;
      });
      doc.y = rowY + rowHeight;
      doc.x = margin;
    }
  };

  const drawBlocks = (
    blocks: readonly ExportMarkdownBlock[],
    options: BlockDrawOptions = {},
  ) => {
    const quote = options.quote === true;

    const drawBlockList = (
      listBlocks: readonly ExportMarkdownBlock[],
      inQuote: boolean,
    ) => {
      for (const block of listBlocks) {
        if (block.type === 'heading') {
          const sizes: Record<number, number> = {
            1: 15,
            2: 14,
            3: 12.5,
            4: 11.5,
            5: 11,
            6: 10.5,
          };
          const size = sizes[block.level] ?? 12;
          ensureSpace(size + 14);
          addSpace(5);
          drawInline(block.runs, {
            x: inQuote ? margin + 14 : margin,
            width: inQuote ? contentWidth - 14 : contentWidth,
            size,
            color: SLATE,
            bold: true,
          });
          addSpace(5);
          continue;
        }
        if (block.type === 'paragraph') {
          const indent = inQuote ? 14 : 0;
          ensureSpace(13);
          const startY = doc.y;
          const beforeY = doc.y;
          drawInline(block.runs, {
            x: margin + indent,
            width: contentWidth - indent,
            size: 10.5,
            color: inQuote ? MUTED : SLATE,
            italics: inQuote,
          });
          if (inQuote) {
            doc
              .save()
              .rect(margin + 4, beforeY, 2.5, Math.max(8, doc.y - startY))
              .fill('#94a3b8')
              .restore();
          }
          addSpace(7);
          continue;
        }
        if (block.type === 'list') {
          for (const item of block.items) {
            const bulletX = margin + 2 + item.level * 16 + (inQuote ? 14 : 0);
            const textX = bulletX + 14;
            const width = Math.max(40, contentWidth - (textX - margin));
            ensureSpace(14);
            const itemY = doc.y;
            if (item.marker) {
              doc
                .font('Bold')
                .fontSize(10.5)
                .fillColor(SLATE)
                .text(item.marker, bulletX, itemY, { lineBreak: false });
              doc.y = itemY;
            }
            drawInline(item.runs, {
              x: textX,
              width,
              size: 10.5,
              color: inQuote ? MUTED : SLATE,
              italics: inQuote,
            });
            addSpace(3);
          }
          addSpace(4);
          continue;
        }
        if (block.type === 'code') {
          doc.font('Mono').fontSize(8.5);
          const width = contentWidth - 16;
          const text = block.text.length > 0 ? block.text : ' ';
          const textHeight = doc.heightOfString(text, {
            width,
            lineGap: 2,
          });
          const boxHeight = textHeight + 12;
          ensureSpace(boxHeight + 6);
          const startY = doc.y;
          doc
            .save()
            .roundedRect(margin, startY, contentWidth, boxHeight, 3)
            .fill(CODE_BACKGROUND)
            .restore();
          doc
            .font('Mono')
            .fontSize(8.5)
            .fillColor('#334155')
            .text(text, margin + 8, startY + 6, { width, lineGap: 2 });
          doc.y = Math.max(doc.y, startY + boxHeight);
          doc.x = margin;
          addSpace(10);
          continue;
        }
        if (block.type === 'quote') {
          drawBlockList(block.blocks, true);
          continue;
        }
        if (block.type === 'hr') {
          ensureSpace(10);
          addSpace(4);
          const y = doc.y;
          doc
            .save()
            .lineWidth(0.75)
            .strokeColor(BORDER)
            .moveTo(margin, y)
            .lineTo(margin + contentWidth, y)
            .stroke()
            .restore();
          doc.y = y;
          addSpace(10);
          continue;
        }
        if (block.type === 'table') {
          const rows: TableCellModel[][] = [];
          if (block.header.length > 0) {
            rows.push(
              block.header.map((cell) => ({
                runs: cell,
                bold: true,
                fill: HEADER_BACKGROUND,
              })),
            );
          }
          for (const row of block.rows) {
            rows.push(
              row.map((cell) => ({
                runs: cell,
              })),
            );
          }
          drawGridTable(rows);
          addSpace(10);
        }
      }
    };

    drawBlockList(blocks, quote);
  };

  const drawProfileTable = (fields: readonly ExportMetaField[]) => {
    drawGridTable(
      fields.map((field) => [
        {
          runs: [{ text: field.label }],
          bold: true,
          fill: HEADER_BACKGROUND,
        },
        {
          runs: [{ text: field.value }],
          muted: true,
        },
      ]),
    );
  };

  // --- Document header ------------------------------------------------------
  doc.font('Bold').fontSize(19).fillColor(SLATE);
  doc.text(document.title, margin, doc.y, { width: contentWidth });
  doc.x = margin;
  addSpace(10);

  if (
    document.profile &&
    document.profile.length > 0 &&
    document.profileHeading
  ) {
    doc.font('Bold').fontSize(13).fillColor(SLATE);
    doc.text(document.profileHeading, { width: contentWidth });
    doc.x = margin;
    addSpace(6);
    drawProfileTable(document.profile);
    addSpace(18);
  }

  if (document.notesHeading) {
    doc.font('Bold').fontSize(13).fillColor(SLATE);
    doc.text(document.notesHeading, { width: contentWidth });
    doc.x = margin;
    addSpace(8);
  }

  // --- Notes ----------------------------------------------------------------
  document.notes.forEach((note, noteIndex) => {
    ensureSpace(80);
    if (noteIndex > 0) {
      addSpace(12);
    }
    if (note.heading) {
      drawInline([{ text: note.heading }], {
        x: margin,
        width: contentWidth,
        size: 12.5,
        color: SLATE,
        bold: true,
      });
      addSpace(5);
    }

    if (note.meta.length > 0) {
      const metaRuns: ExportInlineRun[] = [];
      note.meta.forEach((field, index) => {
        if (index > 0) {
          metaRuns.push({ text: '   ·   ', italic: true });
        }
        metaRuns.push({ text: `${field.label}: `, bold: true });
        metaRuns.push({ text: field.value });
      });
      drawInline(metaRuns, {
        x: margin,
        width: contentWidth,
        size: 8.5,
        color: MUTED,
        lineGap: 1.5,
      });
      addSpace(8);
    }

    drawBlocks(note.blocks);

    if (note.todos !== undefined) {
      ensureSpace(24);
      addSpace(3);
      drawInline([{ text: 'Todos' }], {
        x: margin,
        width: contentWidth,
        size: 10.5,
        color: SLATE,
        bold: true,
      });
      addSpace(5);
      if (note.todos.length === 0) {
        drawInline([{ text: 'No todos linked to this note.' }], {
          x: margin,
          width: contentWidth,
          size: 9.5,
          color: SUBTLE,
          italics: true,
        });
        addSpace(4);
      } else {
        for (const todo of note.todos) {
          ensureSpace(28);
          drawInline(
            [
              { text: `${todo.done ? '☑' : '☐'} `, bold: true },
              { text: todo.title, bold: true },
            ],
            {
              x: margin,
              width: contentWidth,
              size: 10,
              color: SLATE,
            },
          );
          addSpace(2);
          drawInline([{ text: todo.details }], {
            x: margin + 16,
            width: Math.max(40, contentWidth - 16),
            size: 8.5,
            color: MUTED,
            lineGap: 1.5,
          });
          addSpace(6);
        }
      }
    }
  });

  // --- Footers --------------------------------------------------------------
  const range = doc.bufferedPageRange();
  for (let pageIndex = 0; pageIndex < range.count; pageIndex += 1) {
    doc.switchToPage(range.start + pageIndex);
    const previousBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const footerY = doc.page.height - 34;
    doc
      .font('Body')
      .fontSize(8)
      .fillColor(SUBTLE)
      .text(
        document.footerText,
        margin,
        footerY,
        { width: contentWidth - 70, lineBreak: false, align: 'left' },
      );
    doc.text(
      `Page ${pageIndex + 1} of ${range.count}`,
      margin,
      footerY,
      { width: contentWidth, lineBreak: false, align: 'right' },
    );
    doc.page.margins.bottom = previousBottom;
  }

  doc.end();
  return finished;
}
