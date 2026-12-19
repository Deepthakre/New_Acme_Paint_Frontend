import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
import type { PrintableBarcode } from '../types';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const dashed = (c: string) => c.replace(/(.{4})(?=.)/g, '$1-');

/**
 * The public address of the painter site. Set VITE_PUBLIC_URL (e.g. https://app.acmepaints.com) so stickers
 * printed from a laptop/localhost still point to the real website.
 */
export function publicBaseUrl(): string {
  const configured = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.trim();
  return (configured || window.location.origin).replace(/\/+$/, '');
}
export const rewardUrl = (code: string) => `${publicBaseUrl()}/r/${code}`;
export const isLocalUrl = () => /localhost|127\.0\.0\.1|^http:\/\/192\.168\./.test(publicBaseUrl());

export const STICKER_TITLE = 'PAINTER REWARD COUPON';
export const STICKER_SCAN_TEXT = 'Please scan';

/** Size of one sticker, and the roll layout used on the TSC TTP-244 Pro (max print width 108 mm). */
export const STICKER_SIZE_MM = 50;
export const STICKER_GAP_MM = 2;
export const MAX_ROLL_WIDTH_MM = 108;

export interface StickerPaper {
  /** Stickers printed side by side on each roll row (1 or 2). */
  columns: 1 | 2;
  /** Usable roll width in mm. Only used for 2 across (102 to 108 mm). */
  rollWidth: number;
}

export const DEFAULT_STICKER_PAPER: StickerPaper = { columns: 2, rollWidth: 102 };
export const minRollWidth = (): number => STICKER_SIZE_MM * 2 + STICKER_GAP_MM; // 102 mm
export const isStickerPaperValid = (p: StickerPaper): boolean =>
  p.columns === 1 || (Number.isFinite(p.rollWidth) && p.rollWidth >= minRollWidth() && p.rollWidth <= MAX_ROLL_WIDTH_MM);

/** Markup of ONE 50 x 50 mm sticker. Used for printing and for the on-screen preview. */
export function stickerMarkup(c: PrintableBarcode): string {
  const svg = renderToStaticMarkup(<QRCodeSVG value={rewardUrl(c.code)} size={256} level="M" includeMargin />);
  return `<div class="s">
    <div class="h">${esc(STICKER_TITLE)}</div>
    <div class="qr">${svg}</div>
    <div class="t">${esc(STICKER_SCAN_TEXT)}</div>
  </div>`;
}

export const STICKER_CSS = `
  .s { position: relative; flex: 0 0 ${STICKER_SIZE_MM}mm; width: ${STICKER_SIZE_MM}mm; height: ${STICKER_SIZE_MM}mm; box-sizing: border-box; padding: 2.5mm 2mm; display: flex; flex-direction: column; align-items: center; justify-content: space-between; overflow: hidden; background: #fff; color: #000; font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .s .h { width: 100%; font-size: 3.1mm; font-weight: 800; letter-spacing: .05mm; text-align: center; line-height: 1; white-space: nowrap; }
  .s .qr svg { width: 35mm; height: 35mm; display: block; }
  .s .t { font-size: 3mm; font-style: italic; text-align: center; line-height: 1; }
`;

/** Preview markup: the first row of the roll exactly as it prints (1 or 2 stickers across). */
export function stickerRowPreview(codes: PrintableBarcode[], paper: StickerPaper): string {
  return `<div style="display:flex;gap:${STICKER_GAP_MM}mm;">${codes.slice(0, paper.columns).map(stickerMarkup).join('')}</div>`;
}

/**
 * Full print document. One roll ROW per page: page = (2 x 50 + 2 gap, up to 108 mm) wide x 50 mm tall,
 * the same way the Manufacturing page prints its 50 x 50 mm labels. With an odd number of stickers
 * the last row holds a single sticker in the left position.
 */
export function buildStickersHtml(codes: PrintableBarcode[], paper: StickerPaper): string {
  const pageWidth = paper.columns === 2 ? paper.rollWidth : STICKER_SIZE_MM;
  const usedWidth = paper.columns * STICKER_SIZE_MM + (paper.columns - 1) * STICKER_GAP_MM;
  const sideMargin = Math.max(0, (pageWidth - usedWidth) / 2);
  const rows: string[] = [];
  for (let i = 0; i < codes.length; i += paper.columns) {
    rows.push(`<div class="row">${codes.slice(i, i + paper.columns).map(stickerMarkup).join('')}</div>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>Reward stickers 50x50</title><style>
    @page { size: ${pageWidth}mm ${STICKER_SIZE_MM}mm; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: ${pageWidth}mm; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    ${STICKER_CSS}
    .row { width: ${pageWidth}mm; height: ${STICKER_SIZE_MM}mm; padding-left: ${sideMargin}mm; display: flex; flex-flow: row nowrap; justify-content: flex-start; gap: ${STICKER_GAP_MM}mm; overflow: hidden; page-break-after: always; break-after: page; page-break-inside: avoid; break-inside: avoid; }
    .row:last-child { page-break-after: auto; break-after: auto; }
  </style></head><body>${rows.join('')}</body></html>`;
}

/**
 * Prints the stickers row-wise for the TSC TTP-244 Pro. The plain codes exist only in memory here
 * (the server stores hashes only), so this is the moment to print.
 * In the print dialog choose the TSC driver, margins "None", scale 100%.
 */
export function printRewardStickers(codes: PrintableBarcode[], paper: StickerPaper = DEFAULT_STICKER_PAPER): void {
  if (!codes.length) return;
  if (!isStickerPaperValid(paper)) {
    window.alert(`Two-across printing needs a usable roll width from ${minRollWidth()} to ${MAX_ROLL_WIDTH_MM} mm.`);
    return;
  }
  const html = buildStickersHtml(codes, paper);

  // Same method as the Manufacturing page: a real print window honors the @page size (102 x 50 mm),
  // so both stickers of a row stay side by side on one label. A hidden iframe ignores it.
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
    win.focus();
    win.print();
  }, 400);
}

/** CSV for a print vendor: serial, size, code, url. */
export function barcodesCsv(codes: PrintableBarcode[]): string {
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return ['serial,size,code,url', ...codes.map((c) => [c.serial, c.size, c.code, rewardUrl(c.code)].map(q).join(','))].join('\n');
}

export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}