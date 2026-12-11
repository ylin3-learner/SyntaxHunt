// ============================================================
// analyticsExport — 全班分析匯出的純函式核心（零 UI / 零 SDK import）
// 把全展開區塊的量測高度規劃成分頁，並組裝多頁 PDF 位元組。
// DOM 量測、html2canvas 截圖與下載屬 infra 層（analyticsCapture.ts）。
// ============================================================

export interface ExportSection {
  id: string;
  order: number;
  heightPx: number;
  /** 學生區塊：PDF 分頁禁止跨頁截斷，整塊移至下一頁 */
  keepTogether?: boolean;
}

export interface PagePlan {
  sectionIds: string[];
  heightPx: number;
  overflow: boolean;
}

export interface PdfPageImage {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
}

export interface PdfBuildOptions {
  pageWidthPt?: number;
  pageHeightPt?: number;
  marginPt?: number;
}

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

/** PNG 切片高度上限（CSS px，scale=2 後避免超出瀏覽器 canvas 上限） */
export const MAX_PNG_SLICE_PX = 4000;

/** PDF 單頁可用高換算回 CSS px（96dpi：1pt = 96/72 px） */
export function pdfUsableHeightPx(pageHeightPt: number, marginPt: number): number {
  return Math.max(1, Math.floor(((pageHeightPt - 2 * marginPt) * 96) / 72));
}

/**
 * 打包分頁：分頁點一律落在區塊邊界；
 * keepTogether 區塊放不下就整塊移下一頁；
 * 區塊本身高於整頁可用高則獨占一頁並標 overflow（組裝端等比縮放）。
 */
export function planExportPages(
  sections: ExportSection[],
  usableHeightPx: number,
): PagePlan[] {
  const ordered = [...sections].sort((a, b) => a.order - b.order);
  const pages: PagePlan[] = [];
  let current: PagePlan | null = null;
  const flush = () => {
    if (current && current.sectionIds.length > 0) pages.push(current);
    current = null;
  };
  for (const section of ordered) {
    const h = Math.max(0, section.heightPx);
    if (!current) {
      current = { sectionIds: [section.id], heightPx: h, overflow: h > usableHeightPx };
      continue;
    }
    if (current.heightPx + h <= usableHeightPx) {
      current.sectionIds.push(section.id);
      current.heightPx += h;
    } else {
      flush();
      current = { sectionIds: [section.id], heightPx: h, overflow: h > usableHeightPx };
    }
  }
  flush();
  return pages;
}

/** PNG 切片規劃（僅高度數學，實際裁切在 infra 層） */
export function planPngSlices(
  totalHeightPx: number,
  maxSlicePx: number = MAX_PNG_SLICE_PX,
): Array<{ y: number; height: number }> {
  const max = Math.max(1, Math.floor(maxSlicePx));
  const total = Math.max(0, Math.floor(totalHeightPx));
  const slices: Array<{ y: number; height: number }> = [];
  for (let y = 0; y < total; y += max) {
    slices.push({ y, height: Math.min(max, total - y) });
  }
  return slices;
}

/** 由 dataUrl 抽出純 base64 */
export function jpegBase64FromDataUrl(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

/** 匯出檔名安全化 */
export function safeExportFileName(name: string): string {
  const cleaned = name.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '');
  return cleaned.length > 0 ? cleaned : 'export';
}

/**
 * 將多張 JPEG 圖塊（每頁一張）組裝成多頁 PDF。
 * 純圖片頁：中文已由截圖渲染進圖像，不需 CID 字型子集化。
 */
export function buildPdfFromJpegs(
  pages: PdfPageImage[],
  options: PdfBuildOptions = {},
): Uint8Array {
  const pageWidth = options.pageWidthPt ?? A4_WIDTH_PT;
  const pageHeight = options.pageHeightPt ?? A4_HEIGHT_PT;
  const margin = options.marginPt ?? 36;
  const usableW = pageWidth - 2 * margin;
  const usableH = pageHeight - 2 * margin;

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let byteLen = 0;
  const push = (data: Uint8Array) => {
    chunks.push(data);
    byteLen += data.byteLength;
  };
  const pushText = (text: string) => push(encoder.encode(text));
  const fmt = (n: number) => n.toFixed(2);

  type Prepared = { w: number; h: number; bytes: Uint8Array };
  const prepared: Prepared[] = pages.map((p) => {
    const bin = atob(jpegBase64FromDataUrl(p.dataUrl));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return { w: Math.max(1, p.widthPx), h: Math.max(1, p.heightPx), bytes };
  });

  // 物件：1=Catalog, 2=Pages，其後每頁 Page/Content/Image 三物件
  const firstPageObj = 3;
  const pageCount = prepared.length;
  const totalObjects = 2 + pageCount * 3;

  // binary marker 含高位元組，TextEncoder 會以 UTF-8 多位元組編碼，僅影響註解行，不影響結構
  pushText('%PDF-1.4\n');

  const beginObject = (num: number) => {
    offsets[num] = byteLen;
    pushText(`${num} 0 obj\n`);
  };

  beginObject(1);
  pushText('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const kids = prepared.map((_, i) => `${firstPageObj + i * 3} 0 R`).join(' ');
  beginObject(2);
  pushText(`<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>\nendobj\n`);

  prepared.forEach((page, i) => {
    const pageObj = firstPageObj + i * 3;
    const contentObj = pageObj + 1;
    const imageObj = pageObj + 2;
    // 等比縮放塞入可用區：短頁置頂不拉伸，overflow 頁等比縮小
    const scale = Math.min(usableW / page.w, usableH / page.h);
    const drawW = page.w * scale;
    const drawH = page.h * scale;
    const x = margin;
    const y = pageHeight - margin - drawH;

    beginObject(pageObj);
    pushText(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageWidth)} ${fmt(pageHeight)}] `
      + `/Resources << /XObject << /Im${i} ${imageObj} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`,
    );

    const content = `q\n${fmt(drawW)} 0 0 ${fmt(drawH)} ${fmt(x)} ${fmt(y)} cm\n/Im${i} Do\nQ\n`;
    beginObject(contentObj);
    pushText(`<< /Length ${encoder.encode(content).byteLength} >>\nstream\n${content}endstream\nendobj\n`);

    beginObject(imageObj);
    pushText(
      `<< /Type /XObject /Subtype /Image /Width ${page.w} /Height ${page.h} `
      + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.byteLength} >>\nstream\n`,
    );
    push(page.bytes);
    pushText('\nendstream\nendobj\n');
  });

  const xrefStart = byteLen;
  pushText(`xref\n0 ${totalObjects + 1}\n`);
  pushText('0000000000 65535 f \n');
  for (let num = 1; num <= totalObjects; num += 1) {
    pushText(`${String(offsets[num] ?? 0).padStart(10, '0')} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const out = new Uint8Array(byteLen);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}
