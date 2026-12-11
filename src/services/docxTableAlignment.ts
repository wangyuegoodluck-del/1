import { Document, Packer } from 'docx';
import JSZip from 'jszip';

const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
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

export async function centerAllDocxTableCells(blob: Blob): Promise<Blob> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const tableBearingParts = Object.keys(zip.files).filter(path => (
    /^word\/(?:document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(path)
  ));

  await Promise.all(tableBearingParts.map(async path => {
    const file = zip.file(path);
    if (!file) return;
    const xml = await file.async('string');
    zip.file(path, centerAllTableCellsInXml(xml));
  }));

  return zip.generateAsync({ type: 'blob', mimeType: DOCX_MIME_TYPE });
}

export async function packContractDocument(document: Document): Promise<Blob> {
  return centerAllDocxTableCells(await Packer.toBlob(document));
}
