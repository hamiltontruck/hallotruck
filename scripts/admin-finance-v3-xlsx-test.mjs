import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32 } from "node:zlib";
import { buildFinanceV3Xlsx, FINANCE_XLSX_FILENAME, FINANCE_XLSX_MIME } from "../src/utils/finance-v3-xlsx.ts";

// Independently read the ZIP central directory and validate each local entry's CRC.
function unzip(buffer) {
  const bytes = Buffer.from(buffer);
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  const count = bytes.readUInt16LE(end + 10);
  let cursor = bytes.readUInt32LE(end + 16);
  const parts = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(cursor), 0x02014b50);
    const size = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const name = bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    const offset = bytes.readUInt32LE(cursor + 42);
    assert.equal(bytes.readUInt32LE(offset), 0x04034b50);
    assert.equal(bytes.readUInt16LE(offset + 8), 0, "Expected ZIP STORE");
    assert.equal(bytes.readUInt32LE(offset + 22), size);
    const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
    const data = bytes.subarray(start, start + size);
    assert.equal(crc32(data), bytes.readUInt32LE(cursor + 16), name);
    assert.equal(crc32(data), bytes.readUInt32LE(offset + 14), name);
    parts.set(name, data.toString("utf8"));
    cursor += 46 + nameLength + bytes.readUInt16LE(cursor + 30) + bytes.readUInt16LE(cursor + 32);
  }
  assert.equal(cursor, end);
  return parts;
}

const fixture = {
  tracking_id: "HT-FIN-TEST-001", provider: "cbe", provider_ref: "00001234",
  event: "released", amount_etb: 30350.75, driver_name: "=1+1", plate_number: "00-OR 063439",
  pickup_address: "Adaamaa, Itoophiyaa & <depot>",
  dropoff_address: "ሂርና, ኢትዮጵያ\nGate 2\t_x0041_",
  created_at: "2026-12-12T23:59:59.123456+00:00",
};

test("real ZIP/OOXML workbook and safe typed payment cells", () => {
  assert.equal(FINANCE_XLSX_FILENAME, "hallo-finance-v3-page.xlsx");
  assert.equal(FINANCE_XLSX_MIME, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const parts = unzip(buildFinanceV3Xlsx([fixture]));
  assert.deepEqual([...parts.keys()], ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"]);
  assert.match(parts.get("[Content_Types].xml"), /spreadsheetml.sheet.main\+xml/);
  assert.match(parts.get("xl/workbook.xml"), /name="Payment ledger"/);
  assert.match(parts.get("xl/styles.xml"), /numFmtId="164" formatCode="yyyy-mm-dd hh:mm:ss"/);
  const sheet = parts.get("xl/worksheets/sheet1.xml");
  assert.match(sheet, /<autoFilter ref="A1:J2"\/>/);
  assert.match(sheet, /state="frozen"/);
  assert.match(sheet, /<c r="G2" s="0" t="inlineStr"><is><t xml:space="preserve">00-OR 063439<\/t>/);
  assert.match(sheet, /<c r="C2" s="0" t="inlineStr"><is><t xml:space="preserve">00001234<\/t>/);
  assert.match(sheet, /<c r="E2" s="2" t="n"><v>30350\.75<\/v>/);
  assert.match(sheet, /<c r="F2" s="0" t="inlineStr"><is><t xml:space="preserve">=1\+1<\/t>/);
  assert.ok(sheet.includes("Adaamaa, Itoophiyaa &amp; &lt;depot&gt; → ሂርና, ኢትዮጵያ\nGate 2\t_x005F_x0041_"));
  assert.ok(sheet.includes(fixture.created_at));
  assert.doesNotMatch(sheet, /<f(?:\s|>)/);
  const serial = Number(sheet.match(/<c r="J2" s="3" t="n"><v>([^<]+)<\/v>/)[1]);
  const local = new Date((serial - 25569) * 86400000).toISOString();
  assert.ok(local.startsWith("2026-12-13T02:59:59.12"), local);
});

test("empty report remains a valid header-only export", () => {
  const sheet = unzip(buildFinanceV3Xlsx([])).get("xl/worksheets/sheet1.xml");
  assert.match(sheet, /<dimension ref="A1:J1"\/>/);
  assert.equal((sheet.match(/<row r=/g) || []).length, 1);
});

test("100 loaded rows retained, null fields blank, signed and zero amounts numeric", () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({
    ...fixture, tracking_id: "HT-SYNTHETIC-" + i,
    provider_ref: null, driver_name: null, amount_etb: i === 0 ? 0 : -i,
  }));
  const sheet = unzip(buildFinanceV3Xlsx(rows)).get("xl/worksheets/sheet1.xml");
  assert.match(sheet, /<dimension ref="A1:J101"\/>/);
  assert.equal((sheet.match(/<row r=/g) || []).length, 101);
  assert.match(sheet, /<c r="E2" s="2" t="n"><v>0<\/v>/);
  assert.match(sheet, /<c r="E101" s="2" t="n"><v>-99<\/v>/);
  assert.match(sheet, /<c r="C2" s="0" t="inlineStr"><is><t xml:space="preserve"><\/t>/);
  assert.ok(sheet.includes("HT-SYNTHETIC-99"));
});


test("plates remain inline text including numeric-only, Unicode, formula-like and missing values", () => {
  for (const plate of ["0000123", "00-OR 063439", "አአ-00123", "=1+1", null]) {
    const sheet = unzip(buildFinanceV3Xlsx([{...fixture, plate_number: plate}])).get("xl/worksheets/sheet1.xml");
    assert.ok(sheet.includes(`<c r="G2" s="0" t="inlineStr"><is><t xml:space="preserve">${plate ?? ""}</t>`));
    assert.doesNotMatch(sheet, /<f(?:\s|>)/);
  }
});
