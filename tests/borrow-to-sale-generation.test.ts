import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Packer } from 'docx';
import JSZip from 'jszip';
import {
  buildLoanConversionClause,
  generateContract,
  getSalesContractFileName,
  type ContractData,
} from '../src/services/contractGenerator';
import { testSalesContractData } from '../src/test/generateTestContract';

const conversionData: ContractData = {
  ...testSalesContractData,
  contractNumber: 'FS26-A0751',
  salesContractMode: 'loan-conversion',
  loanConversionOriginalContractNumber: 'FO26-A0368',
  loanConversionDepositDescription: '免押金',
  loanConversionProductDescription: '1台FR3机器人（高精度版本）',
  products: [{
    ...testSalesContractData.products[0],
    name: 'FR3协作机器人',
    quantity: 1,
    unitPriceIncTax: 24800,
    remarks: '逐点编码器版本，不含示教器',
  }],
};

async function captureDocumentXml(data: ContractData, context: TestContext) {
  let buffer: Buffer | undefined;
  const stopBeforeDownload = new Error('Document captured');
  const pack = Packer.toBuffer.bind(Packer);
  context.mock.method(Packer, 'toBlob', async (document) => {
    buffer = await pack(document);
    throw stopBeforeDownload;
  });
  await assert.rejects(generateContract(data), error => error === stopBeforeDownload);
  assert.ok(buffer);
  const zip = await JSZip.loadAsync(buffer);
  return zip.file('word/document.xml')!.async('string');
}

test('借用转销售条款按样本结构生成', () => {
  assert.equal(
    buildLoanConversionClause(conversionData),
    '（3）双方确认，甲方此前依据FO26-A0368借用合同免押金借用乙方1台FR3机器人（高精度版本）。现双方同意将该设备由借用转为销售，甲方接受设备当前状态，并按本合同约定支付相应货款。货款支付完成后，原借用关系终止。',
  );
  assert.equal(
    getSalesContractFileName(conversionData),
    'FS26-A0751 福艾利恩 FR3协作机器人借用转销售.docx',
  );
});

test('借用转销售文档替换标准交货条款', async (t) => {
  const xml = await captureDocumentXml(conversionData, t);
  assert.match(xml, /依据FO26-A0368借用合同免押金借用乙方1台FR3机器人（高精度版本）/);
  assert.match(xml, /货款支付完成后，原借用关系终止/);
  assert.doesNotMatch(xml, /甲方支付货款时，需备注相应批次产品的合同号或订单单号/);
  assert.doesNotMatch(xml, /日之前完成提货/);
});

test('标准销售文档保持原有条款', async (t) => {
  const xml = await captureDocumentXml({ ...testSalesContractData, salesContractMode: 'standard' }, t);
  assert.match(xml, /甲方支付货款时，需备注相应批次产品的合同号或订单单号/);
  assert.match(xml, /日之前完成提货/);
  assert.doesNotMatch(xml, /原借用关系终止/);
});
