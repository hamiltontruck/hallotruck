"""Use genuine LibreOffice Calc through UNO; never call a device check PASS."""
import json
import subprocess
import sys
import tempfile
import time
from decimal import Decimal
from pathlib import Path

import uno
from com.sun.star.beans import PropertyValue
from com.sun.star.util import SortField
from com.sun.star.sheet import TableFilterField

root = Path(sys.argv[1] if len(sys.argv)>1 else 'verification/finance-v3-xlsx').resolve()
manifest = json.loads((root/'browser-results.json').read_text())
out = root/'libreoffice-roundtrip'
out.mkdir(exist_ok=True)

def prop(name, value):
    item = PropertyValue()
    item.Name, item.Value = name, value
    return item

results = []
version = subprocess.check_output(['libreoffice', '--version'], text=True).strip()
with tempfile.TemporaryDirectory(prefix='finance-xlsx-lo-') as profile:
    office = subprocess.Popen(['libreoffice', '-env:UserInstallation='+Path(profile).as_uri(), '--headless', '--norestore', '--nodefault', '--nofirststartwizard', '--accept=socket,host=127.0.0.1,port=20114;urp;StarOffice.ServiceManager'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    desktop = None
    try:
        resolver = uno.getComponentContext().ServiceManager.createInstanceWithContext('com.sun.star.bridge.UnoUrlResolver', uno.getComponentContext())
        for attempt in range(100):
            try:
                context = resolver.resolve('uno:socket,host=127.0.0.1,port=20114;urp;StarOffice.ComponentContext')
                desktop = context.ServiceManager.createInstanceWithContext('com.sun.star.frame.Desktop', context)
                break
            except Exception:
                time.sleep(.2)
        assert desktop is not None, 'LibreOffice UNO did not start'
        for sample in manifest['samples']:
            if not sample['file'].endswith('.xlsx'):
                continue
            expected = sample['expected']
            document = desktop.loadComponentFromURL((root/sample['file']).as_uri(), '_blank', 0, (prop('Hidden', True), prop('ReadOnly', False), prop('UpdateDocMode', 0)))
            assert document is not None
            try:
                sheet = document.getSheets().getByIndex(0)
                for index, row in enumerate(expected, 1):
                    assert sheet.getCellByPosition(0,index).String == row['tracking_id']
                    assert sheet.getCellByPosition(2,index).String == (row['provider_ref'] or '')
                    assert sheet.getCellByPosition(5,index).String == (row['driver_name'] or '')
                    assert sheet.getCellByPosition(6,index).String == (row.get('plate_number') or '')
                    assert abs(sheet.getCellByPosition(4,index).Value-row['amount_etb']) < .000001
                count = len(expected)
                sheet.getCellByPosition(10,0).String = 'QA calculated page total'
                sheet.getCellByPosition(10,1).Formula = f'=SUM(E2:E{count+1})' if count else '=0'
                document.calculateAll()
                expected_sum = sum((Decimal(str(r['amount_etb'])) for r in expected), Decimal(0))
                assert abs(sheet.getCellByPosition(10,1).Value-float(expected_sum)) < .000001
                if count:
                    sort_field = SortField()
                    sort_field.Field, sort_field.SortAscending = 4, False
                    data_range = sheet.getCellRangeByPosition(0,1,9,count)
                    sort_descriptor = data_range.createSortDescriptor()
                    assert any(item.Name == 'SortFields' for item in sort_descriptor)
                    for item in sort_descriptor:
                        if item.Name == 'SortFields':
                            item.Value = uno.Any('[]com.sun.star.util.SortField', (sort_field,))
                        elif item.Name == 'ContainsHeader':
                            item.Value = False
                        elif item.Name == 'IsSortColumns':
                            item.Value = False
                    data_range.sort(sort_descriptor)
                    amounts = [sheet.getCellByPosition(4,i).Value for i in range(1,count+1)]
                    assert amounts == sorted(amounts, reverse=True), f'{sample["file"]}: numeric sort was not applied: {amounts[:5]}'
                    provider = expected[0]['provider']
                    filter_field = TableFilterField()
                    filter_field.Field, filter_field.IsNumeric = 1, False
                    filter_field.StringValue, filter_field.Operator = provider, uno.Enum('com.sun.star.sheet.FilterOperator','EQUAL')
                    area = sheet.getCellRangeByPosition(0,0,9,count)
                    descriptor = area.createFilterDescriptor(True)
                    descriptor.ContainsHeader = True
                    descriptor.setFilterFields((filter_field,))
                    area.filter(descriptor)
                    visible = [i for i in range(1,count+1) if sheet.getRows().getByIndex(i).IsVisible]
                    assert len(visible) == sum(r['provider']==provider for r in expected)
                    assert all(sheet.getCellByPosition(1,i).String == provider for i in visible)
                    for plate in sorted({r.get('plate_number') for r in expected if r.get('plate_number')}):
                        plate_field = TableFilterField()
                        plate_field.Field, plate_field.IsNumeric = 6, False
                        plate_field.StringValue, plate_field.Operator = plate, uno.Enum('com.sun.star.sheet.FilterOperator','EQUAL')
                        descriptor.setFilterFields((plate_field,))
                        area.filter(descriptor)
                        plate_rows = [i for i in range(1,count+1) if sheet.getRows().getByIndex(i).IsVisible]
                        assert len(plate_rows) == sum(r.get('plate_number') == plate for r in expected)
                        assert all(sheet.getCellByPosition(6,i).String == plate for i in plate_rows)
                    # Preserve the provider-filtered roundtrip fixture after testing plates.
                    descriptor.setFilterFields((filter_field,))
                    area.filter(descriptor)
                document.storeAsURL((out/sample['file']).as_uri(), (prop('FilterName','Calc MS Excel 2007 XML'),prop('Overwrite',True)))
                document.close(True)
                document = None
                reopened = desktop.loadComponentFromURL((out/sample['file']).as_uri(), '_blank', 0, (prop('Hidden',True), prop('ReadOnly',True)))
                assert reopened is not None
                try:
                    read_sheet = reopened.getSheets().getByIndex(0)
                    assert abs(read_sheet.getCellByPosition(10,1).Value-float(expected_sum)) < .000001
                    by_tracking = {row['tracking_id']:row for row in expected}
                    for index in range(1,count+1):
                        source = by_tracking[read_sheet.getCellByPosition(0,index).String]
                        assert read_sheet.getCellByPosition(2,index).String == (source['provider_ref'] or '')
                        assert read_sheet.getCellByPosition(5,index).String == (source['driver_name'] or '')
                        assert read_sheet.getCellByPosition(6,index).String == (source.get('plate_number') or '')
                        assert abs(read_sheet.getCellByPosition(4,index).Value-source['amount_etb']) < .000001
                finally:
                    reopened.close(True)
                results.append({'file':sample['file'],'status':'PASS','rows':count,'unicode':'PASS','numeric_sum_etb':str(expected_sum),'numeric_descending_sort':'PASS' if count else 'N/A empty','provider_filter':'PASS' if count else 'N/A empty','text_plate_filter':'PASS' if count else 'N/A empty','xlsx_reopen':'PASS'})
            finally:
                if document is not None:
                    document.close(True)
    finally:
        if desktop is not None:
            desktop.terminate()
        try:
            office.wait(timeout=10)
        except subprocess.TimeoutExpired:
            office.kill()
report = {'engine':version,'results':results}
(root/'libreoffice-results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n')
print(json.dumps(report, ensure_ascii=False, indent=2))
