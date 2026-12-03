import type { EnrichedTimetableEvent } from './timetableLogic';

export interface TimetableExportMetadata {
  institutionName: string;
  academicSession: string;
  policyVersion: string;
  filterSummary: string;
  generatedAt: string;
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates an Excel-compatible SpreadsheetML 2003 (.xls) workbook from the currently filtered timetable rows.
 */
export function buildTimetableExcelXml(
  events: EnrichedTimetableEvent[],
  meta: TimetableExportMetadata
): string {
  const headerCells = [
    'Day',
    'Date',
    'Session',
    'Time Window',
    'Duration (min)',
    'Course Code',
    'Course Title',
    'Department',
    'Semester',
    'Registered Students',
    'Allocated Rooms',
    'Status',
  ];

  const rowsXml = events
    .map(
      (ev) => `      <Row>
        <Cell><Data ss:Type="Number">${ev.dayIndex}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(ev.date)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(ev.session)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(ev.timeRange)}</Data></Cell>
        <Cell><Data ss:Type="Number">${ev.durationMinutes}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(ev.courseCode)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(ev.courseTitle)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(ev.deptCode)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(ev.semesterName)}</Data></Cell>
        <Cell><Data ss:Type="Number">${ev.enrolledCount}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(ev.roomsSummary)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(ev.schedulingStatus)}</Data></Cell>
      </Row>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#0B2545" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="Title">
      <Font ss:Bold="1" ss:Size="12" ss:Color="#0B2545"/>
    </Style>
  </Styles>
  <Worksheet ss:Name="Examination Timetable">
    <Table>
      <Row>
        <Cell ss:StyleID="Title"><Data ss:Type="String">${escapeXml(meta.institutionName)} — Examination Timetable</Data></Cell>
      </Row>
      <Row>
        <Cell><Data ss:Type="String">Session: ${escapeXml(meta.academicSession)} | Policy: ${escapeXml(meta.policyVersion)} | Filters: ${escapeXml(meta.filterSummary)}</Data></Cell>
      </Row>
      <Row>
        ${headerCells.map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`).join('')}
      </Row>
${rowsXml}
    </Table>
  </Worksheet>
</Workbook>`;
}

function escapePdfText(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function padClip(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, Math.max(0, maxLen - 2))}..`;
}

/**
 * Pure TypeScript standards-compliant multi-page PDF 1.4 generator for filtered timetable data.
 */
export function buildTimetablePdfBytes(
  events: EnrichedTimetableEvent[],
  meta: TimetableExportMetadata
): Uint8Array {
  const rowsPerPage = 34;
  const totalPages = Math.max(1, Math.ceil(events.length / rowsPerPage));

  const pageStreams: string[] = [];
  for (let p = 0; p < totalPages; p++) {
    const slice = events.slice(p * rowsPerPage, (p + 1) * rowsPerPage);
    const lines: string[] = [];

    lines.push('BT');
    lines.push('/F2 13 Tf');
    lines.push('42 752 Td');
    lines.push(`(${escapePdfText(meta.institutionName)} - Examination Timetable) Tj`);
    lines.push('/F1 8.5 Tf');
    lines.push('0 -15 Td');
    lines.push(
      `(${escapePdfText(`Session: ${meta.academicSession}  |  Policy: ${meta.policyVersion}  |  Page ${p + 1} of ${totalPages}`)}) Tj`
    );
    lines.push('0 -12 Td');
    lines.push(
      `(${escapePdfText(`Active Filters: ${meta.filterSummary}  |  Entries: ${events.length}`)}) Tj`
    );
    lines.push('0 -18 Td');
    lines.push('/F3 8 Tf');
    lines.push(
      `(${escapePdfText('DATE        SESS  CODE     DEPT  SEM     CAND  ROOMS                COURSE TITLE')}) Tj`
    );
    lines.push('0 -4 Td');
    lines.push(
      `(${escapePdfText('----------------------------------------------------------------------------------------------')}) Tj`
    );

    if (slice.length === 0) {
      lines.push('0 -16 Td');
      lines.push('(No examination entries match the active filters.) Tj');
    } else {
      for (const ev of slice) {
        lines.push('0 -16 Td');
        const line = [
          ev.date.padEnd(11, ' '),
          ev.session.padEnd(5, ' '),
          padClip(ev.courseCode, 8).padEnd(8, ' '),
          padClip(ev.deptCode, 5).padEnd(5, ' '),
          padClip(ev.semesterName.replace('Semester ', 'S'), 7).padEnd(7, ' '),
          String(ev.enrolledCount).padStart(4, ' ').padEnd(5, ' '),
          padClip(ev.roomsSummary, 20).padEnd(20, ' '),
          padClip(ev.courseTitle, 28),
        ].join(' ');
        lines.push(`(${escapePdfText(line)}) Tj`);
      }
    }

    lines.push('ET');
    pageStreams.push(lines.join('\n'));
  }

  // Assemble PDF objects:
  // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold, 5: F3 Courier
  // Then for each page i: (6 + i*2) = Page, (7 + i*2) = Content stream
  const objects: string[] = [];
  const pageObjectIds: number[] = [];

  for (let i = 0; i < totalPages; i++) {
    pageObjectIds.push(6 + i * 2);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`
  );
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
  objects.push(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`);
  objects.push(`5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n`);

  for (let i = 0; i < totalPages; i++) {
    const pageObjId = 6 + i * 2;
    const contentObjId = 7 + i * 2;
    const stream = pageStreams[i];
    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  }

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(body.length);
    body += obj;
  }

  const xrefOffset = body.length;
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new TextEncoder().encode(body);
}

export function triggerBinaryDownload(
  filename: string,
  data: Uint8Array | string,
  mimeType: string
): void {
  const part: BlobPart =
    typeof data === 'string'
      ? data
      : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
