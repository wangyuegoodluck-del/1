import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Packer } from 'docx';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  createRenewalAgreementDocument,
  getRenewalAgreementFileName,
} from '../src/services/contractGenerator_renewal';
import {
  createRenewalSurveyWorkbook,
  getRenewalSurveyFileName,
} from '../src/services/renewalSurveyGenerator';
import { testRenewalContractData } from '../src/test/generateTestContract';

test('renewal agreement contains the original contract, products and new due date', async () => {
  const buffer = await Packer.toBuffer(createRenewalAgreementDocument(testRenewalContractData));
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file('word/document.xml')!.async('string');

  assert.match(xml, /借续补充协议/);
  assert.match(xml, /FO26-A0828/);
  assert.match(xml, /FR3WML协作机器人/);
  assert.match(xml, /FR5WML协作机器人/);
  assert.match(xml, /2027年1月30日/);
  assert.match(xml, /武汉福艾利恩电气有限公司/);
  assert.equal(getRenewalAgreementFileName(testRenewalContractData), 'F026-A1050-福艾利恩 续借合同.docx');
});

test('renewal survey workbook contains the four-row equipment template and research fields', async () => {
  const workbook = createRenewalSurveyWorkbook(testRenewalContractData);
  const buffer = await workbook.xlsx.writeBuffer();
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(buffer);
  const sheet = reloaded.getWorksheet('模板');

  assert.ok(sheet);
  assert.equal(sheet.getCell('B1').value, '产品借用情况调研报告');
  assert.match(String(sheet.getCell('B7').value), /武汉福艾利恩电气有限公司/);
  assert.equal(sheet.getCell('D12').value, 'FO26-A0828');
  assert.equal(sheet.getCell('C14').value, 'FR3WML协作机器人');
  assert.equal(sheet.getCell('F14').value, 'M2-3L-26-11-00001');
  assert.equal(sheet.getCell('I14').value, 'SN.1826001-000001-01');
  assert.match(String(sheet.getCell('D19').value), /☑ 使用中/);
  assert.match(String(sheet.getCell('D20').value), /☑ 一般工业/);
  assert.equal(sheet.getCell('D22').value, '焊接项目与产线测试');
  assert.equal(sheet.pageSetup.printArea, 'B1:K40');
  assert.equal(getRenewalSurveyFileName(testRenewalContractData), '福艾利恩-产品借用情况调研报告-F026-A1050.xlsx');
});

test('renewal survey embeds uploaded evidence images in the xlsx package', async () => {
  const image = {
    name: '现场照片.png',
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+X8pTAAAAAElFTkSuQmCC',
  };
  const workbook = createRenewalSurveyWorkbook(testRenewalContractData, [image]);
  const buffer = await workbook.xlsx.writeBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const mediaFiles = Object.keys(zip.files).filter(path => path.startsWith('xl/media/'));

  assert.ok(mediaFiles.length >= 1);
  assert.ok(mediaFiles.some(path => /image\d+\.png$/.test(path)));
});
