import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRenewalLedgerTables } from '../src/services/renewalLedgerRecognition';

test('续借台账表格截图按表头映射多条记录', () => {
  const headers = [
    '规格型号', '序列号', '客户名称', '合同号', '调拨日期', '借用日期',
    '数量', '归还日期', '部门', '销售人员', '备注',
  ];
  const values = [
    [
      'RD20-FR5协作机器人整机-v6.0019', '-M2-05-23-20-04846-AC-A-1', '山东大学',
      'FO25-A0386', '2025/09/01', '2025-09-04', '1台', '2027年12月30日',
      '行业二组', '王悦', 'FO25-A0386，FO26-A051',
    ],
    [
      'RD37.3-FR3WS协作机器人整机-v6.0147', 'M1-03-25-26-18925-NAC-A-1',
      '山西锦荣智能技术有限公司', 'FO25-A0924', '2025-09-04', '2025-09-10',
      '1', '2026-09-30', '行业二组', '王悦', 'FO25-A0609，FO25-A0924',
    ],
  ];
  const cells = [
    ...headers.map((Text, ColTl) => ({ RowTl: 0, RowBr: 1, ColTl, ColBr: ColTl + 1, Text })),
    ...values.flatMap((row, rowIndex) => row.map((Text, ColTl) => ({
      RowTl: rowIndex + 1,
      RowBr: rowIndex + 2,
      ColTl,
      ColBr: ColTl + 1,
      Text,
    }))),
  ];

  const rows = parseRenewalLedgerTables([{ Cells: cells }]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    model: 'RD20-FR5协作机器人整机-v6.0019',
    serialNumber: '-M2-05-23-20-04846-AC-A-1',
    customerName: '山东大学',
    contractNumber: 'FO25-A0386',
    transferDate: '2025-09-01',
    loanDate: '2025-09-04',
    quantity: 1,
    returnDate: '2027-12-30',
    department: '行业二组',
    salesperson: '王悦',
    remarks: 'FO25-A0386，FO26-A051',
  });
  assert.equal(rows[1].customerName, '山西锦荣智能技术有限公司');
  assert.equal(rows[1].loanDate, '2025-09-10');
  assert.equal(rows[1].returnDate, '2026-09-30');
});

test('没有完整表头时不猜测台账字段', () => {
  const rows = parseRenewalLedgerTables([{ Cells: [
    { RowTl: 0, ColTl: 0, Text: '客户名称' },
    { RowTl: 1, ColTl: 0, Text: '山东大学' },
  ] }]);
  assert.deepEqual(rows, []);
});
