// A small, dependency-free XLSX writer for the bounded Finance V3 page (50/100 rows).
// XLSX is an Open Packaging Convention ZIP of SpreadsheetML parts, not TSV.
export const FINANCE_XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const FINANCE_XLSX_FILENAME = "hallo-finance-v3-page.xlsx";

type ExportRow = {
  tracking_id: string;
  provider: string;
  provider_ref: string | null;
  event: string;
  amount_etb: number;
  driver_name: string | null;
  plate_number?: string | null;
  pickup_address: string;
  dropoff_address: string;
  created_at: string;
};

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const encoder = new TextEncoder();

function escapeText(value: string): string {
  // Escape literal Excel escape sequences before escaping XML-illegal controls.
  return value.replace(/_x[0-9a-fA-F]{4}_/g, (match) => "_x005F_" + match.slice(1))
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,
      (char) => "_x" + char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0") + "_")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#13;");
}

function textCell(address: string, value: string, style = 0): string {
  // Explicit inline strings preserve identifiers, Unicode, leading zeroes and
  // formula-like values without ever interpreting user-supplied text as code.
  return `<c r="${address}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeText(value)}</t></is></c>`;
}

function numberCell(address: string, value: number, style: number): string {
  return Number.isFinite(value)
    ? `<c r="${address}" s="${style}" t="n"><v>${value}</v></c>`
    : `<c r="${address}" s="${style}"/>`;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = (crc & 1) ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  return crc >>> 0;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

/** Store small XML parts uncompressed using ZIP32 local and central headers. */
function zipParts(parts: Record<string, string>): ArrayBuffer {
  const entries = Object.entries(parts).map(([path, xml]) => {
    const name = encoder.encode(path);
    const data = encoder.encode(XML + xml);
    return { name, data, crc: crc32(data) };
  });
  const localLength = entries.reduce((sum, e) => sum + 30 + e.name.length + e.data.length, 0);
  const centralLength = entries.reduce((sum, e) => sum + 46 + e.name.length, 0);
  const buffer = new ArrayBuffer(localLength + centralLength + 22);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const u16 = (offset: number, value: number) => view.setUint16(offset, value, true);
  const u32 = (offset: number, value: number) => view.setUint32(offset, value, true);
  let local = 0;
  let central = localLength;
  for (const { name, data, crc } of entries) {
    u32(local, 0x04034b50); u16(local + 4, 20); u16(local + 6, 0x0800);
    u16(local + 12, 33); // DOS date: 1980-01-01; remaining zero fields = STORE.
    u32(local + 14, crc); u32(local + 18, data.length); u32(local + 22, data.length);
    u16(local + 26, name.length);
    bytes.set(name, local + 30); bytes.set(data, local + 30 + name.length);
    u32(central, 0x02014b50); u16(central + 4, 20); u16(central + 6, 20);
    u16(central + 8, 0x0800); u16(central + 14, 33);
    u32(central + 16, crc); u32(central + 20, data.length); u32(central + 24, data.length);
    u16(central + 28, name.length); u32(central + 42, local);
    bytes.set(name, central + 46);
    local += 30 + name.length + data.length;
    central += 46 + name.length;
  }
  u32(central, 0x06054b50);
  u16(central + 8, entries.length); u16(central + 10, entries.length);
  u32(central + 12, centralLength); u32(central + 16, localLength);
  return buffer;
}

const styles = `<styleSheet xmlns="${NS}">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm:ss"/></numFmts>
  <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF20262E"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="4">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export function buildFinanceV3Xlsx(rows: readonly ExportRow[]): ArrayBuffer {
  const headers = ["Tracking", "Provider", "Reference", "Event", "Amount ETB", "Driver", "Plate Number", "Route", "Created (original)", "Created (EAT)"];
  const header = `<row r="1">${headers.map((label, i) => textCell(String.fromCharCode(65 + i) + "1", label, 1)).join("")}</row>`;
  const data = rows.map((row, index) => {
    const n = index + 2;
    // Preserve the exact original timestamp, and add a sortable local Excel date.
    const eat = (Date.parse(row.created_at) + 3 * 3600000) / 86400000 + 25569;
    return `<row r="${n}">${[
      textCell("A" + n, row.tracking_id), textCell("B" + n, row.provider),
      textCell("C" + n, row.provider_ref ?? ""), textCell("D" + n, row.event),
      numberCell("E" + n, row.amount_etb, 2), textCell("F" + n, row.driver_name ?? ""),
      textCell("G" + n, row.plate_number ?? ""),
      textCell("H" + n, `${row.pickup_address} → ${row.dropoff_address}`),
      textCell("I" + n, row.created_at), numberCell("J" + n, eat, 3),
    ].join("")}</row>`;
  }).join("");
  const range = `A1:J${rows.length + 1}`;
  const columns = [21, 23, 30, 19, 17, 25, 24, 75, 37, 24].map((width, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join("");
  return zipParts({
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    "_rels/.rels": `<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="Payment ledger" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": styles,
    "xl/worksheets/sheet1.xml": `<worksheet xmlns="${NS}"><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${columns}</cols><sheetData>${header}${data}</sheetData><autoFilter ref="${range}"/></worksheet>`,
  });
}
