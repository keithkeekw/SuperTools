import type { Project, ProjectDetail } from '@supertools/shared';
import { strToU8, zipSync } from 'fflate';
import {
  formatProjectDate,
  projectStatusLabel,
  projectTaskStatusLabel,
} from './project-utils';

export type ProjectExportFormat = 'csv' | 'xlsx';

interface SheetDefinition {
  name: string;
  rows: string[][];
  widths: number[];
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function exportFileStamp(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function columnName(index: number): string {
  let value = index + 1;
  let name = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

const XLSX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDBEAFE"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function buildWorksheetXml(
  rows: string[][],
  widths: readonly number[],
  selected: boolean,
): string {
  const columnCount = Math.max(widths.length, ...rows.map((row) => row.length));
  const lastColumn = columnName(columnCount - 1);
  const lastRow = rows.length;
  const colsXml = widths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
    )
    .join('');
  const sheetRowsXml = rows
    .map((row, rowIndex) => {
      const rowNumber = rowIndex + 1;
      const cells = row
        .map((value, colIndex) => {
          const ref = `${columnName(colIndex)}${rowNumber}`;
          const style = rowIndex === 0 ? ' s="1"' : '';
          if (value.length === 0) {
            return `<c r="${ref}"${style}/>`;
          }
          return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNumber}">${cells}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${lastColumn}${lastRow}"/>
<sheetViews><sheetView${selected ? ' tabSelected="1"' : ''} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${colsXml}</cols>
<sheetData>${sheetRowsXml}</sheetData>
<autoFilter ref="A1:${lastColumn}${lastRow}"/>
</worksheet>`;
}

function buildWorkbookXml(sheets: readonly SheetDefinition[]): Uint8Array {
  const sheetXmls = sheets.map((sheet, index) => ({
    name: sheet.name,
    xml: buildWorksheetXml(sheet.rows, sheet.widths, index === 0),
  }));
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${sheetXmls
    .map(
      (sheet, index) =>
        `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
    )
    .join('')}</sheets>
</workbook>`;

  const rels = sheetXmls
    .map(
      (_, index) =>
        `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
    )
    .join('');
  const stylesId = sheetXmls.length + 1;
  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${rels}
<Relationship Id="rId${stylesId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const overrides = sheetXmls
    .map(
      (_, index) =>
        `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${overrides}
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const entries: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(rootRelsXml),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRelsXml),
    'xl/styles.xml': strToU8(XLSX_STYLES),
  };
  sheetXmls.forEach((sheet, index) => {
    entries[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(sheet.xml);
  });
  return zipSync(entries, { level: 6 });
}

function buildProjectsRows(projects: readonly Project[]): string[][] {
  const rows: string[][] = [
    [
      'Title',
      'Start Date',
      'Due Date',
      'Status',
      'Archived',
      'Archived At',
      'Progress %',
      'Task Count',
      'Stakeholders',
      'Description',
      'Objectives',
      'Attachments',
    ],
  ];
  for (const project of projects) {
    rows.push([
      project.title,
      formatProjectDate(project.startDate),
      formatProjectDate(project.dueDate),
      projectStatusLabel(project.status),
      project.archived ? 'Yes' : 'No',
      project.archivedAt ? formatProjectDate(project.archivedAt.slice(0, 10)) : '',
      String(project.progress),
      String(project.taskCount),
      project.stakeholders.join(', '),
      project.description ?? '',
      project.objectives ?? '',
      project.attachments.map((attachment) => attachment.name).join(', '),
    ]);
  }
  return rows;
}

export function projectsToCsv(projects: readonly Project[]): string {
  const rows = buildProjectsRows(projects);
  return `${rows.map((row) => row.map(escapeCsvField).join(',')).join('\r\n')}\r\n`;
}

export function downloadProjectsTableExport(
  projects: readonly Project[],
  format: ProjectExportFormat,
): void {
  const stamp = exportFileStamp();
  if (format === 'csv') {
    const blob = new Blob([`\uFEFF${projectsToCsv(projects)}`], {
      type: 'text/csv;charset=utf-8',
    });
    triggerDownload(blob, `projects-${stamp}.csv`);
    return;
  }
  const bytes = buildWorkbookXml([
    {
      name: 'Projects',
      rows: buildProjectsRows(projects),
      widths: [28, 14, 14, 14, 12, 14, 14, 12, 32, 50, 40, 36],
    },
  ]);
  triggerDownload(
    new Blob([bytes as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `projects-${stamp}.xlsx`,
  );
}

function buildProjectDetailSheets(
  project: ProjectDetail,
): SheetDefinition[] {
  const taskById = new Map(project.tasks.map((task) => [task.id, task]));
  const projectRows: string[][] = [
    ['Field', 'Value'],
    ['Title', project.title],
    ['Description', project.description ?? ''],
    ['Project Objectives', project.objectives ?? ''],
    ['Start Date', formatProjectDate(project.startDate)],
    ['Due Date', formatProjectDate(project.dueDate)],
    ['Status', projectStatusLabel(project.status)],
    ['Archived', project.archived ? 'Yes' : 'No'],
    ['Archived At', project.archivedAt ? formatProjectDate(project.archivedAt.slice(0, 10)) : ''],
    ['Progress %', String(project.progress)],
    ['Task Count', String(project.taskCount)],
    ['Stakeholders', project.stakeholders.join(', ')],
    [
      'Milestones',
      project.milestones
        .map(
          (milestone) =>
            `${milestone.title} (${formatProjectDate(milestone.date)})`,
        )
        .join(', '),
    ],
    [
      'Attachments',
      project.attachments.map((attachment) => attachment.name).join(', '),
    ],
  ];
  const taskRows: string[][] = [
    [
      'Task Title',
      'Category',
      'Status',
      'Milestone',
      'Start Date',
      'Due Date',
      'Progress %',
      'Notes',
      'Dependencies',
      'Attachments',
    ],
  ];
  for (const task of project.tasks) {
    taskRows.push([
      task.title,
      task.category ?? 'Uncategorized',
      projectTaskStatusLabel(task.status),
      task.isMilestone ? 'Yes' : 'No',
      formatProjectDate(task.startDate),
      formatProjectDate(task.dueDate),
      String(task.progress),
      task.notes ?? '',
      task.dependsOnIds
        .map((id) => taskById.get(id)?.title ?? id)
        .join(', '),
      task.attachments.map((attachment) => attachment.name).join(', '),
    ]);
  }
  const noteRows: string[][] = [['Date', 'Note']];
  for (const note of project.notes) {
    noteRows.push([formatProjectDate(note.date), note.text]);
  }
  return [
    { name: 'Project', rows: projectRows, widths: [20, 70] },
    { name: 'Tasks', rows: taskRows, widths: [28, 18, 14, 10, 14, 14, 11, 50, 30, 30] },
    { name: 'Notes', rows: noteRows, widths: [16, 80] },
  ];
}

function sanitizeFileSegment(value: string): string {
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 80) : 'project';
}

export function downloadProjectDetailExport(
  project: ProjectDetail,
  format: ProjectExportFormat,
): void {
  const stamp = exportFileStamp();
  const segment = sanitizeFileSegment(project.title);
  if (format === 'csv') {
    const sheets = buildProjectDetailSheets(project);
    const taskRows = sheets[1]!.rows;
    const noteRows = sheets[2]!.rows;
    const blob = new Blob(
      [
        `\uFEFFProject: ${project.title}\nDescription: ${project.description ?? ''}\nProject Objectives: ${project.objectives ?? ''}\nDue Date: ${formatProjectDate(project.dueDate)}\nStatus: ${projectStatusLabel(project.status)}\nProgress: ${project.progress}%\n\nTasks\n${taskRows.map((row) => row.map(escapeCsvField).join(',')).join('\r\n')}\r\n\nNotes\n${noteRows.map((row) => row.map(escapeCsvField).join(',')).join('\r\n')}\r\n`,
      ],
      { type: 'text/csv;charset=utf-8' },
    );
    triggerDownload(blob, `project-${segment}-${stamp}.csv`);
    return;
  }
  const bytes = buildWorkbookXml(buildProjectDetailSheets(project));
  triggerDownload(
    new Blob([bytes as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `project-${segment}-${stamp}.xlsx`,
  );
}

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
