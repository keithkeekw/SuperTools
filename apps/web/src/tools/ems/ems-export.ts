import type { EmsNote, Employee } from '@supertools/shared';
import { strToU8, zipSync } from 'fflate';
import { formatJoinedDate, statusLabel } from './ems-utils';
import { formatIsoDate, sentimentLabel } from './ems-note-utils';

export type EmployeeExportFormat = 'csv' | 'xlsx';

const EXPORT_HEADERS = [
  'Full Legal Name',
  'Also Known As',
  'Employee ID',
  'Email Address',
  'Department',
  'Team',
  'Birth Date',
  'Date Joined',
  'Status',
  'Archived',
  'Archived At',
  'Notes',
] as const;

const COLUMN_WIDTHS = [28, 22, 16, 32, 24, 20, 12, 14, 12, 10, 14, 60];

const NOTES_SHEET_HEADERS = [
  'Employee Name',
  'Employee ID',
  'Note Date',
  'Note Type',
  'Sentiment',
  'Title',
  'Body',
  'Attachments',
] as const;

const NOTES_COLUMN_WIDTHS = [28, 16, 12, 20, 12, 28, 80, 40];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatArchivedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function notesForEmployee(
  employeeId: string,
  notes: readonly EmsNote[],
): EmsNote[] {
  return notes
    .filter((note) => note.employeeId === employeeId)
    .sort(
      (left, right) =>
        right.noteDate.localeCompare(left.noteDate) ||
        right.createdAt.localeCompare(left.createdAt) ||
        right.id.localeCompare(left.id),
    );
}

function attachmentNames(note: EmsNote): string {
  return note.attachments.map((attachment) => attachment.name).join(', ');
}

function formatNoteForCsv(note: EmsNote): string {
  const lines: string[] = [];
  lines.push(
    `${formatIsoDate(note.noteDate)} | ${note.noteTypeName} | ${sentimentLabel(note.sentiment)}`,
  );
  if (note.title) {
    lines.push(note.title);
  }
  lines.push(note.body);
  if (note.attachments.length > 0) {
    lines.push(`Attachments: ${attachmentNames(note)}`);
  }
  return lines.join('\n');
}

export function buildEmployeeExportRows(
  employees: readonly Employee[],
  notes: readonly EmsNote[] = [],
): string[][] {
  const rows: string[][] = [[...EXPORT_HEADERS]];
  for (const employee of employees) {
    const employeeNotes = notesForEmployee(employee.id, notes);
    rows.push([
      employee.fullLegalName,
      employee.alsoKnownAs ?? '',
      employee.employeeId,
      employee.email,
      employee.departmentName,
      employee.teamName ?? '',
      employee.birthDate ?? '',
      formatJoinedDate(employee.dateJoined),
      statusLabel(employee.status),
      employee.archived ? 'Yes' : 'No',
      employee.archivedAt ? formatArchivedDate(employee.archivedAt) : '',
      employeeNotes.map(formatNoteForCsv).join('\n\n'),
    ]);
  }
  return rows;
}

export function buildNotesExportRows(
  employees: readonly Employee[],
  notes: readonly EmsNote[] = [],
): string[][] {
  const rows: string[][] = [[...NOTES_SHEET_HEADERS]];
  for (const employee of employees) {
    for (const note of notesForEmployee(employee.id, notes)) {
      rows.push([
        employee.fullLegalName,
        employee.employeeId,
        formatIsoDate(note.noteDate),
        note.noteTypeName,
        sentimentLabel(note.sentiment),
        note.title ?? '',
        note.body,
        attachmentNames(note),
      ]);
    }
  }
  return rows;
}

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export function employeesToCsv(
  employees: readonly Employee[],
  notes: readonly EmsNote[] = [],
): string {
  const rows = buildEmployeeExportRows(employees, notes);
  return `${rows.map((row) => row.map(escapeCsvField).join(',')).join('\r\n')}\r\n`;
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
  const columnCount = Math.max(widths.length, ...[...rows].map((row) => row.length));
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
  const tabSelected = selected ? ' tabSelected="1"' : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${lastColumn}${lastRow}"/>
<sheetViews><sheetView${tabSelected} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${colsXml}</cols>
<sheetData>${sheetRowsXml}</sheetData>
<autoFilter ref="A1:${lastColumn}${lastRow}"/>
</worksheet>`;
}

export function employeesToXlsx(
  employees: readonly Employee[],
  notes: readonly EmsNote[] = [],
): Uint8Array {
  const employeeRows = buildEmployeeExportRows(employees, notes);
  const noteRows = buildNotesExportRows(employees, notes);
  const employeeSheetXml = buildWorksheetXml(employeeRows, COLUMN_WIDTHS, true);
  const notesSheetXml = buildWorksheetXml(noteRows, NOTES_COLUMN_WIDTHS, false);

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Employees" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  return zipSync(
    {
      '[Content_Types].xml': strToU8(contentTypesXml),
      '_rels/.rels': strToU8(rootRelsXml),
      'xl/workbook.xml': strToU8(workbookXml),
      'xl/_rels/workbook.xml.rels': strToU8(workbookRelsXml),
      'xl/styles.xml': strToU8(XLSX_STYLES),
      'xl/worksheets/sheet1.xml': strToU8(employeeSheetXml),
      'xl/worksheets/sheet2.xml': strToU8(notesSheetXml),
    },
    { level: 6 },
  );
}

function exportFileStamp(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function downloadEmployeesExport(
  employees: readonly Employee[],
  format: EmployeeExportFormat,
  notes: readonly EmsNote[] = [],
): void {
  const stamp = exportFileStamp();
  const fileBase = `ems-employees-${stamp}`;
  let blob: Blob;
  let fileName: string;

  if (format === 'csv') {
    blob = new Blob([`\uFEFF${employeesToCsv(employees, notes)}`], {
      type: 'text/csv;charset=utf-8',
    });
    fileName = `${fileBase}.csv`;
  } else {
    const bytes = employeesToXlsx(employees, notes);
    blob = new Blob([bytes as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    fileName = `${fileBase}.xlsx`;
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
