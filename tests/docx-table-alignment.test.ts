import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  AlignmentType,
  Document,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
} from 'docx';
import JSZip from 'jszip';
import { packContractDocument } from '../src/services/docxTableAlignment';

test('only product tables are centered while signature tables are right aligned', async () => {
  const document = new Document({
    sections: [{
      children: [
        new Paragraph({
          children: [new TextRun('outside table')],
          alignment: AlignmentType.LEFT,
        }),
        new Table({
          rows: [new TableRow({
            children: [
              new TableCell({
                children: [new Paragraph({
                  children: [new TextRun('left and top')],
                  alignment: AlignmentType.LEFT,
                })],
                verticalAlign: VerticalAlign.TOP,
              }),
              new TableCell({
                children: [
                  new Paragraph({ children: [new TextRun('line one')] }),
                  new Paragraph({
                    children: [new TextRun('line two')],
                    alignment: AlignmentType.RIGHT,
                  }),
                ],
              }),
            ],
          })],
        }),
        new Table({
          rows: [new TableRow({
            children: [
              new TableCell({
                children: [new Paragraph({
                  children: [new TextRun('contact details')],
                  alignment: AlignmentType.LEFT,
                })],
                verticalAlign: VerticalAlign.BOTTOM,
              }),
            ],
          })],
        }),
        new Table({
          rows: [new TableRow({
            children: [
              new TableCell({
                children: [new Paragraph({
                  children: [new TextRun('party A signature')],
                  alignment: AlignmentType.LEFT,
                })],
                verticalAlign: VerticalAlign.TOP,
              }),
              new TableCell({
                children: [new Paragraph({ children: [new TextRun('party B signature')] })],
              }),
            ],
          })],
        }),
      ],
    }],
  });

  const blob = await packContractDocument(document, {
    centeredTableIndexes: [0],
    rightAlignedTableIndexes: [2],
  });
  const output = process.env.CONTRACT_TEST_OUTPUT_DIR;
  if (output) {
    await mkdir(output, { recursive: true });
    await writeFile(join(output, 'table-alignment.docx'), Buffer.from(await blob.arrayBuffer()));
  }
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const xml = await zip.file('word/document.xml')!.async('string');
  const tables = [...xml.matchAll(/<w:tbl>.*?<\/w:tbl>/gs)].map(match => match[0]);
  assert.equal(tables.length, 3);
  const cells = [...tables[0].matchAll(/<w:tc>.*?<\/w:tc>/gs)].map(match => match[0]);

  assert.equal(cells.length, 2);
  for (const cell of cells) {
    assert.match(cell, /<w:vAlign w:val="center"\/>/);
    assert.doesNotMatch(cell, /<w:vAlign w:val="(?:top|bottom)"\/>/);
    const paragraphs = [...cell.matchAll(/<w:p>.*?<\/w:p>/gs)].map(match => match[0]);
    assert.ok(paragraphs.length > 0);
    for (const paragraph of paragraphs) {
      assert.match(paragraph, /<w:jc w:val="center"\/>/);
      assert.doesNotMatch(paragraph, /<w:jc w:val="(?:left|right|both)"\/>/);
    }
  }

  assert.match(tables[1], /<w:jc w:val="left"\/>/);
  assert.match(tables[1], /<w:vAlign w:val="bottom"\/>/);
  assert.doesNotMatch(tables[1], /<w:jc w:val="(?:center|right)"\/>/);

  const signatureCells = [...tables[2].matchAll(/<w:tc>.*?<\/w:tc>/gs)].map(match => match[0]);
  assert.equal(signatureCells.length, 2);
  for (const cell of signatureCells) {
    assert.match(cell, /<w:jc w:val="right"\/>/);
    assert.doesNotMatch(cell, /<w:jc w:val="(?:left|center|both)"\/>/);
  }
  assert.match(signatureCells[0], /<w:vAlign w:val="top"\/>/);
  assert.doesNotMatch(signatureCells[0], /<w:vAlign w:val="center"\/>/);

  const outsideParagraph = xml.match(/<w:p>.*?outside table.*?<\/w:p>/s)?.[0];
  assert.ok(outsideParagraph);
  assert.match(outsideParagraph, /<w:jc w:val="left"\/>/);
});
