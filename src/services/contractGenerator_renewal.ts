import {
  AlignmentType,
  BorderStyle,
  Document,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { ContractData, PartyInfo } from './contractGenerator';
import { downloadBlob } from './downloadFile';
import { packContractDocument } from './docxTableAlignment';

const CONTENT_WIDTH = 9638;

const noBorders = {
  top: { style: BorderStyle.NONE },
  bottom: { style: BorderStyle.NONE },
  left: { style: BorderStyle.NONE },
  right: { style: BorderStyle.NONE },
  insideHorizontal: { style: BorderStyle.NONE },
  insideVertical: { style: BorderStyle.NONE },
};

function formatChineseDate(value?: string): string {
  if (!value) return '____年__月__日';
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return value;
  return `${year}年${month}月${day}日`;
}

function inferShortName(party: PartyInfo): string {
  if (party.shortName?.trim()) return party.shortName.trim();
  return party.name.replace(/(有限责任公司|股份有限公司|有限公司|股份公司|集团|公司)$/, '');
}

function bodyParagraph(text: string, firstLine = true): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text, font: 'SimSun', size: 24 })],
    indent: firstLine ? { firstLine: 480 } : undefined,
    spacing: { line: 360, lineRule: 'auto', after: 80 },
    alignment: AlignmentType.JUSTIFIED,
  });
}

function signatureCell(lines: Array<[string, string]>): TableCell {
  return new TableCell({
    width: { size: CONTENT_WIDTH / 2, type: WidthType.DXA },
    borders: noBorders,
    children: lines.map(([label, value]) => new Paragraph({
      children: [
        new TextRun({ text: label, font: 'SimSun', size: 24 }),
        new TextRun({ text: value, font: 'SimSun', size: 24 }),
      ],
      spacing: { line: 320, lineRule: 'auto', after: 120 },
    })),
  });
}

export function createRenewalAgreementDocument(data: ContractData): Document {
  const company = data.partyB;
  const customer = data.partyA;
  const products = data.products.filter(product => product.name.trim());
  const productDescription = products.length
    ? products.map(product => `${product.name}${product.quantity}${product.unit || '台'}`).join('，')
    : '相关借用设备';
  const totalQuantity = products.reduce((sum, product) => sum + product.quantity, 0);
  const totalDescription = totalQuantity > 0 ? `，共计${totalQuantity}件设备` : '';
  const originalContractNumber = data.originalContractNumber?.trim() || '________';
  const renewalEndDate = formatChineseDate(data.renewalEndDate || data.loanEndDate);
  const signingDate = formatChineseDate(data.signingDate);

  return new Document({
    styles: {
      default: {
        document: {
          run: { font: 'SimSun', size: 24, color: '000000' },
          paragraph: { spacing: { line: 360, lineRule: 'auto' } },
        },
      },
    },
    sections: [{
      properties: {
        page: {
          margin: { top: 567, right: 1134, bottom: 567, left: 1134 },
        },
      },
      children: [
        new Paragraph({
          children: [
            new TextRun({ text: '合同编号：', font: 'SimSun', size: 18 }),
            new TextRun({ text: data.contractNumber, font: 'Times New Roman', size: 18 }),
          ],
          alignment: AlignmentType.RIGHT,
        }),
        new Paragraph({
          children: [new TextRun({ text: '借续补充协议', bold: true, font: 'SimHei', size: 32 })],
          alignment: AlignmentType.CENTER,
          spacing: { after: 312 },
        }),
        new Paragraph({
          children: [
            new TextRun({ text: '甲方（全称）：', font: 'SimSun', size: 24 }),
            new TextRun({ text: company.name, font: 'SimSun', size: 24 }),
          ],
          spacing: { line: 360, lineRule: 'auto', after: 80 },
        }),
        new Paragraph({
          children: [
            new TextRun({ text: '乙方（全称）：', font: 'SimSun', size: 24 }),
            new TextRun({ text: customer.name, font: 'SimSun', size: 24 }),
          ],
          spacing: { line: 360, lineRule: 'auto', after: 80 },
        }),
        bodyParagraph('鉴于：', false),
        bodyParagraph('甲方追加委托事项及时效问题，甲乙双方本着互利互惠的原则，经友好协商，依据实际情况，在原合同基础上变更合同条款部分内容，特订立以下补充协议。'),
        bodyParagraph('协议内容变更部分为：'),
        bodyParagraph(`原合同 ${originalContractNumber}，借用${productDescription}${totalDescription}。现原借用期限已到期，经双方友好协商，延长借用时间至${renewalEndDate}。`, false),
        bodyParagraph('一、本协议生效后，即成为原合同不可分割的组成部分，与原合同具有同等的法律效力。'),
        bodyParagraph('二、除本协议中明确所作修改的条款之外，原合同的其余条款应完全继续有效。'),
        bodyParagraph('三、本协议与原合同有相互冲突时，以本协议为准。'),
        bodyParagraph('四、本协议一式两份，甲方一份，乙方一份，具有同等法律效力，自双方签字盖章之日起生效。'),
        new Paragraph({ text: '', spacing: { after: 160 } }),
        new Table({
          width: { size: CONTENT_WIDTH, type: WidthType.DXA },
          columnWidths: [CONTENT_WIDTH / 2, CONTENT_WIDTH / 2],
          layout: TableLayoutType.FIXED,
          borders: noBorders,
          rows: [new TableRow({
            children: [
              signatureCell([
                ['甲方：', company.name],
                ['授权代表：', company.signatory || '________'],
                ['签订日期：', signingDate],
              ]),
              signatureCell([
                ['乙方：', customer.name],
                ['授权代表：', customer.signatory || '________'],
                ['签订日期：', signingDate],
              ]),
            ],
          })],
        }),
      ],
    }],
  });
}

export function getRenewalAgreementFileName(data: ContractData): string {
  return `${data.contractNumber || '续借'}-${inferShortName(data.partyA)} 续借合同.docx`;
}

export async function generateRenewalAgreement(data: ContractData): Promise<void> {
  const blob = await packContractDocument(createRenewalAgreementDocument(data), {
    rightAlignedTableIndexes: [0],
  });
  downloadBlob(blob, getRenewalAgreementFileName(data));
}
