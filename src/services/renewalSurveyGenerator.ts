import ExcelJS from 'exceljs';
import type { ContractData, RenewalIndustry, RenewalUsageStatus } from './contractGenerator';
import { downloadBlob } from './downloadFile';

export interface RenewalSurveyImage {
  dataUrl: string;
  name: string;
}

const usageOptions: RenewalUsageStatus[] = ['使用中', '闲置', '已售出', '未拆封'];
const industryOptions: RenewalIndustry[] = ['一般工业', '传统工业', '教育', '新零售', '医疗', '其他'];
const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } },
};

function formatDate(value?: string): string {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return value;
  return `${year}/${month}/${day}`;
}

function checkedLine<T extends string>(options: T[], selected?: T): string {
  return options.map(option => `${option === selected ? '☑' : '□'} ${option}`).join('    ');
}

function inferShortName(data: ContractData): string {
  if (data.partyA.shortName?.trim()) return data.partyA.shortName.trim();
  return data.partyA.name.replace(/(有限责任公司|股份有限公司|有限公司|股份公司|集团|公司)$/, '');
}

function setMergedValue(
  sheet: ExcelJS.Worksheet,
  range: string,
  value: string | number,
  alignment: Partial<ExcelJS.Alignment> = { vertical: 'middle', horizontal: 'left' },
): void {
  sheet.mergeCells(range);
  const cell = sheet.getCell(range.split(':')[0]);
  cell.value = value;
  cell.alignment = alignment;
  cell.border = thinBorder;
}

function imageExtension(dataUrl: string): 'png' | 'jpeg' {
  return dataUrl.startsWith('data:image/png') ? 'png' : 'jpeg';
}

function addEvidenceImages(
  workbook: ExcelJS.Workbook,
  sheet: ExcelJS.Worksheet,
  images: RenewalSurveyImage[],
): void {
  const usableImages = images.slice(0, 3).filter(image => image.dataUrl.startsWith('data:image/'));
  if (!usableImages.length) {
    const placeholder = sheet.getCell('D23');
    placeholder.value = '请粘贴现场图片或视频截图';
    placeholder.font = { name: 'SimSun', size: 11, color: { argb: 'FF808080' } };
    placeholder.alignment = { horizontal: 'center', vertical: 'middle' };
    return;
  }

  const gap = 8;
  const totalWidth = 610;
  const imageWidth = (totalWidth - gap * (usableImages.length - 1)) / usableImages.length;
  usableImages.forEach((image, index) => {
    const imageId = workbook.addImage({
      base64: image.dataUrl,
      extension: imageExtension(image.dataUrl),
    });
    sheet.addImage(imageId, {
      tl: { col: 3 + index * (imageWidth + gap) / 76, row: 22.25 },
      ext: { width: imageWidth, height: 205 },
      editAs: 'oneCell',
    });
  });
}

export function createRenewalSurveyWorkbook(
  data: ContractData,
  images: RenewalSurveyImage[] = [],
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = '法奥合同管理平台';
  workbook.created = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;
  workbook.calcProperties.forceFullCalc = true;
  const sheet = workbook.addWorksheet('模板', {
    views: [{ showGridLines: false, zoomScale: 90 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: { left: 0.25, right: 0.25, top: 0.3, bottom: 0.3, header: 0, footer: 0 },
      printArea: 'B1:K40',
    },
  });

  const widths = [2, 5, 8.4, 8.3, 8.3, 11.5, 6.5, 8.9, 11.6, 18.8, 7.4];
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  const rowHeights: Record<number, number> = {
    1: 45.6, 2: 12, 3: 18.6, 4: 18.6, 5: 18.6, 6: 18.6, 7: 19.9, 8: 32,
    9: 19.9, 10: 19.9, 11: 18.6, 13: 23.45, 18: 18.6, 19: 30.6, 20: 30.6,
    21: 19.9, 22: 45.6, 40: 22.15,
  };
  for (let row = 23; row <= 39; row += 1) rowHeights[row] = 12.6;
  Object.entries(rowHeights).forEach(([row, height]) => { sheet.getRow(Number(row)).height = height; });

  sheet.getCell('B1').font = { name: 'SimHei', size: 18, bold: true };
  setMergedValue(sheet, 'B1:K1', '产品借用情况调研报告', { horizontal: 'center', vertical: 'middle' });
  setMergedValue(
    sheet,
    'B2:K5',
    '非常感谢贵公司对产品的信赖和支持，为了更好地了解产品使用情况，邀请您填写产品使用调查表。您的反馈意见，将为我司提高产品质量和产品服务提供重要依据。请如实填写，并回传我司备档，非常感谢！',
    { horizontal: 'left', vertical: 'middle', wrapText: true },
  );

  setMergedValue(sheet, 'B6:K6', '客户信息', { horizontal: 'center', vertical: 'middle' });
  setMergedValue(sheet, 'B7:K7', `公司名称：${data.partyA.name}`);
  setMergedValue(sheet, 'B8:K8', `公司地址：${data.partyA.address}` , { horizontal: 'left', vertical: 'middle', wrapText: true });
  setMergedValue(sheet, 'B9:K9', `联系人：${data.partyA.signatory || ''}`);
  setMergedValue(sheet, 'B10:K10', `电话/传真：${data.partyA.signatoryPhone || data.partyA.phone || ''}`);

  setMergedValue(sheet, 'B11:K11', '借用信息', { horizontal: 'center', vertical: 'middle' });
  setMergedValue(sheet, 'B12:C12', '借用合同号：', { horizontal: 'center', vertical: 'middle' });
  setMergedValue(sheet, 'D12:E12', data.originalContractNumber || '');
  setMergedValue(sheet, 'F12:H12', `借出日期：${formatDate(data.originalLoanStartDate || data.loanStartDate)}`);
  setMergedValue(sheet, 'I12:J12', `到期日期：${formatDate(data.originalLoanEndDate || data.loanEndDate)}`);
  sheet.getCell('K12').border = thinBorder;

  sheet.getCell('B13').value = '序号';
  setMergedValue(sheet, 'C13:E13', '产品名称', { horizontal: 'center', vertical: 'middle' });
  setMergedValue(sheet, 'F13:H13', '整机序列号', { horizontal: 'center', vertical: 'middle' });
  setMergedValue(sheet, 'I13:J13', 'SN码', { horizontal: 'center', vertical: 'middle' });
  sheet.getCell('K13').value = '数量';

  for (let index = 0; index < 4; index += 1) {
    const row = 14 + index;
    const product = data.products[index];
    sheet.getCell(`B${row}`).value = index + 1;
    setMergedValue(sheet, `C${row}:E${row}`, product?.name || '', { horizontal: 'center', vertical: 'middle', wrapText: true });
    setMergedValue(sheet, `F${row}:H${row}`, product?.equipmentSerialNumber || '', { horizontal: 'center', vertical: 'middle', wrapText: true });
    setMergedValue(sheet, `I${row}:J${row}`, product?.snCode || '', { horizontal: 'center', vertical: 'middle', wrapText: true });
    sheet.getCell(`K${row}`).value = product?.quantity || '';
  }

  setMergedValue(sheet, 'B18:K18', '使用信息', { horizontal: 'center', vertical: 'middle' });
  setMergedValue(sheet, 'B19:C19', '使用状态：', { horizontal: 'center', vertical: 'middle', wrapText: true });
  setMergedValue(sheet, 'D19:K19', checkedLine(usageOptions, data.renewalUsageStatus), { horizontal: 'left', vertical: 'middle', wrapText: true });
  setMergedValue(sheet, 'B20:C21', '应用行业：', { horizontal: 'center', vertical: 'middle', wrapText: true });
  setMergedValue(sheet, 'D20:K20', checkedLine(industryOptions, data.renewalIndustry), { horizontal: 'left', vertical: 'middle', wrapText: true });
  setMergedValue(sheet, 'D21:K21', `其他：${data.renewalIndustryOther || ''}`);
  setMergedValue(sheet, 'B22:C22', '应用场景描述：', { horizontal: 'center', vertical: 'middle', wrapText: true });
  setMergedValue(sheet, 'D22:K22', data.renewalApplicationScene || '', { horizontal: 'left', vertical: 'middle', wrapText: true });
  setMergedValue(sheet, 'B23:C39', '使用图片和视频：', { horizontal: 'center', vertical: 'middle', wrapText: true });
  setMergedValue(sheet, 'D23:K39', '', { horizontal: 'center', vertical: 'middle', wrapText: true });
  addEvidenceImages(workbook, sheet, images);

  sheet.getCell('B40').value = `经办人签字：${data.partyA.signatory || ''}`;
  sheet.getCell('F40').value = '客户盖章：';
  sheet.getCell('I40').value = `日期：${formatDate(data.signingDate)}`;

  for (let row = 1; row <= 40; row += 1) {
    for (let column = 2; column <= 11; column += 1) {
      const cell = sheet.getCell(row, column);
      cell.font = {
        name: row === 1 ? 'SimHei' : 'SimSun',
        size: row === 1 ? 18 : (row === 2 ? 11 : 12),
        bold: row === 1 || [6, 11, 18].includes(row),
      };
      cell.alignment = cell.alignment || { vertical: 'middle' };
      if (row >= 2 && row <= 39 && !cell.border?.top?.style) cell.border = thinBorder;
    }
  }
  ['B13', 'K13', 'B14', 'B15', 'B16', 'B17', 'K14', 'K15', 'K16', 'K17'].forEach(address => {
    sheet.getCell(address).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    sheet.getCell(address).border = thinBorder;
  });
  sheet.getRow(13).font = { name: 'SimSun', size: 12, bold: true };

  return workbook;
}

export function getRenewalSurveyFileName(data: ContractData): string {
  return `${inferShortName(data)}-产品借用情况调研报告-${data.contractNumber || '续借'}.xlsx`;
}

export async function generateRenewalSurvey(
  data: ContractData,
  images: RenewalSurveyImage[] = [],
): Promise<void> {
  const workbook = createRenewalSurveyWorkbook(data, images);
  const buffer = await workbook.xlsx.writeBuffer();
  const bytes = new Uint8Array(buffer as ArrayLike<number>);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  downloadBlob(blob, getRenewalSurveyFileName(data));
}
