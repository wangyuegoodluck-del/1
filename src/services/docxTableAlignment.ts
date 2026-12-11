import { Document, Packer } from 'docx';
import JSZip from 'jszip';

const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const TABLE_PATTERN = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>/g;
const TABLE_CELL_PATTERN = /<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g;
const PARAGRAPH_PATTERN = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
const VERTICAL_ALIGNMENT_PATTERN = /<w:vAlign\b[^>]*(?:\/>|>[\s\S]*?<\/w:vAlign>)/g;
const PARAGRAPH_ALIGNMENT_PATTERN = /<w:jc\b[^>]*(?:\/>|>[\s\S]*?<\/w:jc>)/g;

function centerParagraphXml(paragraphXml: string): string {
  const centeredAlignment = '<w:jc w:val="center"/>';
  const paragraphProperties = paragraphXml.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/)?.[0];

  if (paragraphProperties) {
    const centeredProperties = paragraphProperties
      .replace(PARAGRAPH_ALIGNMENT_PATTERN, '')
      .replace('</w:pPr>', `${centeredAlignment}</w:pPr>`);
    return paragraphXml.replace(paragraphProperties, centeredProperties);
  }

  if (/<w:pPr\b[^>]*\/>/.test(paragraphXml)) {
    return paragraphXml.replace(/<w:pPr\b[^>]*\/>/, `<w:pPr>${centeredAlignment}</w:pPr>`);
  }

  return paragraphXml.replace(/<w:p\b[^>]*>/, match => `${match}<w:pPr>${centeredAlignment}</w:pPr>`);
}

function rightAlignParagraphXml(paragraphXml: string): string {
  const rightAlignment = '<w:jc w:val="right"/>';
  const paragraphProperties = paragraphXml.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/)?.[0];

  if (paragraphProperties) {
    const rightAlignedProperties = paragraphProperties
      .replace(PARAGRAPH_ALIGNMENT_PATTERN, '')
      .replace('</w:pPr>', `${rightAlignment}</w:pPr>`);
    return paragraphXml.replace(paragraphProperties, rightAlignedProperties);
  }

  if (/<w:pPr\b[^>]*\/>/.test(paragraphXml)) {
    return paragraphXml.replace(/<w:pPr\b[^>]*\/>/, `<w:pPr>${rightAlignment}</w:pPr>`);
  }

  return paragraphXml.replace(/<w:p\b[^>]*>/, match => `${match}<w:pPr>${rightAlignment}</w:pPr>`);
}

function centerTableCellXml(cellXml: string): string {
  const centeredVerticalAlignment = '<w:vAlign w:val="center"/>';
  const cellProperties = cellXml.match(/<w:tcPr\b[^>]*>[\s\S]*?<\/w:tcPr>/)?.[0];
  let centeredCell = cellXml;

  if (cellProperties) {
    const centeredProperties = cellProperties
      .replace(VERTICAL_ALIGNMENT_PATTERN, '')
      .replace('</w:tcPr>', `${centeredVerticalAlignment}</w:tcPr>`);
    centeredCell = cellXml.replace(cellProperties, centeredProperties);
  } else if (/<w:tcPr\b[^>]*\/>/.test(cellXml)) {
    centeredCell = cellXml.replace(
      /<w:tcPr\b[^>]*\/>/,
      `<w:tcPr>${centeredVerticalAlignment}</w:tcPr>`,
    );
  } else {
    centeredCell = cellXml.replace(
      /<w:tc\b[^>]*>/,
      match => `${match}<w:tcPr>${centeredVerticalAlignment}</w:tcPr>`,
    );
  }

  return centeredCell.replace(PARAGRAPH_PATTERN, centerParagraphXml);
}

export function centerAllTableCellsInXml(xml: string): string {
  return xml.replace(TABLE_CELL_PATTERN, centerTableCellXml);
}

function rightAlignAllTableParagraphsInXml(xml: string): string {
  return xml.replace(PARAGRAPH_PATTERN, rightAlignParagraphXml);
}

export interface ContractTableAlignmentOptions {
  centeredTableIndexes?: number[];
  rightAlignedTableIndexes?: number[];
}

export function alignContractTablesInXml(
  xml: string,
  options: ContractTableAlignmentOptions,
): string {
  const centeredIndexes = new Set(options.centeredTableIndexes ?? []);
  const rightAlignedIndexes = new Set(options.rightAlignedTableIndexes ?? []);
  let tableIndex = 0;

  return xml.replace(TABLE_PATTERN, tableXml => {
    const currentIndex = tableIndex++;
    if (centeredIndexes.has(currentIndex)) return centerAllTableCellsInXml(tableXml);
    if (rightAlignedIndexes.has(currentIndex)) return rightAlignAllTableParagraphsInXml(tableXml);
    return tableXml;
  });
}

export async function alignContractDocxTables(
  blob: Blob,
  options: ContractTableAlignmentOptions,
): Promise<Blob> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const documentXml = zip.file('word/document.xml');
  if (documentXml) {
    const xml = await documentXml.async('string');
    zip.file('word/document.xml', alignContractTablesInXml(xml, options));
  }

  return zip.generateAsync({ type: 'blob', mimeType: DOCX_MIME_TYPE });
}

export async function packContractDocument(
  document: Document,
  options: ContractTableAlignmentOptions,
): Promise<Blob> {
  return alignContractDocxTables(await Packer.toBlob(document), options);
}
