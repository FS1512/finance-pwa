/**
 * Client-side PDF text extraction with pdf.js. The file never leaves the browser.
 * pdf.js (and its worker) are loaded lazily, only when you actually import a PDF.
 */
export class PdfPasswordError extends Error {
  constructor(public reason: 'needed' | 'wrong') {
    super(reason === 'needed' ? 'This PDF is password protected.' : 'Wrong PDF password.');
    this.name = 'PdfPasswordError';
  }
}

interface TextItem {
  str: string;
  x: number;
  y: number;
  w: number;
}

export async function extractPdfLines(data: ArrayBuffer, password?: string): Promise<string[]> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
  const worker: any = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  let doc: any;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(data), password: password || undefined }).promise;
  } catch (e: any) {
    if (e?.name === 'PasswordException') throw new PdfPasswordError(e.code === 2 ? 'wrong' : 'needed');
    throw new Error(`Could not read this PDF: ${e?.message ?? e}`);
  }

  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items: TextItem[] = [];
    for (const it of content.items as any[]) {
      if (typeof it.str !== 'string' || it.str.trim() === '') continue;
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0 });
    }
    // group into visual lines: same y (within 3 units), then left -> right
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    let current: TextItem[] = [];
    let currentY: number | null = null;
    const flush = () => {
      if (!current.length) return;
      current.sort((a, b) => a.x - b.x);
      let text = '';
      let prevEnd: number | null = null;
      for (const it of current) {
        if (prevEnd !== null) text += it.x - prevEnd > 1 ? ' ' : '';
        text += it.str;
        prevEnd = it.x + it.w;
      }
      lines.push(text.replace(/\s+/g, ' ').trim());
      current = [];
    };
    for (const it of items) {
      if (currentY === null || Math.abs(it.y - currentY) <= 3) {
        current.push(it);
        if (currentY === null) currentY = it.y;
      } else {
        flush();
        current = [it];
        currentY = it.y;
      }
    }
    flush();
  }
  return lines.filter(Boolean);
}
