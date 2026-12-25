import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';

export interface PrintableLabel {
  /** Exact string to encode in the QR. */
  qrValue: string;
  /** Key/value detail rows, printed in this order. */
  rows: [string, string, string?, string?][];
  /** Optional extra line at the bottom. */
  footer?: string;
}

export interface LabelPaper {
  /** Label width in mm (side across the roll). */
  width: number;
  /** Label height in mm (side along the roll). */
  height: number;
  /** Number of labels printed side by side on each roll row. */
  columns: 1 | 2;
  /** Usable roll width in mm; used when printing two labels across. */
  rollWidth: number;
  /** Rotates the complete landscape design to fit portrait stock. */
  rotate: boolean;
}

export const LABEL_TEMPLATES = [
  { id: 'bold-grid', name: 'Bold Grid' },
  { id: 'split-info', name: 'Split Info' },
  { id: 'large-type', name: 'Large Type' },
] as const;

export type LabelTemplate = (typeof LABEL_TEMPLATES)[number]['id'];
export const COMPACT_LABEL_GAP_MM = 2;

export interface CompactLabelOptions {
  spacingMm: number;
  fontScale: number;
}

const DEFAULT_COMPACT_LABEL_OPTIONS: CompactLabelOptions = {
  spacingMm: 0.3,
  fontScale: 1.1,
};

function normalizeCompactLabelOptions(options: CompactLabelOptions): CompactLabelOptions {
  return {
    spacingMm: Number.isFinite(options.spacingMm) ? Math.min(1.5, Math.max(0, options.spacingMm)) : DEFAULT_COMPACT_LABEL_OPTIONS.spacingMm,
    fontScale: Number.isFinite(options.fontScale) ? Math.min(1.2, Math.max(0.9, options.fontScale)) : DEFAULT_COMPACT_LABEL_OPTIONS.fontScale,
  };
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Starting font size in px; the print document reduces it if the rows overflow.
function startFontFor(width: number, height: number): number {
  if (width <= 50) return 6.67;
  if (width === 100 && height === 150) return 14;
  if (width === 100 && (height === 70 || height === 75 || height === 100)) return 11.5;
  return 8;
}

function renderProductLabel(label: PrintableLabel, qrMarkup: string, compact: boolean, largePortrait = false, largeProduct = false, showCompanyHeader = false, separatePrice = false): string {
  const entries = label.rows.flatMap(([key, value, pairedKey, pairedValue]) => [
    { key, value },
    ...(pairedKey && pairedValue !== undefined ? [{ key: pairedKey, value: pairedValue }] : []),
  ]);
  const company = entries.find((entry) => entry.key === 'Manufactured By');
  const footerKeys = new Set(['Manufactured By', 'Address', 'Email', 'Website', 'Helpline']);
  const productName = entries.find((entry) => entry.key === 'Product Name');
  const details = entries.filter((entry) => !footerKeys.has(entry.key) && entry.key !== 'Product Name');
  const identifiers = largePortrait
    ? details.filter((entry) => entry.key !== 'MRP')
    : [];
  const mainDetails = largePortrait
    ? []
    : separatePrice ? details.filter((entry) => entry.key !== 'MRP') : details;
  const price = largePortrait || separatePrice ? details.find((entry) => entry.key === 'MRP') : undefined;
  const address = entries.find((entry) => entry.key === 'Address');
  const contactEntries = entries.filter((entry) => ['Email', 'Website', 'Helpline'].includes(entry.key));
  const identifierMarkup = identifiers.map(({ key, value }) =>
    `<div class="product-identifier"><span class="k">${esc(key)}:</span><span class="v">${esc(value)}</span></div>`
  ).join('');
  const detailMarkup = mainDetails.map(({ key, value }) =>
    `<div class="product-detail${key === 'Product Name' ? ' product-name' : ''}${key === 'QR ID' ? ' product-qr-id' : ''}${key === 'MRP' ? ' product-price-detail' : ''}${key === 'Item Code' ? ' product-item-code' : ''}"><span class="k">${esc(key)}:</span> <span class="v">${esc(value)}</span></div>`
  ).join('');
  const priceMarkup = price
    ? `<div class="product-price"><span class="k">${esc(price.key)}</span><span class="v">${esc(price.value)}</span></div>`
    : '';
  const contactMarkup = contactEntries.map(({ key, value }) =>
    `<span class="product-contact"><strong>${esc(key)}:</strong> ${esc(value)}</span>`
  ).join('');
  const note = label.footer ? `<div class="product-note">${esc(label.footer)}</div>` : '';
  const showHeader = !compact && (!largeProduct || showCompanyHeader);

  return `<div class="product-label">
    ${showHeader ? `<header class="product-header">${esc(company?.value || 'Product Information')}</header><div class="double-rule"></div>` : ''}
    ${productName ? `<div class="product-name-box">${compact || largeProduct ? '' : '<span class="k">Product Name:</span>'}<span class="v">${esc(productName.value)}</span></div>` : ''}
    ${largePortrait && identifierMarkup ? `<div class="product-identifiers">${identifierMarkup}</div>` : ''}
    <div class="product-main">
      <div class="product-qr">${qrMarkup}</div>
      ${largePortrait ? '' : `<div class="product-details">${detailMarkup}</div>`}
    </div>
    ${largePortrait || separatePrice ? priceMarkup : ''}
    ${compact ? '<div class="compact-footer-divider"></div>' : '<div class="double-rule footer-divider"></div>'}
    <footer class="product-footer">
      ${company ? `<span class="product-contact"><strong>Manufactured By:</strong> ${esc(company.value)}</span>` : ''}
      ${!compact && address ? `<div class="product-address"><strong>Address:</strong> ${esc(address.value)}</div>` : ''}
      <div class="product-contacts">${contactMarkup}</div>
      ${note}
    </footer>
  </div>`;
}

export function buildLabelsHtml(
  labels: PrintableLabel[],
  paper: LabelPaper,
  template: LabelTemplate = 'bold-grid',
  compactOptions: CompactLabelOptions = DEFAULT_COMPACT_LABEL_OPTIONS,
  previewUnrotated = false
): string {
  const { width, height } = paper;
  const pageWidth = paper.columns === 2 ? paper.rollWidth : width;
  const isCompactSquare = width === 50 && height === 50;
  const isLargePortrait = width === 100 && height === 150;
  const isSmallPortrait = width === 70 && height === 100;
  const isProductLabel = width === 100 && (height === 70 || height === 75 || height === 100);
  const rotateDesign = isLargePortrait
    ? !previewUnrotated
    : paper.rotate && (isProductLabel || isSmallPortrait);
  const isLargeProduct = (width === 100 && (height === 70 || height === 75 || height === 100)) ||
    (isLargePortrait && rotateDesign) ||
    (isSmallPortrait && rotateDesign);
  const isShortHeight = (width === 100 && (height === 70 || height === 75)) ||
    (isSmallPortrait && rotateDesign);
  const printLabelHeight = height;
  const isStructuredProductLabel = isProductLabel || isLargePortrait || isSmallPortrait;
  const isLandscape = width > height;
  const rotatedBoxWidth = height;
  const rotatedBoxHeight = width;
  const padding = isCompactSquare ? 1 : isStructuredProductLabel ? 1.5 : 2;
  const padX = padding;
  const padY = padding;
  const gap = isCompactSquare ? 1 : 2;
  const qr = isCompactSquare ? 13 : isLargeProduct ? 28 : isLargePortrait ? 44 : isProductLabel ? 28 : width === 100 ? 25 : 18;
  const infoH = isLandscape ? height - 2 * padY : height - 2 * padY - qr - gap;
  const startFont = startFontFor(width, height);
  const { spacingMm, fontScale } = normalizeCompactLabelOptions(compactOptions);

  const labelMarkup = labels
    .map((l) => {
      const svg = renderToStaticMarkup(
        <QRCodeSVG value={l.qrValue} size={256} level="M" includeMargin={true} />
      );
      if (isStructuredProductLabel || isCompactSquare) {
        const portraitLayout = (isLargePortrait || isSmallPortrait) && !rotateDesign;
        const productLabel = renderProductLabel(l, `<div class="qr">${svg}</div>`, isCompactSquare, portraitLayout, isLargeProduct, isLargePortrait && rotateDesign, isLargePortrait && rotateDesign);
        const contents = rotateDesign
          ? `<div class="rotated-content product-rotated-content">${productLabel}</div>`
          : productLabel;
        return `<section class="label product-label-section${isCompactSquare ? ` compact-product template-${template}` : ''}${isLargeProduct ? ' large-product' : ''}${isShortHeight ? ' short-height' : ''}${portraitLayout ? ` large-portrait${isSmallPortrait ? ' small-portrait' : ''}` : ''}${isLargePortrait && rotateDesign ? ' rotated-professional' : ''}${rotateDesign ? ' rotated-label' : ''}">${contents}</section>`;
      }
      const rowMarkup = l.rows
        .map(([k, v, pairedKey, pairedValue]) => {
          const row = `<div class="row"><span class="k">${esc(k)}:</span> <span class="v">${esc(v)}</span></div>`;
          const pairedRow = pairedKey && pairedValue !== undefined
            ? `<div class="row"><span class="k">${esc(pairedKey)}:</span> <span class="v">${esc(pairedValue)}</span></div>`
            : '';
          return row + pairedRow;
        });
      const rows = rowMarkup.join('');
      const footer = l.footer ? `<div class="foot">${esc(l.footer)}</div>` : '';
      const labelContent = `<div class="qr">${svg}</div><div class="info">${rows}${footer}</div>`;
      const contents = rotateDesign
        ? `<div class="rotated-content">${labelContent}</div>`
        : labelContent;
      return `<section class="label${isCompactSquare ? ' compact-square' : ''}${isLargeProduct ? ' large-square' : ''}${isLargePortrait ? ' large-portrait' : ''}${rotateDesign ? ' rotated-label' : ''}">${contents}</section>`;
    });
  const rows: string[] = [];
  for (let index = 0; index < labels.length; index += paper.columns) {
    rows.push(`<div class="label-row">${labelMarkup.slice(index, index + paper.columns).join('')}</div>`);
  }

  const compactRowCount = Math.ceil(labels.length / 2);
  const compactSheetHeight = Math.max(1, compactRowCount) * height;
  const compactBody = isCompactSquare
    ? (paper.columns === 2
      ? `<div class="print-small-sheet">${labelMarkup.join('')}</div>`
      : `<div class="print-single-sheet">${labelMarkup.join('')}</div>`)
    : rows.join('');
  const printPageHeight = width === 100 && height === 100
    ? 65
    : isCompactSquare
      ? (paper.columns === 2 ? compactSheetHeight : height)
      : printLabelHeight;
  const printPageWidth = isCompactSquare && paper.columns === 1 ? width : pageWidth;

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title><style>
    :root { --compact-label-spacing:${spacingMm}mm; --compact-label-font-scale:${fontScale}; }
    @page {
      size: ${printPageWidth}mm ${printPageHeight}mm;
      margin: 0;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .label-row {
      width: ${width === 100 && height === 100 ? 100 : pageWidth}mm;
      height: ${width === 100 && height === 100 ? 65 : printLabelHeight}mm;
      display:flex; flex-flow:row nowrap; gap: ${COMPACT_LABEL_GAP_MM}mm;
      justify-content: ${paper.columns === 2 ? 'center' : 'start'}; overflow:hidden;
      page-break-after: always; break-after: page; page-break-inside: avoid; break-inside: avoid;
    }
    .label-row:last-child { page-break-after: auto; break-after: auto; }
    ${isCompactSquare ? `
    .print-small-sheet {
      display:grid; direction:ltr; grid-template-columns:repeat(2, ${width}mm);
      grid-auto-rows:${height}mm; column-gap:${COMPACT_LABEL_GAP_MM}mm; row-gap:0;
      justify-content:center; align-content:start;
      width:${pageWidth}mm; height:${compactSheetHeight}mm; overflow:hidden;
      break-inside:avoid; page-break-inside:avoid;
    }
    .print-single-sheet { display:block; width:${width}mm; }
    .print-single-sheet .label { break-after:page; page-break-after:always; }
    .print-single-sheet .label:last-child { break-after:auto; page-break-after:auto; }
    .compact-square { border: 0; box-sizing: border-box; }
    ` : ''}
    .label {
      position: relative;
      width: ${width === 100 && height === 100 ? 100 : width}mm;
      height: ${width === 100 && height === 100 ? 65 : printLabelHeight}mm;
      padding: ${padY}mm ${padX}mm;
      flex: 0 0 ${width}mm;
      display: flex; flex-direction: ${isLandscape ? 'row' : 'column'}; align-items: flex-start; gap: ${gap}mm;
      overflow: hidden; font-family: Arial, Helvetica, sans-serif; color: #000;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .rotated-label { display:block; padding:0; }
    .rotated-content {
      position:absolute; top:50%; left:50%; width:${rotatedBoxWidth}mm; height:${rotatedBoxHeight}mm;
      padding:${padY}mm ${padX}mm; overflow:hidden; display:flex; flex-direction:row;
      align-items:center; gap:${gap}mm; transform:translate(-50%,-50%) rotate(90deg);
      transform-origin:center;
    }
    .rotated-content .info { width:auto; height:auto; flex:1; }
    .rotated-label .product-main { gap:1mm; }
    .rotated-label .product-qr { flex-basis:42mm; width:42mm; height:42mm; }
    .product-label-section { display:block; padding:0; border:.2mm solid #888; }
    .product-label {
      width:100%; height:100%; min-height:0; display:flex; flex-direction:column; gap:.5mm;
      padding:.8mm; overflow:hidden; font-family:Arial, Helvetica, sans-serif; font-weight:700;
    }
    .product-header {
      text-align: center;
      flex:0 0 auto; padding:0;
      font-size:15px; line-height:1.05; font-weight:900; letter-spacing:.15px;
      text-transform:uppercase; overflow:hidden; white-space:nowrap; text-overflow:ellipsis;
    }
    .double-rule { flex:0 0 .7mm; height:.7mm; width:100%; border-top:.25mm solid #111; border-bottom:.25mm solid #111; }
    .product-name-box {
      flex:0 0 auto; display:flex; align-items:center; justify-content:space-between; gap:1mm;
      min-height:5mm; padding:.7mm 1mm; border:.25mm solid #111; font-size:9px; line-height:1.05;
      font-weight:900; overflow:hidden;
    }
    .product-name-box .k { flex:0 0 auto; }
    .product-name-box .v { min-width:0; text-align:right; overflow-wrap:anywhere; }
    .product-main { min-height:0; flex:1 1 auto; display:flex; align-items:center; gap:2mm; overflow:hidden; }
    .product-qr { flex:0 0 ${qr}mm; width:${qr}mm; height:${qr}mm; }
    .product-qr svg { display:block; width:100%; height:100%; }
    .product-details {
      min-width:0; flex:1 1 auto; height:auto; align-self:center; display:flex; flex-direction:column; justify-content:flex-start;
      gap:.4mm; overflow:hidden; font-size:10px; line-height:1.12; font-weight:800;
    }
    .product-detail { margin:0; overflow-wrap:anywhere; font-weight:800; }
    .product-qr-id { font-weight:900; }
    .product-footer {
      flex:0 0 auto; padding-top:0;
      overflow:hidden; font-size:9px; line-height:1; font-weight:800;
    }
    .product-address { margin-top:0; overflow-wrap:anywhere; }
    .product-contacts { display:flex; flex-wrap:wrap; column-gap:1mm; row-gap:0; }
    .product-contact { overflow-wrap:anywhere; }
    .product-note { margin-top:0; font-weight:900; }
    .product-label .k, .product-label .v, .product-contact, .product-address { font-weight:800; }
    .compact-product .product-label {
      justify-content:center; gap:var(--compact-label-spacing); padding:1mm;
    }
    .compact-product { border:0; }
    .compact-product .product-name-box {
      display:flex; flex-direction:column; align-items:flex-start;
      width:100%; min-height:0; padding:0; border:0; gap:var(--compact-label-spacing);
      line-height:1.08; font-weight:900; overflow:visible;
    }
    .compact-product .product-name-box .k {
      font-size:calc(5.5pt * var(--compact-label-font-scale) + 1px); line-height:1; white-space:nowrap;
      letter-spacing:.15px; text-transform:uppercase;
    }
    .compact-product .product-name-box .v {
      display:block; width:100%; min-width:0; text-align:left; overflow-wrap:anywhere;
      font-size:calc(8.25pt * var(--compact-label-font-scale) + 1px); line-height:1.05; font-weight:900;
    }
    .compact-product .product-main {
      min-height:0; flex:0 1 auto; display:flex; align-items:center; gap:.2mm; overflow:hidden;
    }
    .compact-footer-divider { flex:0 0 .2mm; height:.2mm; width:100%; border-top:.2mm solid #111; }
    .compact-product .product-qr { flex-basis:13mm; width:13mm; height:13mm; }
    .compact-product .product-qr svg { shape-rendering:crispEdges; }
    .compact-product .product-qr .qr, .compact-product .product-qr .qr svg { width:100%; height:100%; }
    .compact-product .product-details {
      min-width:0; flex:1 1 0; align-self:center; justify-content:flex-start;
      gap:0; font-size:calc(7pt * var(--compact-label-font-scale) + 1px); line-height:1; font-weight:800;
    }
    .compact-product .product-detail { min-width:0; max-width:100%; overflow-wrap:anywhere; }
    .compact-product .product-footer { font-size:calc(5.7pt * var(--compact-label-font-scale) + 1px); line-height:1.15; font-weight:800; }
    .compact-product .product-detail { font-weight:800; }
    .compact-product .product-detail .k { font-weight:900; }
    .compact-product .product-detail .v { font-weight:800; }
    .compact-product .product-address, .compact-product .product-contact { font-weight:800; }
    .compact-product .product-note { font-weight:900; }
    .compact-product.template-split-info .product-main { flex-direction:row-reverse; }
    .compact-product.template-split-info .product-qr { flex-basis:13mm; width:13mm; height:13mm; }
    .compact-product.template-large-type .product-qr { flex-basis:13mm; width:13mm; height:13mm; }
    .compact-product.template-large-type .product-details { font-size:calc(7.5pt * var(--compact-label-font-scale) + 1px); line-height:1; }
    .compact-product.template-large-type .product-footer { font-size:calc(5.9pt * var(--compact-label-font-scale) + 1px); }
    .compact-product .product-address { margin-top:0; }
    .compact-product .product-contacts {
      column-gap:var(--compact-label-spacing); row-gap:calc(var(--compact-label-spacing) + .2mm);
    }
    .large-product .product-label { gap:.25mm; padding:1.5mm; }
    .large-product .product-header { font-size:18px; }
    .large-product .product-name-box { min-height:8mm; justify-content:center; font-size:18px; text-align:center; }
    .large-product .product-name-box .v { text-align:center; }
    .large-product .product-main { align-items:flex-start; max-height:35mm; gap:0; }
    .large-product .product-qr { flex-basis:40mm; width:40mm; height:40mm; }
    .large-product .product-details { align-self:baseline; font-size:14px; line-height:1.15; }
    .large-product .product-footer { font-size:12px; line-height:1.15; }
    .large-product.short-height .product-main { max-height:none; align-items:stretch; }
    .large-product.short-height .product-qr { flex-basis:30mm; width:30mm; height:30mm; }
    .large-product.short-height .product-details { font-size:12px; line-height:1.1; }
    .large-product.short-height .footer-divider { margin:2px 0; }
    .large-product.short-height .product-footer { font-size:12px; line-height:1.1; }
    .rotated-professional .product-label {
      gap:1.5mm; padding:3mm; border:.45mm solid #111; border-radius:1.5mm;
    }
    .rotated-professional .product-header {
      padding:0 0 .5mm; font-size:16px; line-height:1.1; letter-spacing:.5px;
    }
    .rotated-professional .product-name-box {
      display:flex; min-height:8mm; justify-content:center; padding:1mm;
      border:.3mm solid #222; text-align:center; font-size:18px; overflow-wrap:anywhere;
    }
    .rotated-professional .product-name-box .v {
      display:block; text-align:center; font-size:18px; line-height:1.05; font-weight:900;
    }
    .rotated-professional .product-main {
      flex:1 1 auto; min-height:0; align-items:center; justify-content:center;
      max-height:none; gap:3mm; padding:1mm 0;
    }
    .rotated-professional .product-qr {
      flex:0 0 44mm; width:44mm; height:44mm; align-self:center;
      display:flex; align-items:center; justify-content:center;
    }
    .rotated-professional .product-qr .qr,
    .rotated-professional .product-qr .qr svg {
      display:block; width:100%; height:100%; margin:0;
    }
    .rotated-professional .product-details {
      align-self:stretch; display:grid; grid-template-columns:repeat(2,minmax(0,1fr));
      align-content:center; justify-content:stretch; gap:0; font-size:14px; line-height:1.15;
    }
    .rotated-professional .product-detail {
      display:grid; grid-template-columns:18mm minmax(0,1fr); align-items:baseline;
      gap:1mm; padding:1.2mm 1.5mm 1.2mm 0; border-bottom:.25mm solid #777;
      white-space:nowrap; overflow:hidden;
    }
    .rotated-professional .product-detail:nth-child(even) {
      padding-right:0; padding-left:1.5mm; border-left:.25mm solid #777;
    }
    .rotated-professional .product-detail .k,
    .rotated-professional .product-detail .v {
      min-width:0; overflow:hidden; text-overflow:clip; white-space:nowrap;
    }
    .rotated-professional .product-price {
      flex:0 0 auto; display:flex; align-items:center; justify-content:space-between;
      padding:1.5mm 3mm; border:.35mm solid #111; border-radius:1mm;
      font-size:16px; line-height:1.1; font-weight:900;
    }
    .rotated-professional .product-price .k {
      font-size:14px; font-weight:900; letter-spacing:.3px; text-transform:uppercase;
    }
    .rotated-professional .product-price .v { font-size:22px; font-weight:900; }
    .rotated-professional .product-footer {
      padding:1.5mm 0 0; border:0; font-size:12px; line-height:1.25;
    }
    .short-height .product-details { gap:.15mm; }
    .short-height .product-footer { display:flex; flex-direction:column; gap:.6mm; }
    .short-height .product-address { margin-top:0; }
    .short-height .product-contacts { column-gap:1.5mm; row-gap:.4mm; }
    .large-product.short-height .product-details {
      align-self:stretch; justify-content:space-between;
    }
    .short-height .product-detail {
      display:grid; grid-template-columns:18mm minmax(0,1fr); gap:1mm; align-items:baseline;
      padding:.3mm 0; border:0; border-bottom:.2mm solid #777; white-space:nowrap;
    }
    .short-height .product-detail .k, .short-height .product-detail .v {
      min-width:0; overflow:hidden; white-space:nowrap;
    }
    .short-height .product-price-detail {
      display:grid; margin:0; padding:.3mm 0; border:0; border-bottom:.2mm solid #777; border-radius:0;
      font-size:14px;
    }
    .short-height .product-price-detail .k { font-size:11px; }
    .short-height .product-price-detail .v { font-size:14px; font-weight:900; }
    .large-portrait { border:.45mm solid #111; border-radius:1.5mm; }
    .large-portrait .product-label { gap:1.5mm; padding:3mm; }
    .large-portrait .product-header {
      padding:0 0 1.2mm; border:0; border-bottom:.3mm solid #222; border-radius:0;
      font-size:11px; letter-spacing:.6px; text-align:center;
    }
    .large-portrait .product-header::before { display:none; }
    .large-portrait .double-rule { display:none; }
    .large-portrait .product-name-box {
      display:block; min-height:0; padding:0 0 1mm; border:0; border-bottom:.3mm solid #222; overflow-wrap:anywhere;
    }
    .large-portrait .product-name-box .k { display:none; }
    .large-portrait .product-name-box .v {
      display:block; text-align:left; font-size:22px; line-height:1.05; font-weight:900;
      letter-spacing:-.25px;
    }
    .large-portrait .product-identifiers {
      display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:1.5mm 4mm;
      padding:0; border:0;
    }
    .large-portrait .product-identifier {
      display:flex; flex-direction:row; align-items:baseline; gap:1mm; min-width:0;
      padding:0 0 1mm; border:0; border-bottom:.2mm solid #555;
    }
    .large-portrait .product-identifier .k {
      flex:0 0 auto; font-size:11px; line-height:1.1; font-weight:900; white-space:nowrap;
    }
    .large-portrait .product-identifier .v {
      min-width:0; font-size:13px; line-height:1.1; font-weight:900; overflow-wrap:anywhere;
    }
    .large-portrait .product-main {
      flex:1 1 auto; min-height:0; align-items:center; justify-content:center; padding:1mm 0;
    }
    .large-portrait .product-qr {
      flex:0 0 48mm; width:48mm; height:48mm; align-self:center;
      display:flex; flex-direction:column; align-items:center; gap:1mm;
      padding:0; border:0; border-radius:0;
    }
    .large-portrait .product-qr .qr {
      flex:1 1 auto; width:100%; height:auto; min-height:0; margin:0;
    }
    .large-portrait .product-qr .qr svg { width:100%; height:100%; }
    .large-portrait .product-qr::after {
      display:none; content:none;
    }
    .large-portrait .product-details {
      align-self:stretch; justify-content:space-between; gap:0;
      font-size:12.5px; line-height:1.15;
    }
    .large-portrait .product-price {
      display:flex; align-items:center; justify-content:space-between;
      padding:1.5mm 3mm; border:.3mm solid #222; border-radius:1mm;
      font-size:12px; line-height:1.1; font-weight:800;
    }
    .large-portrait .product-price .k {
      font-size:12px; font-weight:900; letter-spacing:.3px; text-transform:uppercase;
    }
    .large-portrait .product-price .v { font-size:18px; font-weight:900; }
    .large-portrait .product-detail {
      display:grid; grid-template-columns:12mm minmax(0,1fr); align-items:baseline;
      gap:1mm; padding:1mm 0; border:0; font-size:inherit;
    }
    .large-portrait .product-detail .k {
      font-size:9px; line-height:1.1; font-weight:800; letter-spacing:.2px;
      text-transform:uppercase;
    }
    .large-portrait .product-detail .v {
      min-width:0; line-height:1.15; font-weight:800;
    }
    .large-portrait .product-footer {
      padding:1.5mm 0 0; border:0; border-top:.3mm solid #222; border-radius:0;
      font-size:12px; line-height:1.25;
    }
    .large-portrait .product-address { margin-top:1.5mm; }
    .large-portrait .product-contacts { column-gap:2mm; row-gap:1.2mm; }
    .large-portrait .product-note { margin-top:1.5mm; font-size:10px; }
    .small-portrait .product-label { gap:.8mm; padding:2mm; }
    .small-portrait .product-header { display:none; }
    .small-portrait .product-name-box { padding:0 0 .6mm; }
    .small-portrait .product-name-box .v { font-size:16px; }
    .small-portrait .product-identifiers { gap:.6mm 1.5mm; }
    .small-portrait .product-identifier { gap:.6mm; padding-bottom:.5mm; }
    .small-portrait .product-identifier .k { font-size:8.5px; }
    .small-portrait .product-identifier .v { font-size:10px; }
    .small-portrait .product-main { flex:0 0 32mm; padding:0; }
    .small-portrait .product-qr { flex:0 0 32mm; width:32mm; height:32mm; }
    .small-portrait .product-price { padding:.8mm 2mm; font-size:10px; }
    .small-portrait .product-price .k { font-size:10px; }
    .small-portrait .product-price .v { font-size:15px; }
    .small-portrait .product-footer { padding-top:.8mm; font-size:8px; line-height:1.1; }
    .small-portrait .product-address,
    .small-portrait .product-note { margin-top:.5mm; }
    .small-portrait .product-contacts { column-gap:1mm; row-gap:.5mm; }
    .product-rotated-content {
      width:${rotatedBoxWidth}mm; height:${rotatedBoxHeight}mm; display:block; padding:0;
    }
    .compact-square .qr { margin:.3mm 0; }
    .compact-square .info { font-size:6.67px; line-height:1; }
    .large-square .qr { margin:1mm 0; }
    .large-square .info { font-size:11.5px; line-height:1.1; }
    .large-portrait .qr { margin:2mm auto; }
    .large-portrait .info { font-size:14px; line-height:1.2; }
    .large-portrait .row { margin-bottom:1.2mm; }
    .qr { flex: 0 0 auto; width: ${qr}mm; height: ${qr}mm; }
    .qr svg { width: ${qr}mm; height: ${qr}mm; display: block; }
    .info {
      flex: 1 1 auto; min-width: 0; width: 100%; height: ${infoH}mm; overflow: hidden;
      line-height: 1.08; font-size: ${startFont}px;
    }
    .row { margin: 0 0 .4mm 0; overflow-wrap: anywhere; }
    .k { font-weight: 700; }
    .v { font-weight: 400; }
    .foot { margin-top: 1mm; padding-top: 0.8mm; border-top: 0.2mm solid #000; }
  </style></head><body>${compactBody}</body></html>`;

  return html;
}

export function fitLabelText(doc: Document, width: number, height: number): void {
  doc.querySelectorAll<HTMLElement>('.info, .product-details, .product-footer, .product-name-box').forEach((el) => {
    const baseSize = Number.parseFloat(doc.defaultView?.getComputedStyle(el).fontSize || '');
    let size = Number.isFinite(baseSize) ? baseSize : startFontFor(width, height);
    el.style.fontSize = `${size}px`;
    const isLargePortrait = el.closest('.large-portrait') !== null;
    const isLargeProduct = el.closest('.large-product') !== null;
    const minimumSize = isLargePortrait
      ? el.classList.contains('product-footer') ? 10.5 : 11
      : isLargeProduct && el.classList.contains('product-details')
        ? 12
      : isLargeProduct && el.classList.contains('product-footer')
        ? 10
      : width <= 50
        ? el.classList.contains('product-name-box') ? 9 : el.classList.contains('product-footer') ? 7.5 : 8
        : el.classList.contains('product-footer') ? 6 : 3;
    while (el.scrollHeight > el.clientHeight + 0.5 && size > minimumSize) {
      size -= 0.25;
      el.style.fontSize = `${size}px`;
    }
  });
}

export function printThermalLabels(
  labels: PrintableLabel[],
  paper: LabelPaper,
  template: LabelTemplate = 'bold-grid',
  compactOptions: CompactLabelOptions = DEFAULT_COMPACT_LABEL_OPTIONS
): void {
  if (labels.length === 0) return;
  if (
    paper.columns === 2 &&
    (paper.width * 2 + COMPACT_LABEL_GAP_MM > 108 ||
      paper.rollWidth < paper.width * 2 + COMPACT_LABEL_GAP_MM ||
      paper.rollWidth > 108)
  ) {
    window.alert(`Two-across printing needs a usable roll width from ${paper.width * 2 + COMPACT_LABEL_GAP_MM} mm to 108 mm.`);
    return;
  }
  const html = buildLabelsHtml(labels, paper, template, compactOptions);

  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) {
    window.alert('Your browser blocked the print window. Allow pop-ups for this app and try again.');
    return;
  }

  const doc = win.document;
  win.addEventListener('afterprint', () => win.close(), { once: true });
  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    fitLabelText(doc, paper.width, paper.height);
    win.focus();
    win.print();
  }, 150);
}