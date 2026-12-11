import { describe, expect, it } from 'vitest';
import {
  planExportPages,
  planPngSlices,
  pdfUsableHeightPx,
  buildPdfFromJpegs,
  jpegBase64FromDataUrl,
  safeExportFileName,
  MAX_PNG_SLICE_PX,
  type ExportSection,
} from '../src/domain/analyticsExport';

const sec = (id: string, heightPx: number, keepTogether = false, order = 0): ExportSection => ({
  id,
  order,
  heightPx,
  keepTogether,
});

describe('planExportPages', () => {
  it('packs small sections onto one page in order', () => {
    const pages = planExportPages([sec('a', 100), sec('b', 200), sec('c', 300)], 1000);
    expect(pages).toHaveLength(1);
    expect(pages[0].sectionIds).toEqual(['a', 'b', 'c']);
    expect(pages[0].heightPx).toBe(600);
    expect(pages[0].overflow).toBe(false);
  });

  it('breaks pages only at section boundaries', () => {
    const pages = planExportPages([sec('a', 600), sec('b', 600), sec('c', 600)], 1000);
    expect(pages.map((p) => p.sectionIds)).toEqual([['a'], ['b'], ['c']]);
  });

  it('moves a keep-together student section whole to the next page', () => {
    const pages = planExportPages(
      [sec('overview', 800), sec('student-5', 500, true), sec('student-6', 400, true)],
      1000,
    );
    expect(pages.map((p) => p.sectionIds)).toEqual([
      ['overview'],
      ['student-5', 'student-6'],
    ]);
  });

  it('marks a section taller than a page as overflow on its own page', () => {
    const pages = planExportPages([sec('a', 200), sec('huge', 3000, true), sec('b', 200)], 1000);
    expect(pages.map((p) => p.sectionIds)).toEqual([['a'], ['huge'], ['b']]);
    expect(pages[1].overflow).toBe(true);
  });

  it('keeps DOM order regardless of input order', () => {
    const pages = planExportPages(
      [sec('c', 100, false, 2), sec('a', 100, false, 0), sec('b', 100, false, 1)],
      1000,
    );
    expect(pages[0].sectionIds).toEqual(['a', 'b', 'c']);
  });

  it('returns no pages for empty input', () => {
    expect(planExportPages([], 1000)).toEqual([]);
  });
});

describe('planPngSlices', () => {
  it('slices a tall image into bounded parts covering the full height', () => {
    const slices = planPngSlices(9001);
    expect(slices.map((s) => s.height)).toEqual([4000, 4000, 1001]);
    expect(slices.map((s) => s.y)).toEqual([0, 4000, 8000]);
    expect(slices.reduce((sum, s) => sum + s.height, 0)).toBe(9001);
  });

  it('returns a single slice for short content and none for empty', () => {
    expect(planPngSlices(1200)).toEqual([{ y: 0, height: 1200 }]);
    expect(planPngSlices(0)).toEqual([]);
    expect(MAX_PNG_SLICE_PX).toBe(4000);
  });
});

describe('pdfUsableHeightPx', () => {
  it('converts A4 usable height to CSS px', () => {
    // (841.89 - 72) * 96 / 72 = 1026.52 -> 1026
    expect(pdfUsableHeightPx(841.89, 36)).toBe(1026);
    expect(pdfUsableHeightPx(100, 60)).toBe(1); // floor clamp
  });
});

describe('buildPdfFromJpegs', () => {
  const tinyJpeg = () => {
    // 1x1 青色 JPEG 的最小合法位元組（JFIF），base64 由字串組裝避免來源檔案膨脹
    const hex = 'ffd8ffe000104a4649460001010100480048000000ffdb004300'
      + '00'.repeat(64)
      + 'ffc00011080100010003012200021101031101ffc4001a000003010203'
      + '0405060708090a0b01000102030405060708090a0b00010203040506070809'
      + '0a0b0c0d0e0f101112131415161718191a1b1c1d1e1f2021222324252627'
      + '28292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445'
      + '464748494a4b4c4d4e4f50ffc4001410010002030405060708090400'
      + '05000102030405060708090a0b0c0d0e0f101112131415161718191a1b'
      + 'ffc4001411000102030405060708090a0b0c0d0e0f1011121314151617'
      + '18191a1bffda000c03010002110311003f00bf80ffd9';
    const bytes = new Uint8Array(Math.floor(hex.length / 2));
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return `data:image/jpeg;base64,${btoa(bin)}`;
  };

  it('assembles a structurally valid multi-page PDF', () => {
    const pdf = buildPdfFromJpegs([
      { dataUrl: tinyJpeg(), widthPx: 1, heightPx: 1 },
      { dataUrl: tinyJpeg(), widthPx: 1, heightPx: 1 },
    ]);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Type /Page ');
    expect(text).toContain('/Count 2');
    expect(text).toContain('/Subtype /Image');
    expect(text).toContain('startxref');
    // 每個 xref 位移必須指向真實物件起始
    const match = text.match(/xref\n0 (\d+)\n/);
    expect(match).not.toBeNull();
    const count = Number(match?.[1]);
    const lines = text.slice(text.indexOf('xref')).split('\n').slice(2, 2 + count);
    lines.slice(1).forEach((line) => {
      const offset = Number(line.split(' ')[0]);
      expect(text.slice(offset, offset + 12)).toMatch(/^\d+ 0 obj/);
    });
  });

  it('handles a single page and zero-byte-safe headers', () => {
    const pdf = buildPdfFromJpegs([{ dataUrl: tinyJpeg(), widthPx: 10, heightPx: 20 }]);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text).toContain('/Count 1');
    expect(text).toContain('/Width 10 /Height 20');
  });
});

describe('misc helpers', () => {
  it('extracts base64 from data urls', () => {
    expect(jpegBase64FromDataUrl('data:image/jpeg;base64,QUJD')).toBe('QUJD');
    expect(jpegBase64FromDataUrl('QUJD')).toBe('QUJD');
  });

  it('sanitizes export file names', () => {
    expect(safeExportFileName('a/b:c')).toBe('a_b_c');
    expect(safeExportFileName('***')).toBe('export');
  });
});
