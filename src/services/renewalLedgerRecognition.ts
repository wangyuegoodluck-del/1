import { tencentRequest } from './tencentSign';

export interface RenewalLedgerRow {
  model: string;
  serialNumber: string;
  customerName: string;
  contractNumber: string;
  transferDate: string;
  loanDate: string;
  quantity: number;
  returnDate: string;
  department: string;
  salesperson: string;
  remarks: string;
}

interface TableCell {
  RowTl?: number;
  ColTl?: number;
  RowBr?: number;
  ColBr?: number;
  Text?: string;
}

interface TableDetection {
  Cells?: TableCell[];
}

interface TableOcrResponse {
  TableDetections?: TableDetection[] | null;
}

type LedgerField = Exclude<keyof RenewalLedgerRow, 'quantity'> | 'quantity';

const HEADER_ALIASES: Record<LedgerField, string[]> = {
  model: ['规格型号', '设备型号', '产品型号', '产品名称', '型号'],
  serialNumber: ['整机序列号', '设备序列号', '序列号', 'SN码', 'SN'],
  customerName: ['客户名称', '公司名称', '单位名称', '客户'],
  contractNumber: ['借用合同号', '合同编号', '合同号'],
  transferDate: ['调拨日期', '调拨时间'],
  loanDate: ['借用日期', '借出日期', '借用时间'],
  quantity: ['数量', '台数'],
  returnDate: ['预计归还日期', '归还日期', '到期日期'],
  department: ['销售部门', '部门'],
  salesperson: ['销售人员', '业务员', '销售', '负责人'],
  remarks: ['备注', '说明'],
};

const EMPTY_ROW: RenewalLedgerRow = {
  model: '',
  serialNumber: '',
  customerName: '',
  contractNumber: '',
  transferDate: '',
  loanDate: '',
  quantity: 1,
  returnDate: '',
  department: '',
  salesperson: '',
  remarks: '',
};

function normalizeText(value: string): string {
  return value.replace(/[\s\n\r:：()（）【】[\]]+/g, '').toUpperCase();
}

function identifyHeader(value: string): LedgerField | undefined {
  const normalized = normalizeText(value);
  return (Object.entries(HEADER_ALIASES) as Array<[LedgerField, string[]]>)
    .find(([, aliases]) => aliases.some(alias => {
      const normalizedAlias = normalizeText(alias);
      return normalized === normalizedAlias || normalized.includes(normalizedAlias);
    }))?.[0];
}

function normalizeDate(value: string): string {
  const match = value.trim().match(/(20\d{2})\D{0,3}(\d{1,2})\D{0,3}(\d{1,2})/);
  if (!match) return value.trim();
  const [, year, month, day] = match;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

function parseQuantity(value: string): number {
  const quantity = Number.parseInt(value.match(/\d+/)?.[0] || '', 10);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
}

function hasUsefulData(row: RenewalLedgerRow): boolean {
  return Boolean(row.model || row.serialNumber || row.customerName || row.contractNumber);
}

function parseTable(table: TableDetection): RenewalLedgerRow[] {
  const cells = (table.Cells || []).filter(cell => (
    Number.isFinite(cell.RowTl) && Number.isFinite(cell.ColTl)
  ));
  if (!cells.length) return [];

  const rows = new Map<number, TableCell[]>();
  cells.forEach(cell => {
    const row = cell.RowTl as number;
    rows.set(row, [...(rows.get(row) || []), cell]);
  });

  const headerCandidate = [...rows.entries()]
    .map(([row, rowCells]) => ({
      row,
      headers: rowCells
        .map(cell => ({ column: cell.ColTl as number, field: identifyHeader(cell.Text || '') }))
        .filter((item): item is { column: number; field: LedgerField } => Boolean(item.field)),
    }))
    .sort((a, b) => b.headers.length - a.headers.length)[0];

  if (!headerCandidate || headerCandidate.headers.length < 2) return [];
  const fieldByColumn = new Map(headerCandidate.headers.map(item => [item.column, item.field]));

  return [...rows.entries()]
    .filter(([row]) => row > headerCandidate.row)
    .sort(([rowA], [rowB]) => rowA - rowB)
    .map(([, rowCells]) => {
      const row = { ...EMPTY_ROW };
      rowCells.forEach(cell => {
        const field = fieldByColumn.get(cell.ColTl as number);
        const value = (cell.Text || '').trim();
        if (!field || !value) return;
        if (field === 'quantity') {
          row.quantity = parseQuantity(value);
        } else if (field === 'transferDate' || field === 'loanDate' || field === 'returnDate') {
          row[field] = normalizeDate(value);
        } else {
          row[field] = value;
        }
      });
      return row;
    })
    .filter(hasUsefulData);
}

export function parseRenewalLedgerTables(tables: TableDetection[] | null | undefined): RenewalLedgerRow[] {
  return (tables || []).flatMap(parseTable).slice(0, 20);
}

async function requestTableOcr(
  imageBase64: string,
  action: 'RecognizeTableAccurateOCR' | 'RecognizeTableOCR',
): Promise<RenewalLedgerRow[]> {
  const payload: Record<string, unknown> = { ImageBase64: imageBase64 };
  if (action === 'RecognizeTableAccurateOCR') {
    payload.UseNewModel = true;
    payload.EnableTableCellCoord = false;
  } else {
    payload.IsPdf = false;
    payload.TableLanguage = 'zh';
  }
  const response = await tencentRequest({
    service: 'ocr',
    action,
    version: '2018-11-19',
    region: 'ap-guangzhou',
    payload,
  }) as TableOcrResponse;
  return parseRenewalLedgerTables(response.TableDetections);
}

export async function identifyRenewalLedgerScreenshot(imageBase64: string): Promise<RenewalLedgerRow[]> {
  const normalizedBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
  let accurateError: unknown;
  try {
    const rows = await requestTableOcr(normalizedBase64, 'RecognizeTableAccurateOCR');
    if (rows.length) return rows;
  } catch (error) {
    accurateError = error;
  }

  try {
    const rows = await requestTableOcr(normalizedBase64, 'RecognizeTableOCR');
    if (rows.length) return rows;
  } catch (fallbackError) {
    if (accurateError instanceof Error) {
      throw new Error(`台账表格识别失败：${accurateError.message}`);
    }
    if (fallbackError instanceof Error) {
      throw new Error(`台账表格识别失败：${fallbackError.message}`);
    }
  }

  throw new Error('未识别到台账数据，请截取包含表头和完整数据行的清晰图片后重试。');
}

export async function prepareRenewalLedgerScreenshot(file: File): Promise<string> {
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('无法读取截图'));
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('无法解析截图'));
    element.src = source;
  });

  const scale = Math.min(2.5, 4000 / image.naturalWidth);
  const drawnWidth = Math.max(1, Math.round(image.naturalWidth * scale));
  const drawnHeight = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvasHeight = Math.max(drawnHeight, Math.ceil(drawnWidth / 3));
  const canvas = document.createElement('canvas');
  canvas.width = drawnWidth;
  canvas.height = canvasHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器无法处理截图');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, Math.floor((canvasHeight - drawnHeight) / 2), drawnWidth, drawnHeight);
  return canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
}
