import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

/**
 * PDF 内嵌渲染（M1-06）。
 *
 * 用 pdfjs 单页渲染到 canvas，不做全篇预渲染：文献大多是几十页，
 * 一次只画当前页，内存与首帧都可控。
 *
 * worker 走 vite 的 `?url` 资产：`file://` 下 module worker 在 Electron 里
 * 可能被拒，失败时给一句能看懂的提示，而不是白屏。
 */
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const RENDER_SCALE = 1.4;
const MAX_PAGES = 200;

export default function PdfView({ data }: { data: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const docRef = useRef<pdfjs.PDFDocumentProxy | null>(null);
  const taskRef = useRef<pdfjs.PDFDocumentLoadingTask | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [pages, setPages] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  // 打开文档：base64 → bytes → pdfjs
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setPageNo(1);
    setPages(0);

    void (async () => {
      try {
        const bin = atob(data);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const task = pdfjs.getDocument({
          data: bytes,
          cMapUrl: "./pdfjs/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "./pdfjs/standard_fonts/",
        });
        taskRef.current = task;
        const doc = await task.promise;
        if (cancelled) {
          void task.destroy();
          return;
        }
        docRef.current = doc;
        setPages(doc.numPages);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(`打不开这份 PDF：${(err as Error).message}`);
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      void taskRef.current?.destroy();
      taskRef.current = null;
      docRef.current = null;
    };
  }, [data]);

  // 画当前页
  useEffect(() => {
    const doc = docRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || pages === 0) return;
    let cancelled = false;

    void (async () => {
      try {
        const page = await doc.getPage(pageNo);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: RENDER_SCALE });
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      } catch (err) {
        if (!cancelled) setError(`这一页渲染失败：${(err as Error).message}`);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pageNo, pages]);

  if (error) return <div className="pdf-note">{error}</div>;
  if (loading) return <div className="pdf-note">正在解析 PDF…</div>;
  if (pages === 0) return <div className="pdf-note">这份 PDF 没有页面</div>;

  return (
    <div className="pdf">
      <div className="pdf-bar">
        <button
          type="button"
          className="pdf-btn"
          disabled={pageNo <= 1}
          onClick={() => setPageNo((n) => Math.max(1, n - 1))}
        >
          上一页
        </button>
        <span className="pdf-page">
          {pageNo} / {Math.min(pages, MAX_PAGES)}
          {pages > MAX_PAGES && `（共 ${pages} 页）`}
        </span>
        <button
          type="button"
          className="pdf-btn"
          disabled={pageNo >= Math.min(pages, MAX_PAGES)}
          onClick={() => setPageNo((n) => Math.min(Math.min(pages, MAX_PAGES), n + 1))}
        >
          下一页
        </button>
      </div>
      <div className="pdf-canvas-wrap">
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
