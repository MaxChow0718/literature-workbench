"use client";

import { useEffect, useRef, useState } from "react";

type PdfPageViewerProps = {
  sourceUrl: string;
  title: string;
  pageNumber: number;
  heightClass?: string;
  onTextSelection?: (text: string, pageNumber: number) => void;
};

type PdfJsModule = typeof import("pdfjs-dist");
type PdfLoadingTask = ReturnType<PdfJsModule["getDocument"]>;
type PdfTextLayer = InstanceType<PdfJsModule["TextLayer"]>;

let pdfWorkerConfigured = false;

function formatPdfRenderError(error: unknown) {
  if (!(error instanceof Error) || !error.message) return "浏览器没有返回具体原因。";
  if (/password/i.test(error.message)) return "这篇 PDF 可能有密码或权限限制，建议先用系统 PDF 阅读器确认是否能打开。";
  if (/Invalid PDF|Missing PDF|corrupt|FormatError/i.test(error.message)) return "PDF 文件可能损坏、未完整保存，或服务端返回的不是有效 PDF。";
  if (/worker|module|fetch/i.test(error.message)) return "PDF 文字层组件加载失败，可先用原生预览、新标签打开或下载 PDF 核对原文。";
  return error.message;
}

export function PdfPageViewer({ sourceUrl, title, pageNumber, heightClass = "h-[720px]", onTextSelection }: PdfPageViewerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [hostWidth, setHostWidth] = useState(0);
  const [status, setStatus] = useState("正在加载 PDF 页面...");
  const [failed, setFailed] = useState(false);
  const [useNativePreview, setUseNativePreview] = useState(true);
  const [nativePreviewLoadedUrl, setNativePreviewLoadedUrl] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const updateWidth = () => setHostWidth(Math.max(320, Math.floor(host.clientWidth)));
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!hostWidth || !canvasRef.current || !textLayerRef.current) return;
    let cancelled = false;
    let loadingTask: PdfLoadingTask | null = null;
    let renderTask: { cancel?: () => void; promise?: Promise<unknown> } | null = null;
    let textLayer: PdfTextLayer | null = null;
    let renderTimeout = 0;

    function rejectAfterTimeout(message: string) {
      return new Promise<never>((_, reject) => {
        renderTimeout = window.setTimeout(() => {
          renderTask?.cancel?.();
          reject(new Error(message));
        }, 10_000);
      });
    }

    async function renderPage() {
      try {
        setFailed(false);
        setStatus("正在渲染 PDF 页面...");
        const pdfjs = await import("pdfjs-dist");
        if (!pdfWorkerConfigured) {
          pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url).toString();
          pdfWorkerConfigured = true;
        }

        loadingTask = pdfjs.getDocument({
          url: sourceUrl,
          cMapUrl: "/pdfjs/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/pdfjs/standard_fonts/",
        });
        const pdf = await loadingTask.promise;
        if (cancelled) return;
        const safePage = Math.max(1, Math.min(pageNumber, pdf.numPages));
        const page = await pdf.getPage(safePage);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(2.2, Math.max(0.72, (hostWidth - 24) / baseViewport.width));
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const textLayerElement = textLayerRef.current;
        if (!canvas || !textLayerElement) return;

        const outputScale = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        textLayerElement.style.width = `${Math.floor(viewport.width)}px`;
        textLayerElement.style.height = `${Math.floor(viewport.height)}px`;
        textLayerElement.innerHTML = "";

        renderTask = page.render({
          canvas,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        });
        if (!renderTask.promise) throw new Error("PDF 页面没有返回可等待的渲染任务。");
        await Promise.race([renderTask.promise, rejectAfterTimeout("PDF 文字层渲染超过 10 秒。")]);
        window.clearTimeout(renderTimeout);
        if (cancelled) return;

        const textContent = await page.getTextContent();
        textLayer = new pdfjs.TextLayer({
          textContentSource: textContent,
          container: textLayerElement,
          viewport,
        });
        await textLayer.render();
        if (!cancelled) setStatus(`已渲染第 ${safePage} 页，可在原文层拖选文字。`);
      } catch (error) {
        if (!cancelled) {
          setFailed(true);
          setStatus(`PDF 文字层渲染失败，已切换到浏览器原生预览。原因：${formatPdfRenderError(error)}`);
        }
      } finally {
        if (renderTimeout) window.clearTimeout(renderTimeout);
      }
    }

    void renderPage();
    return () => {
      cancelled = true;
      if (renderTimeout) window.clearTimeout(renderTimeout);
      renderTask?.cancel?.();
      textLayer?.cancel?.();
      void loadingTask?.destroy?.();
    };
  }, [hostWidth, pageNumber, reloadKey, sourceUrl]);

  function capturePdfSelection() {
    const text = window.getSelection()?.toString().replace(/\s+/g, " ").trim();
    if (text && text.length >= 2) onTextSelection?.(text, pageNumber);
  }

  const nativeUrl = `${sourceUrl}#page=${pageNumber || 1}`;
  const shouldShowNativePreview = failed || useNativePreview;
  const nativePreviewLoaded = nativePreviewLoadedUrl === nativeUrl;
  const visibleStatus = shouldShowNativePreview
    ? nativePreviewLoaded
      ? `PDF 原文已加载，当前定位第 ${pageNumber || 1} 页。`
      : `浏览器原生 PDF 预览 · 第 ${pageNumber || 1} 页`
    : status;

  const toolbar = (
    <div className="mb-2 flex flex-col gap-2 rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-xs text-[#667085] sm:flex-row sm:items-center sm:justify-between">
      <span className="min-w-0 flex-1 leading-5">{visibleStatus}</span>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-md border border-[#cbd5d1] bg-white px-2.5 py-1 font-semibold text-[#344054] hover:bg-[#f8faf7]"
          title="重新加载可选中文字的 PDF 文字层"
          onClick={() => {
            setUseNativePreview(false);
            setFailed(false);
            setReloadKey((value) => value + 1);
          }}
        >
          重新渲染
        </button>
        <button
          type="button"
          className="rounded-md border border-[#cbd5d1] bg-white px-2.5 py-1 font-semibold text-[#344054] hover:bg-[#f8faf7]"
          title={shouldShowNativePreview ? "切回可拖选文字的 PDF 文字层预览" : "切到浏览器自带 PDF 预览"}
          onClick={() => setUseNativePreview((value) => !value)}
        >
          {shouldShowNativePreview ? "文字层预览" : "原生预览"}
        </button>
        <a className="rounded-md border border-[#cbd5d1] bg-white px-2.5 py-1 font-semibold text-[#344054] hover:bg-[#f8faf7]" href={nativeUrl} target="_blank" rel="noreferrer" title="用浏览器新标签打开原始 PDF，适合核对版面和页码">
          新标签打开
        </a>
        <a className="rounded-md border border-[#cbd5d1] bg-white px-2.5 py-1 font-semibold text-[#344054] hover:bg-[#f8faf7]" href={sourceUrl} download={`${title || "paper"}.pdf`} title="下载原始 PDF 文件，排查浏览器预览失败">
          下载 PDF
        </a>
      </div>
    </div>
  );

  if (shouldShowNativePreview) {
    return (
      <div className={`${heightClass} flex flex-col overflow-hidden rounded-md border border-[#d9ded7] bg-[#f1f3ef] p-3`}>
        {toolbar}
        <div className="mb-2 rounded-md border border-[#d7eee7] bg-[#f8faf7] px-3 py-2 text-xs leading-5 text-[#667085]">
          <span className="font-semibold text-[#0f766e]">原文预览说明：</span>
          当前由浏览器自带 PDF 组件显示原文。若中间区域空白，通常是浏览器 PDF 插件未加载，不代表文献丢失；请点“新标签打开”或“下载 PDF”核对。
          <span className="ml-2 text-[#475467]">{nativePreviewLoaded ? "浏览器已返回预览页面。" : "正在等待浏览器加载预览页面。"}</span>
        </div>
        <div className="min-h-[520px] flex-1 overflow-hidden rounded-md border border-[#d9ded7] bg-white">
          <iframe
            title={title}
            src={nativeUrl}
            className="h-full w-full bg-[#f1f3ef]"
            onLoad={() => {
              setNativePreviewLoadedUrl(nativeUrl);
              setStatus(`PDF 原文已加载，当前定位第 ${pageNumber || 1} 页。`);
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div ref={hostRef} className={`${heightClass} thin-scrollbar overflow-auto rounded-md border border-[#d9ded7] bg-[#e8ece7] p-3`}>
      {toolbar}
      <div className="mx-auto w-fit rounded bg-white shadow-sm" onMouseUp={capturePdfSelection} onKeyUp={capturePdfSelection}>
        <div className="pdf-page-layer relative">
          <canvas ref={canvasRef} className="block" aria-label={title} />
          <div ref={textLayerRef} className="pdf-text-layer" />
        </div>
      </div>
    </div>
  );
}
