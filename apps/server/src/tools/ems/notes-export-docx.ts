import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  PageNumber,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type {
  ExportDocument,
  ExportMetaField,
} from './notes-export-model.ts';
import type {
  ExportInlineRun,
  ExportMarkdownBlock,
} from './notes-export-markdown.ts';

const TEXT_COLOR = '0F172A';
const MUTED_COLOR = '475569';
const SUBTLE_COLOR = '64748B';
const COBALT_COLOR = '1D4ED8';
const BORDER_COLOR = 'CBD5E1';
const CODE_BACKGROUND = 'F1F5F9';

interface InlineOverrides {
  bold?: boolean;
  italics?: boolean;
  color?: string;
  size?: number;
}

interface BlockOptions {
  quote?: boolean;
}

function isSafeLink(link: string | undefined): link is string {
  return typeof link === 'string' && /^(https?:|mailto:)/i.test(link);
}

function textRunOptions(
  text: string,
  run: ExportInlineRun,
  overrides: InlineOverrides,
  breakBefore: boolean,
): ConstructorParameters<typeof TextRun>[0] {
  const options: Record<string, unknown> = {
    text,
    bold: overrides.bold || run.bold || undefined,
    italics: overrides.italics || run.italic || undefined,
    strike: run.strike || undefined,
    font: run.code ? 'Courier New' : undefined,
    size: run.code ? 18 : (overrides.size ?? 20),
    color: run.code ? COBALT_COLOR : (overrides.color ?? TEXT_COLOR),
  };
  if (breakBefore) {
    options.break = 1;
  }
  return options as ConstructorParameters<typeof TextRun>[0];
}

function inlineChildren(
  runs: readonly ExportInlineRun[],
  overrides: InlineOverrides = {},
): (TextRun | ExternalHyperlink)[] {
  const children: (TextRun | ExternalHyperlink)[] = [];
  for (const run of runs) {
    const segments = run.text.split('\n');
    const optionsList = segments.map((segment, index) =>
      textRunOptions(segment, run, overrides, index > 0),
    );
    if (isSafeLink(run.link)) {
      children.push(
        new ExternalHyperlink({
          link: run.link,
          children: optionsList.map((options) => new TextRun(options)),
        }),
      );
    } else {
      children.push(...optionsList.map((options) => new TextRun(options)));
    }
  }
  return children;
}

function buildMetaTable(fields: readonly ExportMetaField[]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      insideHorizontal: {
        style: BorderStyle.SINGLE,
        size: 4,
        color: BORDER_COLOR,
      },
      insideVertical: {
        style: BorderStyle.SINGLE,
        size: 4,
        color: BORDER_COLOR,
      },
    },
    rows: fields.map(
      (field) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 30, type: WidthType.PERCENTAGE },
              shading: {
                type: ShadingType.CLEAR,
                color: 'auto',
                fill: CODE_BACKGROUND,
              },
              margins: { top: 60, bottom: 60, left: 100, right: 100 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: field.label,
                      bold: true,
                      size: 19,
                      color: TEXT_COLOR,
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 70, type: WidthType.PERCENTAGE },
              margins: { top: 60, bottom: 60, left: 100, right: 100 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: field.value,
                      size: 19,
                      color: MUTED_COLOR,
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
    ),
  });
}

function buildMarkdownTable(block: Extract<ExportMarkdownBlock, { type: 'table' }>): Table {
  const columnCount = Math.max(
    block.header.length,
    1,
    ...block.rows.map((row) => row.length),
  );
  const cellWidth = Math.floor(100 / columnCount);
  const headerCells = Array.from({ length: columnCount }, (_, index) => {
    return new TableCell({
      width: { size: cellWidth, type: WidthType.PERCENTAGE },
      shading: {
        type: ShadingType.CLEAR,
        color: 'auto',
        fill: CODE_BACKGROUND,
      },
      margins: { top: 70, bottom: 70, left: 110, right: 110 },
      children: [
        new Paragraph({
          children: inlineChildren(block.header[index] ?? [], {
            bold: true,
            size: 19,
          }),
        }),
      ],
    });
  });
  const bodyRows = block.rows.map((row) => {
    return new TableRow({
      children: Array.from({ length: columnCount }, (_, index) => {
        return new TableCell({
          width: { size: cellWidth, type: WidthType.PERCENTAGE },
          margins: { top: 70, bottom: 70, left: 110, right: 110 },
          children: [
            new Paragraph({
              children: inlineChildren(row[index] ?? [], { size: 19 }),
            }),
          ],
        });
      }),
    });
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      insideHorizontal: {
        style: BorderStyle.SINGLE,
        size: 4,
        color: BORDER_COLOR,
      },
      insideVertical: {
        style: BorderStyle.SINGLE,
        size: 4,
        color: BORDER_COLOR,
      },
    },
    rows: [
      new TableRow({ tableHeader: true, children: headerCells }),
      ...bodyRows,
    ],
  });
}

function renderBlocks(
  blocks: readonly ExportMarkdownBlock[],
  options: BlockOptions = {},
): (Paragraph | Table)[] {
  const output: (Paragraph | Table)[] = [];
  const quote = options.quote === true;

  for (const block of blocks) {
    if (block.type === 'heading') {
      const sizes: Record<number, number> = {
        1: 28,
        2: 26,
        3: 23,
        4: 21,
        5: 20,
        6: 19,
      };
      output.push(
        new Paragraph({
          spacing: { before: 200, after: 100 },
          children: inlineChildren(block.runs, {
            bold: true,
            size: sizes[block.level] ?? 22,
            color: TEXT_COLOR,
          }),
        }),
      );
      continue;
    }
    if (block.type === 'paragraph') {
      output.push(
        new Paragraph({
          spacing: { after: 120 },
          indent: quote ? { left: 360 } : undefined,
          border: quote
            ? {
                left: {
                  style: BorderStyle.SINGLE,
                  size: 18,
                  color: '94A3B8',
                  space: 8,
                },
              }
            : undefined,
          children: inlineChildren(block.runs, {
            italics: quote || undefined,
            color: quote ? MUTED_COLOR : TEXT_COLOR,
          }),
        }),
      );
      continue;
    }
    if (block.type === 'list') {
      for (const item of block.items) {
        const left = 360 * (item.level + 1) + (quote ? 180 : 0);
        const children = inlineChildren(item.runs, {
          italics: quote || undefined,
          color: quote ? MUTED_COLOR : TEXT_COLOR,
        });
        if (item.marker) {
          children.unshift(
            new TextRun({
              text: `${item.marker} `,
              bold: true,
              size: 20,
              color: TEXT_COLOR,
            }),
          );
        }
        output.push(
          new Paragraph({
            spacing: { after: 60 },
            indent: {
              left,
              hanging: item.marker ? 200 : undefined,
            },
            children,
          }),
        );
      }
      continue;
    }
    if (block.type === 'code') {
      const lines = block.text.split('\n');
      const children: TextRun[] = [];
      lines.forEach((line, index) => {
        children.push(
          new TextRun({
            text: line.length > 0 ? line : ' ',
            font: 'Courier New',
            size: 18,
            color: '334155',
            break: index > 0 ? 1 : undefined,
          }),
        );
      });
      output.push(
        new Paragraph({
          spacing: { before: 80, after: 120 },
          shading: {
            type: ShadingType.CLEAR,
            color: 'auto',
            fill: CODE_BACKGROUND,
          },
          indent: quote ? { left: 360 } : undefined,
          children,
        }),
      );
      continue;
    }
    if (block.type === 'quote') {
      output.push(...renderBlocks(block.blocks, { quote: true }));
      continue;
    }
    if (block.type === 'hr') {
      output.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          border: {
            bottom: {
              style: BorderStyle.SINGLE,
              size: 6,
              color: BORDER_COLOR,
              space: 1,
            },
          },
          children: [],
        }),
      );
      continue;
    }
    if (block.type === 'table') {
      output.push(buildMarkdownTable(block));
    }
  }
  return output;
}

function buildNoteParagraphs(
  document: ExportDocument,
): (Paragraph | Table)[] {
  const children: (Paragraph | Table)[] = [];

  children.push(
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: document.title,
          bold: true,
          size: 34,
          color: TEXT_COLOR,
        }),
      ],
    }),
  );

  if (
    document.profile &&
    document.profile.length > 0 &&
    document.profileHeading
  ) {
    children.push(
      new Paragraph({
        spacing: { before: 80, after: 100 },
        children: [
          new TextRun({
            text: document.profileHeading,
            bold: true,
            size: 26,
            color: TEXT_COLOR,
          }),
        ],
      }),
    );
    children.push(buildMetaTable(document.profile));
  }

  if (document.notesHeading) {
    children.push(
      new Paragraph({
        spacing: { before: 320, after: 120 },
        children: [
          new TextRun({
            text: document.notesHeading,
            bold: true,
            size: 26,
            color: TEXT_COLOR,
          }),
        ],
      }),
    );
  }

  for (const note of document.notes) {
    if (note.heading) {
      children.push(
        new Paragraph({
          spacing: { before: 240, after: 80 },
          children: [
            new TextRun({
              text: note.heading,
              bold: true,
              size: 25,
              color: TEXT_COLOR,
            }),
          ],
        }),
      );
    }

    if (note.meta.length > 0) {
      const metaChildren: (TextRun)[] = [];
      note.meta.forEach((field, index) => {
        if (index > 0) {
          metaChildren.push(
            new TextRun({ text: '   ·   ', size: 18, color: SUBTLE_COLOR }),
          );
        }
        metaChildren.push(
          new TextRun({
            text: `${field.label}: `,
            bold: true,
            size: 18,
            color: MUTED_COLOR,
          }),
        );
        metaChildren.push(
          new TextRun({ text: field.value, size: 18, color: MUTED_COLOR }),
        );
      });
      children.push(
        new Paragraph({
          spacing: { after: 140 },
          children: metaChildren,
        }),
      );
    }

    children.push(...renderBlocks(note.blocks));

    if (note.todos !== undefined) {
      children.push(
        new Paragraph({
          spacing: { before: 180, after: 80 },
          children: [
            new TextRun({
              text: 'Todos',
              bold: true,
              size: 22,
              color: TEXT_COLOR,
            }),
          ],
        }),
      );
      if (note.todos.length === 0) {
        children.push(
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: 'No todos linked to this note.',
                italics: true,
                size: 19,
                color: SUBTLE_COLOR,
              }),
            ],
          }),
        );
      } else {
        for (const todo of note.todos) {
          children.push(
            new Paragraph({
              spacing: { after: 20 },
              indent: { left: 360, hanging: 220 },
              children: [
                new TextRun({
                  text: `${todo.done ? '☑' : '☐'} `,
                  size: 20,
                  color: todo.done ? '15803D' : TEXT_COLOR,
                }),
                new TextRun({
                  text: todo.title,
                  bold: true,
                  size: 20,
                  color: TEXT_COLOR,
                }),
              ],
            }),
          );
          children.push(
            new Paragraph({
              spacing: { after: 100 },
              indent: { left: 360 },
              children: [
                new TextRun({
                  text: todo.details,
                  size: 18,
                  color: MUTED_COLOR,
                }),
              ],
            }),
          );
        }
      }
    }
  }
  return children;
}

export async function buildNotesDocx(
  document: ExportDocument,
): Promise<Buffer> {
  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            text: `${document.footerText}    `,
            size: 16,
            color: SUBTLE_COLOR,
          }),
          new TextRun({
            children: [
              'Page ',
              PageNumber.CURRENT,
              ' of ',
              PageNumber.TOTAL_PAGES,
            ],
            size: 16,
            color: SUBTLE_COLOR,
          }),
        ],
      }),
    ],
  });

  const doc = new Document({
    creator: 'SuperTools',
    title: document.title,
    description: document.description,
    styles: {
      default: {
        document: {
          run: {
            font: 'Calibri',
            size: 20,
            color: TEXT_COLOR,
          },
          paragraph: {
            spacing: { after: 120 },
          },
        },
        hyperlink: {
          run: {
            color: COBALT_COLOR,
            underline: {},
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 },
          },
        },
        footers: { default: footer },
        children: buildNoteParagraphs(document),
      },
    ],
  });

  return Packer.toBuffer(doc);
}
