"""Independent reader checks for actual Chromium Finance V3 downloads."""
import csv
import json
import sys
import subprocess
import zipfile
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import re
from pathlib import Path
from xml.etree import ElementTree

import openpyxl

root = Path(sys.argv[1] if len(sys.argv) > 1 else 'verification/finance-v3-xlsx')
manifest = json.loads((root / 'browser-results.json').read_text())
results = []
headers = ['Tracking', 'Provider', 'Reference', 'Event', 'Amount ETB', 'Driver', 'Plate Number', 'Route', 'Created (original)', 'Created (EAT)']
for sample in manifest['samples']:
    filename = sample['file']
    expected = sample['expected']
    if filename.endswith('.csv'):
        with (root / filename).open(encoding='utf-8', newline='') as stream:
            records = list(csv.reader(stream))
        assert len(records) == len(expected) + 1
        assert records[0] == ['Tracking', 'Provider', 'Reference', 'Event', 'Amount ETB', 'Driver', 'Route', 'Created']
        for row, source in zip(records[1:], expected):
            assert row[0] == source['tracking_id']
            assert Decimal(row[4]) == Decimal(str(source['amount_etb']))
            assert row[5] == source['driver_name']
        results.append({'file': filename, 'status': 'PASS', 'rows': len(expected), 'reader': 'Python csv'})
        continue
    with zipfile.ZipFile(root / filename) as archive:
        assert archive.testzip() is None
        assert len(archive.namelist()) == len(set(archive.namelist()))
        for name in archive.namelist():
            xml = ElementTree.fromstring(archive.read(name))
            assert not xml.findall('.//{http://schemas.openxmlformats.org/spreadsheetml/2006/main}f')
        assert b'spreadsheetml.sheet.main+xml' in archive.read('[Content_Types].xml')
    workbook = openpyxl.load_workbook(root / filename, data_only=False)
    assert workbook.sheetnames == ['Payment ledger']
    sheet = workbook.active
    assert sheet.max_row == len(expected) + 1 and sheet.max_column == 10
    assert [c.value for c in sheet[1]] == headers
    assert sheet.auto_filter.ref == f'A1:J{len(expected)+1}' and sheet.freeze_panes == 'A2'
    total = Decimal(0)
    for index, source in enumerate(expected, 2):
        row = list(sheet[index])
        text = [source['tracking_id'], source['provider'], source['provider_ref'], source['event']]
        assert [(c.value or '') for c in row[:4]] == [(value or '') for value in text]
        assert row[4].data_type == 'n'
        assert Decimal(str(row[4].value)) == Decimal(str(source['amount_etb']))
        total += Decimal(str(row[4].value))
        if sample.get('domAmounts'):
            displayed = Decimal(re.sub(r'[^0-9.-]', '', sample['domAmounts'][index-2]))
            assert displayed == Decimal(str(source['amount_etb'])).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        assert (row[5].value or '') == (source['driver_name'] or '')
        assert (row[6].value or '') == (source.get('plate_number') or '')
        assert row[6].data_type != 'n', 'Plate must remain text'
        assert row[7].value == source['pickup_address'] + ' → ' + source['dropoff_address']
        assert row[8].value == source['created_at']
        stamp = datetime.fromisoformat(source['created_at'].replace('Z', '+00:00'))
        eat = (stamp.astimezone(timezone.utc) + timedelta(hours=3)).replace(tzinfo=None)
        assert abs((row[9].value - eat).total_seconds()) < .002
        assert row[9].number_format == 'yyyy-mm-dd hh:mm:ss'
        assert all(c.data_type != 'f' for c in row)
    results.append({'file': filename, 'status': 'PASS', 'rows': len(expected), 'total_etb': str(total), 'reader': 'openpyxl', 'zip_crc': 'PASS'})
pdf = root / 'finance-print.pdf'
if pdf.exists():
    text = subprocess.check_output(['pdftotext', '-layout', str(pdf), '-'], text=True)
    text = re.sub(r'\s+', ' ', text)
    source = next(sample['expected'] for sample in manifest['samples'] if sample['file'] == 'unicode.xlsx')
    for row in source:
        assert row['tracking_id'] in text, 'Finance print output must contain ledger rows'
        if row.get('plate_number'):
            assert row['plate_number'] in text, 'Finance print must retain plate text'
    results.append({'file': 'finance-print.pdf', 'status': 'PASS', 'rows': len(source), 'reader': 'pdftotext', 'tracking_and_plate_content': 'PASS'})
report = {'reader_version': openpyxl.__version__, 'classification': manifest['classification'], 'results': results}
(root / 'openpyxl-results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(report, ensure_ascii=False, indent=2))
