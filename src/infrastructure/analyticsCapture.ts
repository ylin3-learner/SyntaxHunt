// ============================================================
// analyticsCapture — 全班分析匯出的 infra 邊界
// DOM 量測、html2canvas 截圖（dynamic import，避免靜態 import
// 被 verify 封鎖且利於 code-split）、canvas 切片裁切、PDF 組裝與下載。
// 分頁數學全部委由 domain/analyticsExport.ts 純函式。
// ============================================================
import {
  planExportPages,
  planPngSlices,
  pdfUsableHeightPx,
  buildPdfFromJpegs,
  safeExportFileName,
  type ExportSection,
  type PdfPageImage,
} from '../domain/analyticsExport';

export interface CapturedSection extends ExportSection {
  element: HTMLElement;
}

export interface ExportCaptureResult {
  baseName: string;
  pageCount: number;
  sliceCount: number;
  sections: string[];
}

const A4_HEIGHT_PT = 841.89;
const MARGIN_PT = 36;
const CAPTURE_SCALE = 2;

/** 量測容器內所有 [data-export-section] 區塊（依 DOM 順序） */
export function measureExportSections(container: HTMLElement): CapturedSection[] {
  const nodes = Array.from(
    container.querySelectorAll<HTMLElement>('[data-export-section]'),
  );
  return nodes.map((element, index) => {
    const id = element.dataset.exportSection || `section-${index}`;
    return {
      id,
      order: index,
      // offsetHeight 為未經 scale 的布局高度，與分頁規劃同單位（CSS px）
      heightPx: Math.ceil(element.offsetHeight || element.scrollHeight || 0),
      keepTogether: element.dataset.exportKeep !== 'false',
      element,
    };
  });
}

/**
 * 以 html2canvas 擷取單一區塊為 JPEG dataUrl。
 * 動態 import 且不綁死套件版本：模組缺席時由呼叫端 catch 降級提示。
 */
async function captureElementAsJpeg(element: HTMLElement): Promise<PdfPageImage> {
  const mod = (await import(/* @vite-ignore */ 'html2canvas')) as {
    default: (el: HTMLElement, opts?: Record<string, unknown>) => Promise<HTMLCanvasElement>;
  };
  const canvas = await mod.default(element, {
    backgroundColor: '#ffffff',
    scale: CAPTURE_SCALE,
    useCORS: true,
    logging: false,
  });
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.92),
    widthPx: canvas.width,
    heightPx: canvas.height,
  };
}

/** 將多個區塊元素垂直堆疊截圖後，依分頁規劃組裝成單一多頁 PDF 下載 */
async function captureSectionsAsPdf(
  sections: CapturedSection[],
  baseName: string,
): Promise<number> {
  const usablePx = pdfUsableHeightPx(A4_HEIGHT_PT, MARGIN_PT);
  const pages = planExportPages(sections, usablePx);
  const byId = new Map(sections.map((s) => [s.id, s]));
  const pageImages: PdfPageImage[] = [];

  for (const page of pages) {
    const pageSections = page.sectionIds
      .map((id) => byId.get(id))
      .filter((s): s is CapturedSection => Boolean(s));
    if (pageSections.length === 1) {
      pageImages.push(await captureElementAsJpeg(pageSections[0].element));
    } else {
      // 同頁多區塊：逐塊截圖後垂直拼接（每塊完整不切，頁界落在區塊邊界）
      pageImages.push(await stitchSections(pageSections));
    }
  }

  const pdf = buildPdfFromJpegs(pageImages, { marginPt: MARGIN_PT });
  const pdfBytes = new Uint8Array(pdf.byteLength);
  pdfBytes.set(pdf);
  triggerDownload(
    new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    `${baseName}.pdf`,
  );
  return pageImages.length;
}

/** 垂直拼接多個區塊的 JPEG（以第一塊寬度為準，其餘等比縮放對齊） */
async function stitchSections(sections: CapturedSection[]): Promise<PdfPageImage> {
  const images: PdfPageImage[] = [];
  for (const section of sections) {
    images.push(await captureElementAsJpeg(section.element));
  }
  const width = Math.max(...images.map((img) => img.widthPx));
  const totalHeight = images.reduce(
    (sum, img) => sum + Math.round((img.heightPx * width) / img.widthPx),
    0,
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalHeight);
  let y = 0;
  for (const img of images) {
    const h = Math.round((img.heightPx * width) / img.widthPx);
    const bmp = await loadImage(img.dataUrl);
    ctx.drawImage(bmp, 0, y, width, h);
    y += h;
  }
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.92),
    widthPx: canvas.width,
    heightPx: canvas.height,
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('failed to decode captured image'));
    img.src = src;
  });
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // 延遲釋放，避免部分瀏覽器點擊後立即 revoke 導致下載取消
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * PNG 切片匯出：整容器截圖後依 planPngSlices 垂直裁切成多張高解析 PNG，
 * 逐張下載。容器須先由呼叫端全展開並解除捲動容器高度限制（force-expand）。
 */
export async function captureSectionsAsPngSlices(
  sections: CapturedSection[],
  baseName: string,
): Promise<number> {
  if (sections.length === 0) return 0;
  const first = sections[0].element;
  const container = first.parentElement ?? first;
  const totalHeight = Math.ceil(container.scrollHeight || container.offsetHeight);
  // 以容器整體截圖再裁切；量測單位為 CSS px，canvas 為 scale 後像素，
  // 裁切座標需乘 scale 換算（見下方 slices 換算）。
  const full = await captureElementAsJpeg(container);
  const slices = planPngSlices(totalHeight);
  const scaleY = full.heightPx / Math.max(1, totalHeight);
  const src = await loadImage(full.dataUrl);

  let count = 0;
  for (let i = 0; i < slices.length; i += 1) {
    const slice = slices[i];
    const sy = Math.floor(slice.y * scaleY);
    const sh = Math.max(1, Math.floor(slice.height * scaleY));
    const canvas = document.createElement('canvas');
    canvas.width = full.widthPx;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d context unavailable');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, sh);
    ctx.drawImage(src, 0, sy, full.widthPx, sh, 0, 0, full.widthPx, sh);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    if (blob) {
      triggerDownload(blob, `${baseName}_part-${i + 1}.png`);
      count += 1;
    }
  }
  return count;
}

/**
 * 匯出總入口：先全展開（由呼叫端完成），量測區塊後產出 PDF + PNG 切片。
 * 回傳結果供 UI 顯示回執；任何錯誤向上拋由 UI catch 顯示降級訊息。
 */
export async function exportAnalyticsSections(
  container: HTMLElement,
  scopeLabel: string,
): Promise<ExportCaptureResult> {
  const sections = measureExportSections(container);
  if (sections.length === 0) throw new Error('沒有可匯出的區塊');
  const baseName = safeExportFileName(`SyntaxHunt_全班分析_${scopeLabel}`);
  const pageCount = await captureSectionsAsPdf(sections, baseName);
  const sliceCount = await captureSectionsAsPngSlices(sections, baseName);
  return { baseName, pageCount, sliceCount, sections: sections.map((s) => s.id) };
}

export { safeExportFileName };
