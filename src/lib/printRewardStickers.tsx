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
  /** Rotates the content of each sticker (clockwise degrees) inside its 50 x 50 mm box. The row itself always stays horizontal. */
  rotate: 0 | 90 | 270;
}

export const DEFAULT_STICKER_PAPER: StickerPaper = { columns: 2, rollWidth: 102, rotate: 0 };

/** Width of one unrotated roll row in mm. */
export const rowWidthMm = (p: StickerPaper): number => (p.columns === 2 ? p.rollWidth : STICKER_SIZE_MM);
/**
 * Print page size [width, height] in mm. The row (roll width x 50 mm) is rotated 90deg, so the page is the
 * rotated footprint: 50 mm wide x roll width tall (50 x 102 mm). One rotated row fills exactly one page.
 */
export const pageSizeMm = (p: StickerPaper): [number, number] => [STICKER_SIZE_MM, rowWidthMm(p)];
export const minRollWidth = (): number => STICKER_SIZE_MM * 2 + STICKER_GAP_MM; // 102 mm
export const isStickerPaperValid = (p: StickerPaper): boolean =>
  p.columns === 1 || (Number.isFinite(p.rollWidth) && p.rollWidth >= minRollWidth() && p.rollWidth <= MAX_ROLL_WIDTH_MM);

/** Markup of ONE 50 x 50 mm sticker. Used for printing and for the on-screen preview. */
export function stickerMarkup(c: PrintableBarcode, rotate: 0 | 90 | 270 = 0): string {
  const svg = renderToStaticMarkup(<QRCodeSVG value={rewardUrl(c.code)} size={256} level="M" includeMargin />);
  // The 50 x 50 box is square, so turning it about its centre keeps its place in the row.
  const upright = rotate ? ` style="transform:rotate(${rotate}deg);transform-origin:50% 50%;"` : '';
  return `<div class="s"${upright}>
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

/**
 * Style of the .row-wrap div (the PARENT of .label-row). It carries the width and the 90deg rotation.
 * It sits inside a .page box that is exactly the rotated footprint (50 x 102 mm), centred, so after the
 * rotation the row fills the page completely: no half-empty page, no skipped row.
 */
export function rowWrapStyle(paper: StickerPaper): string {
  return `position:absolute;left:50%;top:50%;width:${rowWidthMm(paper)}mm;height:${STICKER_SIZE_MM}mm;transform:translate(-50%,-50%) rotate(90deg);transform-origin:center;`;
}

/** One roll row (1 or 2 stickers). Plain flex row, no width or rotation here: the parent div has those. */
function rowMarkup(chunk: PrintableBarcode[], paper: StickerPaper): string {
  const R = rowWidthMm(paper);
  const used = paper.columns * STICKER_SIZE_MM + (paper.columns - 1) * STICKER_GAP_MM;
  const side = Math.max(0, (R - used) / 2);
  return `<div class="label-row" style="width:100%;height:${STICKER_SIZE_MM}mm;padding-left:${side}mm;display:flex;flex-flow:row nowrap;justify-content:flex-start;align-items:flex-start;gap:${STICKER_GAP_MM}mm;overflow:hidden;">${chunk.map((c) => stickerMarkup(c, paper.rotate)).join('')}</div>`;
}

/** Preview: the first roll row, to be placed inside the rotated parent div (see rowWrapStyle). */
export function stickerRowPreview(codes: PrintableBarcode[], paper: StickerPaper): string {
  return rowMarkup(codes.slice(0, paper.columns), paper);
}

/**
 * Full print document, built like the Manufacturing page's label sheet: @page = one roll row
 * (50 mm x roll width, i.e. one rotated row), one .page per row. With an odd number of stickers the last row holds one
 * sticker in the left position.
 */
export function buildStickersHtml(codes: PrintableBarcode[], paper: StickerPaper): string {
  const [pw, ph] = pageSizeMm(paper);
  const rows: string[] = [];
  for (let i = 0; i < codes.length; i += paper.columns) rows.push(`<div class="page"><div class="row-wrap" style="${rowWrapStyle(paper)}">${rowMarkup(codes.slice(i, i + paper.columns), paper)}</div></div>`);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Reward stickers 50x50</title><style>
    @page { size: ${pw}mm ${ph}mm; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    ${STICKER_CSS}
    .page { position: relative; width: ${pw}mm; height: ${ph - 0.1}mm; overflow: hidden; page-break-after: always; break-after: page; page-break-inside: avoid; break-inside: avoid; }
    .page:last-child { page-break-after: auto; break-after: auto; }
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
  }, 150);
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