import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Packer } from 'docx';
import JSZip from 'jszip';
import { generateContract as generateSales } from '../src/services/contractGenerator';
import { generateContract as generateLoan } from '../src/services/contractGenerator_loan';
import { testSalesContractData, testLoanContractData } from '../src/test/generateTestContract';

// Inspect the actual DOCX package, before the browser-only download is invoked.
// Online converters can use tblGrid/tcW instead of Word's automatic sizing.
const contentWidth = 9026;
const attribute = (xml: string, name: string) => {
  const value = xml.match(new RegExp(`\\bw:${name}="([^"]+)"`))?.[1];
  assert.notEqual(value, undefined, `Missing w:${name} in ${xml}`);
  return value!;
};

for (const [name, generate, fixture, expectedColumns] of [
  ['sales', generateSales, testSalesContractData, [8, 4, 2]],
  ['loan', generateLoan, testLoanContractData, [6, 2]],
] as const) {
  for (const count of [0, 1, 12]) {
    test(`${name}: explicit table, grid and cell widths with ${count} products`, async (t) => {
      let buffer: Buffer | undefined;
      const stopBeforeDownload = new Error('Document captured');
      const pack = Packer.toBuffer.bind(Packer);
      t.mock.method(Packer, 'toBlob', async (document) => {
        buffer = await pack(document);
        throw stopBeforeDownload;
      });
      const data = {
        ...fixture,
        products: Array.from({ length: count }, (_, index) => ({
          ...fixture.products[0],
          name: `FR${index + 1}协作机器人（含控制箱及标准附件）`,
          remarks: '标准设备，含附件；用于验证较长内容换行',
          purpose: '产品测试与生产线评估',
        })),
      };
      await assert.rejects(generate(data), error => error === stopBeforeDownload);
      assert.ok(buffer);
      const zip = await JSZip.loadAsync(buffer);
      const xml = await zip.file('word/document.xml')!.async('string');
      const tables = [...xml.matchAll(/<w:tbl>.*?<\/w:tbl>/gs)].map(match => match[0]);
      assert.equal(tables.length, expectedColumns.length);
      tables.forEach((table, index) => {
        const width = table.match(/<w:tblW\b[^>]*\/>/)?.[0];
        assert.ok(width);
        assert.equal(attribute(width, 'type'), 'dxa');
        assert.equal(Number(attribute(width, 'w')), contentWidth);
        assert.match(table, /<w:tblLayout w:type="fixed"\/>/);
        const grid = [...table.matchAll(/<w:gridCol\b[^>]*\/>/g)]
          .map(match => Number(attribute(match[0], 'w')));
        assert.equal(grid.length, expectedColumns[index]);
        assert.equal(grid.reduce((sum, width) => sum + width, 0), contentWidth);
        assert.ok(grid.every(width => width > 100), 'Default 100-twip columns must not return');
        const rows = [...table.matchAll(/<w:tr>.*?<\/w:tr>/gs)];
        if (index === 0) assert.equal(rows.length, count + (name === 'sales' ? 3 : 1));
        for (const [row] of rows) {
          let column = 0;
          for (const [cell] of row.matchAll(/<w:tc>.*?<\/w:tc>/gs)) {
            const spanTag = cell.match(/<w:gridSpan\b[^>]*\/>/)?.[0];
            const span = spanTag ? Number(attribute(spanTag, 'val')) : 1;
            const cellWidth = cell.match(/<w:tcW\b[^>]*\/>/)?.[0];
            assert.ok(cellWidth, 'Every cell, including merged cells, needs a width');
            assert.equal(attribute(cellWidth, 'type'), 'dxa');
            assert.equal(Number(attribute(cellWidth, 'w')),
              grid.slice(column, column + span).reduce((sum, width) => sum + width, 0));
            column += span;
          }
          assert.equal(column, grid.length);
        }
      });
      const output = process.env.CONTRACT_TEST_OUTPUT_DIR;
      if (output && count === 12) {
        await mkdir(output, { recursive: true });
        await writeFile(join(output, `${name}-table-layout.docx`), buffer);
      }
    });
  }
}
