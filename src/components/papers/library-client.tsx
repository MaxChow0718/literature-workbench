"use client";

import Link from "next/link";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardCheck,
  Download,
  FileText,
  FileUp,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge, Button, Field, Input, Panel, Select, Textarea, WorkflowGuide } from "@/components/ui";
import type { Folder, Paper, Tag } from "@/components/papers/types";

type ImportResult = {
  importedCount?: number;
  message?: string;
  papers?: Paper[];
  processing?: UploadProcessingResult[];
  errors?: { fileName: string; error: string }[];
};

type ProcessingStepStatus = "done" | "warning" | "failed" | "pending";
type BadgeTone = "neutral" | "green" | "amber" | "red" | "violet";

type UploadProcessingStep = {
  id: string;
  label: string;
  status: ProcessingStepStatus;
  detail: string;
};

type UploadProcessingResult = {
  fileName: string;
  paperId: string;
  title: string;
  titleSource: string;
  textQuality: {
    usable: boolean;
    score: number;
    reason: string;
    length: number;
  };
  ocrStatus: string;
  metadata: {
    title?: string;
    authors?: string;
    journal?: string;
    year?: number;
    doi?: string;
    keywords?: string;
    abstract?: string;
  };
  missingFields: string[];
  steps: UploadProcessingStep[];
  nextAction: string;
  needsReview: boolean;
};

type ReadyStatusCode = "ready" | "metadata" | "ocr" | "ai";

type ReadyStatus = {
  code: ReadyStatusCode;
  label: string;
  tone: BadgeTone;
  detail: string;
};

type OrganizeStage = "repair" | "read" | "organize" | "output";

type OrganizePlan = {
  stage: OrganizeStage;
  stageLabel: string;
  tone: BadgeTone;
  rank: number;
  problem: string;
  why: string;
  primaryAction: string;
  primaryHref: string;
  secondaryAction?: string;
  secondaryHref?: string;
  progress: Array<{ label: string; done: boolean }>;
};

type ActiveTab = "upload" | "organize" | "review" | "recent" | "advanced";
type SelectedUploadFile = { name: string; size: number; kind: "pdf" | "zip" | "other" };
type WorkbenchTask = {
  id: string;
  type: string;
  title: string;
  description: string;
  paperTitle?: string | null;
  href: string;
  actionLabel: string;
  priority: "high" | "medium" | "low";
};

export function LibraryClient() {
  const [papers, setPapers] = useState<Paper[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [tag, setTag] = useState("");
  const [folderId, setFolderId] = useState("");
  const [sort, setSort] = useState("updated");
  const [activeTab, setActiveTab] = useState<ActiveTab>("upload");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [bibtex, setBibtex] = useState("");
  const [batchTags, setBatchTags] = useState("");
  const [batchFolderId, setBatchFolderId] = useState("");
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<SelectedUploadFile[]>([]);
  const [tasks, setTasks] = useState<WorkbenchTask[]>([]);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const exportIds = useMemo(() => (selected.length ? selected : papers.map((paper) => paper.id)), [papers, selected]);
  const latestImportedPaper = importResult?.papers?.[0];
  const latestProcessing = importResult?.processing?.[0];
  const reviewPapers = papers.filter(needsReview);
  const organizedPapers = papers.filter((paper) => !needsReview(paper));
  const recentPapers = papers.slice(0, 5);
  const needsOcrCount = papers.filter((paper) => paper.ocrStatus === "needs_ocr").length;
  const allSelected = papers.length > 0 && papers.every((paper) => selected.includes(paper.id));

  const load = async () => {
    const params = buildParams({ query, status, tag, folderId, sort });
    const [paperRes, tagRes, folderRes, taskRes] = await Promise.all([
      fetch(`/api/papers?${params.toString()}`),
      fetch("/api/tags"),
      fetch("/api/folders"),
      fetch("/api/tasks?limit=5"),
    ]);
    setPapers((await paperRes.json()).papers ?? []);
    setTags((await tagRes.json()).tags ?? []);
    setFolders((await folderRes.json()).folders ?? []);
    setTasks((await taskRes.json()).tasks ?? []);
  };

  useEffect(() => {
    let cancelled = false;
    const params = buildParams({ query, status, tag, folderId, sort });

    void Promise.all([fetch(`/api/papers?${params.toString()}`), fetch("/api/tags"), fetch("/api/folders"), fetch("/api/tasks?limit=5")]).then(async ([paperRes, tagRes, folderRes, taskRes]) => {
      if (cancelled) return;
      setPapers((await paperRes.json()).papers ?? []);
      setTags((await tagRes.json()).tags ?? []);
      setFolders((await folderRes.json()).folders ?? []);
      setTasks((await taskRes.json()).tasks ?? []);
    });

    return () => {
      cancelled = true;
    };
  }, [query, status, tag, folderId, sort]);

  async function uploadPaper(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFiles.length) {
      setActiveTab("upload");
      setImportResult({ message: "请先选择 PDF 或 ZIP 文件。选择后会在上传框下方显示文件清单。" });
      return;
    }
    setBusy(true);
    setImportResult(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const response = await fetch("/api/papers", { method: "POST", body: form });
    const data = await response.json().catch(() => ({}));
    setBusy(false);

    if (response.ok) {
      setImportResult(data);
      setActiveTab("review");
      setSelectedFiles([]);
      formElement.reset();
      await load();
    } else {
      setImportResult({ message: data.error || "上传失败", errors: data.errors ?? [] });
    }
  }

  function handleUploadFileChange(event: ChangeEvent<HTMLInputElement>) {
    rememberUploadFiles(Array.from(event.currentTarget.files ?? []));
  }

  function handleUploadDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files ?? []);
    if (!files.length) return;
    const transfer = new DataTransfer();
    files.forEach((file) => transfer.items.add(file));
    if (uploadInputRef.current) uploadInputRef.current.files = transfer.files;
    rememberUploadFiles(files);
  }

  function rememberUploadFiles(files: File[]) {
    const uploadFiles = files.map((file) => ({ name: file.name, size: file.size, kind: uploadFileKind(file.name) }));
    setSelectedFiles(uploadFiles);
    if (uploadFiles.length) setActiveTab("upload");
  }

  async function createManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const response = await fetch("/api/papers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form.entries())),
    });
    setBusy(false);
    if (response.ok) {
      formElement.reset();
      setImportResult({ message: "已新建一条文献记录。" });
      await load();
    } else {
      const data = await response.json().catch(() => ({}));
      setImportResult({ message: data.error || "新建失败" });
    }
  }

  async function importBibTex() {
    if (!bibtex.trim()) return;
    setBusy(true);
    const response = await fetch("/api/bibtex", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bibtex }),
    });
    setBusy(false);
    if (response.ok) {
      setBibtex("");
      setImportResult({ message: "BibTeX 已导入。" });
      await load();
    } else {
      const data = await response.json().catch(() => ({}));
      setImportResult({ message: data.error || "BibTeX 导入失败" });
    }
  }

  async function downloadFile(url: string, fileName: string) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paperIds: exportIds }),
    });
    triggerDownload(await response.blob(), fileName);
  }

  async function batchUpdate() {
    if (!selected.length) {
      setImportResult({ message: "请先勾选要批量处理的文献。" });
      return;
    }
    setBusy(true);
    const response = await fetch("/api/papers/batch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paperIds: selected, tags: batchTags, folderId: batchFolderId || undefined }),
    });
    setBusy(false);
    const data = await response.json().catch(() => ({}));
    setBatchTags("");
    setBatchFolderId("");
    setImportResult({ message: response.ok ? `已更新 ${data.count ?? selected.length} 篇文献。` : data.error || "批量更新失败" });
    await load();
  }

  async function deletePaper(paper: Paper) {
    const name = displayTitle(paper);
    const confirmed = window.confirm(`确定删除《${name}》吗？\n\n会同步删除这篇文献的本地 PDF、笔记、摘录、翻译、改写和关联记录。`);
    if (!confirmed) return;
    setBusy(true);
    const response = await fetch(`/api/papers/${paper.id}`, { method: "DELETE" });
    setBusy(false);
    if (response.ok) {
      setPapers((prev) => prev.filter((item) => item.id !== paper.id));
      setSelected((prev) => prev.filter((id) => id !== paper.id));
      setImportResult({ message: `已删除《${name}》。` });
    } else {
      const data = await response.json().catch(() => ({}));
      setImportResult({ message: data.error || "删除失败" });
    }
  }

  async function deleteSelected() {
    if (!selected.length) {
      setImportResult({ message: "请先勾选要删除的文献。" });
      return;
    }
    const confirmed = window.confirm(`确定删除选中的 ${selected.length} 篇文献吗？\n\n会同步删除本地 PDF、笔记、摘录、翻译、改写和关联记录。`);
    if (!confirmed) return;
    setBusy(true);
    const response = await fetch("/api/papers/batch", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paperIds: selected }),
    });
    setBusy(false);
    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      const deleted = new Set(selected);
      setPapers((prev) => prev.filter((paper) => !deleted.has(paper.id)));
      setSelected([]);
      setImportResult({ message: `已删除 ${data.count ?? deleted.size} 篇文献。` });
    } else {
      setImportResult({ message: data.error || "批量删除失败" });
    }
  }

  async function repairSelectedTitles() {
    if (!selected.length) {
      setImportResult({ message: "请先勾选要修复标题的文献。" });
      return;
    }
    const confirmed = window.confirm(
      `智能修复选中的 ${selected.length} 篇文献标题吗？\n\n文件名正常时使用文件名；文件名乱码、校样名或无意义名称时，会自动尝试使用 PDF 元数据、正文标题或首页 OCR。`,
    );
    if (!confirmed) return;
    setBusy(true);
    const response = await fetch("/api/papers/batch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paperIds: selected, repairTitles: true }),
    });
    setBusy(false);
    const data = await response.json().catch(() => ({}));
    setImportResult({ message: response.ok ? `已智能修复 ${data.count ?? selected.length} 篇文献标题。` : data.error || "标题修复失败" });
    await load();
  }

  async function repairSelectedText() {
    if (!selected.length) {
      setImportResult({ message: "请先勾选要重解析的文献。" });
      return;
    }
    const confirmed = window.confirm(
      `重新解析选中的 ${selected.length} 篇文献吗？\n\n系统会重新读取 PDF 文本层，修复中文断字空格和常见 OCR 噪声，并尽量补全题名、作者、期刊、年份和摘要。`,
    );
    if (!confirmed) return;
    setBusy(true);
    const response = await fetch("/api/papers/batch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paperIds: selected, repairText: true }),
    });
    setBusy(false);
    const data = await response.json().catch(() => ({}));
    setImportResult({ message: response.ok ? `已重解析 ${data.count ?? selected.length} 篇文献，阅读页和矩阵会使用新的清洗结果。` : data.error || "重解析失败" });
    await load();
  }

  function toggleSelectAll() {
    setSelected(allSelected ? [] : papers.map((paper) => paper.id));
  }

  function resetFilters() {
    setQuery("");
    setStatus("");
    setTag("");
    setFolderId("");
    setSort("updated");
  }

  function handleImportedPaperUpdated(updatedPaper: Paper) {
    setPapers((prev) => prev.map((paper) => (paper.id === updatedPaper.id ? updatedPaper : paper)));
    setImportResult((prev) => {
      if (!prev?.papers) return prev;
      return {
        ...prev,
        papers: prev.papers.map((paper) => (paper.id === updatedPaper.id ? updatedPaper : paper)),
      };
    });
  }

  async function updatePaperQuick(paperId: string, patch: Record<string, unknown>) {
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await response.json().catch(() => null);
    setBusy(false);
    if (response.ok && data?.paper) {
      handleImportedPaperUpdated(data.paper);
      setImportResult({ message: "已更新文献状态。首页统计会同步刷新。" });
    } else {
      setImportResult({ message: data?.error || "更新失败，请稍后重试。" });
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-10">
      <header className="space-y-2 pt-1">
        <h1 className="text-3xl font-semibold tracking-normal text-[#18212f]">上传后的文献都在这里</h1>
        <p className="text-sm leading-6 text-[#667085]">这里负责三件事：上传、找回、整理。PDF 会保存到本地文献库；列表中每篇文献都会显示它现在该确认、阅读，还是可以进入综述。</p>
      </header>

      <section className="rounded-md border border-[#d9ded7] bg-white p-2 shadow-[0_18px_54px_rgba(28,37,50,0.08)]">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0f766e]" aria-hidden />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索我的文献：题名、作者、关键词、摘要、笔记"
            className="h-12 border-transparent pl-11 text-base focus:border-[#0f766e]"
          />
        </label>
      </section>

      <nav className="flex flex-wrap gap-2">
        <TabButton active={activeTab === "upload"} onClick={() => setActiveTab("upload")}>
          上传
        </TabButton>
        <TabButton active={activeTab === "organize"} onClick={() => setActiveTab("organize")}>
          整理 {papers.length || ""}
        </TabButton>
        <TabButton
          active={activeTab === "review"}
          onClick={() => {
            setActiveTab("review");
            setStatus("");
            setTag("");
            setFolderId("");
          }}
        >
          待确认 {reviewPapers.length || ""}
        </TabButton>
        <TabButton
          active={activeTab === "recent"}
          onClick={() => {
            setActiveTab("recent");
            resetFilters();
          }}
        >
          最近
        </TabButton>
        <TabButton active={activeTab === "advanced"} onClick={() => setActiveTab("advanced")}>
          高级
        </TabButton>
      </nav>

      <WorkflowGuide
        title="这页怎么用"
        description="找不到文献时先看“整理”；要补信息时看“待确认”；想批量导出或打标签再进“高级”。"
        steps={[
          {
            title: "选择 PDF 或 ZIP",
            status: selectedFiles.length ? "done" : "active",
            description: selectedFiles.length ? `已选择 ${selectedFiles.length} 个文件，点击“开始上传”后后台解析。` : "支持一次多选 PDF，也可以上传包含 PDF 的 ZIP。选择后文件名会显示在上传框下方。",
          },
          {
            title: "自动识别题录",
            status: importResult ? "done" : "todo",
            description: "系统读取 PDF 元数据、首页标题区和正文线索，尽量补题名、作者、期刊、年份、摘要和关键词。",
          },
          {
            title: "只确认低把握项",
            status: reviewPapers.length ? "warning" : importResult ? "done" : "todo",
            description: reviewPapers.length ? `还有 ${reviewPapers.length} 篇需要人工确认。确认后引用、矩阵和知识网络会更稳。` : "识别不稳的字段会集中进入“待确认”，不会分散在各个页面让你找。",
            action: reviewPapers.length ? (
              <button type="button" className="text-sm font-semibold text-[#0f766e] hover:underline" onClick={() => setActiveTab("review")}>
                去待确认
              </button>
            ) : null,
          },
          {
            title: "进入阅读或体检",
            status: papers.length ? "active" : "todo",
            description: "上传完成后先读最近一篇；如果要演示给别人，先去体检中心检查缺口、自动补全或阅读确认。",
            action: (
              <div className="flex flex-wrap gap-3 text-sm font-semibold text-[#0f766e]">
                <Link href={recentPapers[0] ? `/reader?paperId=${recentPapers[0].id}` : "/reader"} className="hover:underline">
                  去阅读
                </Link>
                <Link href="/health" className="hover:underline">
                  去体检
                </Link>
              </div>
            ),
          },
        ]}
      />

      {importResult ? <ImportNotice result={importResult} onPaperUpdated={handleImportedPaperUpdated} /> : null}
      {tasks.length && activeTab !== "upload" && activeTab !== "organize" ? <TaskActionStrip tasks={tasks} /> : null}
      {reviewPapers.length && activeTab !== "upload" && activeTab !== "organize" ? (
        <ReviewQueueSummary papers={reviewPapers} onReview={() => setActiveTab("review")} />
      ) : null}

      {activeTab === "organize" ? (
        <LibraryOrganizer
          papers={papers}
          reviewPapers={reviewPapers}
          organizedPapers={organizedPapers}
          onReview={() => setActiveTab("review")}
          onUpload={() => setActiveTab("upload")}
        />
      ) : null}

      {activeTab === "upload" ? (
      <section className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <Panel className="p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="text-xl font-semibold tracking-normal text-[#18212f]">上传 PDF</h2>
              <p className="mt-2 text-sm leading-6 text-[#667085]">支持多个 PDF 或 ZIP。系统会先识别，没把握的内容会放进“待确认”。</p>
            </div>
            <Button type="submit" form="paper-upload-form" disabled={busy || !selectedFiles.length}>
              <Upload className="h-4 w-4" aria-hidden />
              {busy ? "正在处理..." : "开始上传"}
            </Button>
          </div>

          <form id="paper-upload-form" onSubmit={uploadPaper} className="mt-6 space-y-4">
            <label
              className="flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-[#98cfc4] bg-[#f0faf7] px-5 py-8 text-center transition hover:bg-[#e9f7f3]"
              onDragOver={(event) => event.preventDefault()}
              onDrop={handleUploadDrop}
            >
              <FileUp className="mb-3 h-8 w-8 text-[#0f766e]" aria-hidden />
              <span className="text-lg font-semibold text-[#18212f]">把 PDF 拖到这里，或点击选择文件</span>
              <span className="mt-2 text-sm leading-6 text-[#667085]">后台自动完成：保存文件 → 识别题名 → 摘要快读 → 推荐归档</span>
              <input
                ref={uploadInputRef}
                name="files"
                type="file"
                multiple
                accept=".pdf,.zip,application/pdf,application/zip"
                className="sr-only"
                onChange={handleUploadFileChange}
              />
            </label>

            <SelectedFileList
              files={selectedFiles}
              onClear={() => {
                setSelectedFiles([]);
                if (uploadInputRef.current) uploadInputRef.current.value = "";
              }}
            />

            <details className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
              <summary className="cursor-pointer text-sm font-medium text-[#344054]">可选：给这批文献添加统一信息</summary>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <Field label="统一作者">
                  <Input name="authors" placeholder="多作者用分号分隔" />
                </Field>
                <Field label="统一标签">
                  <Input name="tags" placeholder="例如：综述文献; 方法参考" />
                </Field>
                <Field label="来源类型">
                  <Select name="sourceType" defaultValue="user_upload">
                    <option value="user_upload">用户上传</option>
                    <option value="open_access_link">开放获取链接</option>
                    <option value="external_database_link">外部数据库链接</option>
                  </Select>
                </Field>
              </div>
            </details>
          </form>

          <div className="mt-4 flex flex-wrap gap-2">
            <Badge tone="green">文件名校验</Badge>
            <Badge tone="green">首页 OCR</Badge>
            <Badge>摘要快读</Badge>
            <Badge tone="amber">等待人工确认</Badge>
          </div>
        </Panel>

        <Panel className="p-6">
          <h2 className="text-xl font-semibold tracking-normal text-[#18212f]">最近识别结果</h2>
          <p className="mt-2 text-sm leading-6 text-[#667085]">只看一篇代表结果，完整清单在下面。</p>
          <ReviewCard paper={latestImportedPaper ?? reviewPapers[0] ?? papers[0]} processing={latestProcessing} />
        </Panel>
      </section>
      ) : null}

      {activeTab === "upload" ? (
      <details className="rounded-md border border-[#d9ded7] bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">接下来可以做什么</summary>
        <section className="grid gap-4 border-t border-[#e4e7e2] p-4 md:grid-cols-3">
          <NextTask title="待确认" action={`去处理 ${reviewPapers.length || 0} 项`} onAction={() => setActiveTab("review")}>
            只列出需要你判断的标题、作者、期刊和 AI 建议。
          </NextTask>
          <NextTask title="开始阅读" action="打开最近文献" href={recentPapers[0] ? `/reader?paperId=${recentPapers[0].id}` : "/reader"}>
            进入干净阅读页，默认只有 PDF、摘录和翻译。
          </NextTask>
          <NextTask title="生成综述素材" action="打开文献矩阵" href="/review">
            确认几篇文献后，再生成矩阵、证据链和知识网络。
          </NextTask>
        </section>
      </details>
      ) : null}

      {activeTab === "advanced" ? (
        <AdvancedTools
          tags={tags}
          folders={folders}
          status={status}
          tag={tag}
          folderId={folderId}
          sort={sort}
          selectedCount={selected.length}
          batchTags={batchTags}
          batchFolderId={batchFolderId}
          bibtex={bibtex}
          busy={busy}
          onStatusChange={setStatus}
          onTagChange={setTag}
          onFolderChange={setFolderId}
          onSortChange={setSort}
          onBatchTagsChange={setBatchTags}
          onBatchFolderChange={setBatchFolderId}
          onBatchUpdate={batchUpdate}
          onRepairTitles={repairSelectedTitles}
          onRepairText={repairSelectedText}
          onDeleteSelected={deleteSelected}
          onExportBibtex={() => downloadFile("/api/export/bibtex", "references.bib")}
          onExportRis={() => downloadFile("/api/export/ris", "references.ris")}
          onBibtexChange={setBibtex}
          onImportBibtex={importBibTex}
          onCreateManual={createManual}
        />
      ) : null}

      {activeTab !== "organize" ? (
      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold tracking-normal text-[#18212f]">{activeTab === "review" ? "待确认文献" : "最近文献"}</h2>
            <p className="mt-1 text-sm text-[#667085]">
              当前显示 {visiblePapers(activeTab, papers, reviewPapers, recentPapers).length} 篇。完整筛选和批量操作在“高级”里。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void load()} title="刷新文献列表">
              <RefreshCw className="h-4 w-4" aria-hidden />
              刷新
            </Button>
            <Button variant="secondary" onClick={toggleSelectAll} title="勾选或取消勾选当前列表">
              {allSelected ? "取消全选" : "全选"}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          {visiblePapers(activeTab, papers, reviewPapers, recentPapers).map((paper) => (
            <PaperRow
              key={paper.id}
              paper={paper}
              checked={selected.includes(paper.id)}
              onCheckedChange={(checked) => setSelected((prev) => (checked ? [...prev, paper.id] : prev.filter((id) => id !== paper.id)))}
              onDelete={() => void deletePaper(paper)}
              onQuickUpdate={(patch) => void updatePaperQuick(paper.id, patch)}
            />
          ))}
          {visiblePapers(activeTab, papers, reviewPapers, recentPapers).length === 0 ? (
            <Panel className="p-8 text-sm leading-6 text-[#667085]">
              暂无匹配文献。先上传 PDF 或 ZIP，系统会自动识别标题、保存文件，并把需要你判断的内容放入待复核。
            </Panel>
          ) : null}
        </div>
      </section>
      ) : null}

      <div className="sr-only" aria-live="polite">
        当前文献 {papers.length} 篇，需 OCR {needsOcrCount} 篇。
      </div>
    </div>
  );
}

function LibraryOrganizer({
  papers,
  reviewPapers,
  organizedPapers,
  onReview,
  onUpload,
}: {
  papers: Paper[];
  reviewPapers: Paper[];
  organizedPapers: Paper[];
  onReview: () => void;
  onUpload: () => void;
}) {
  const readablePapers = organizedPapers.filter((paper) => paper.status !== "read").slice(0, 6);
  const outputReadyPapers = organizedPapers.filter((paper) => paper.status === "read" || paper.isCore || (paper.keyInfoExtractions ?? []).some((item) => item.status === "confirmed")).slice(0, 6);
  const organizePlans = papers.map((paper) => ({ paper, plan: organizePlanForPaper(paper) })).sort((left, right) => left.plan.rank - right.plan.rank || new Date(right.paper.updatedAt).getTime() - new Date(left.paper.updatedAt).getTime());
  const currentPlan = organizePlans[0];
  const repairCount = organizePlans.filter((item) => item.plan.stage === "repair").length;
  const readCount = organizePlans.filter((item) => item.plan.stage === "read").length;
  const organizeCount = organizePlans.filter((item) => item.plan.stage === "organize").length;
  const outputCount = organizePlans.filter((item) => item.plan.stage === "output").length;

  return (
    <section className="space-y-4">
      <Panel className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="green">{papers.length} 篇在库</Badge>
              <Badge tone={repairCount ? "amber" : "green"}>{repairCount} 篇先修复</Badge>
              <Badge tone="green">{readCount} 篇可阅读</Badge>
              <Badge tone="neutral">{organizeCount + outputCount} 篇可整理/产出</Badge>
            </div>
            <h2 className="mt-3 text-xl font-semibold text-[#18212f]">我的文献放在哪里？</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-[#667085]">
              文献已经保存到本地文献库。为避免暴露真实电脑路径，页面只显示原文件名、文件夹、标签和整理状态；你从这里进入详情页或阅读页即可调用 PDF、可读文本、摘录、证据链和 AI 建议。
            </p>
          </div>
          <Button onClick={onUpload}>
            <Upload className="h-4 w-4" aria-hidden />
            继续上传
          </Button>
        </div>
      </Panel>

      {currentPlan ? <OrganizeCurrentFocus paper={currentPlan.paper} plan={currentPlan.plan} /> : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <OrganizeLane
          title="1. 先处理待确认"
          count={repairCount || reviewPapers.length}
          text="标题、作者、期刊、年份或 AI 建议不稳时会出现在这里。先确认这些，后面的引用和矩阵才不会错。"
          action="去确认"
          onAction={onReview}
          tone={repairCount || reviewPapers.length ? "amber" : "green"}
        />
        <OrganizeLane
          title="2. 再开始阅读"
          count={readCount || readablePapers.length}
          text="基础信息可用后，进入阅读页选中原文关键句，保存为摘录或证据候选。"
          action="读最近一篇"
          href={readablePapers[0] ? `/reader?paperId=${readablePapers[0].id}` : "/reader"}
          tone="green"
        />
        <OrganizeLane
          title="3. 最后生成材料"
          count={outputReadyPapers.length}
          text="已读、核心或已确认的文献会更适合进入文献矩阵、知识网络和综述素材。"
          action="去综述素材"
          href="/review"
          tone="neutral"
        />
      </div>

      <Panel className="overflow-hidden">
        <div className="border-b border-[#e4e7e2] px-4 py-3">
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#18212f]">文献整理清单</h2>
              <p className="mt-1 text-sm text-[#667085]">这里就是上传后的文献位置。系统已按“先修复 → 去阅读 → 整理证据 → 生成材料”排序，每篇只保留一个主动作。</p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge tone={repairCount ? "amber" : "green"}>先修复 {repairCount}</Badge>
              <Badge tone="green">去阅读 {readCount}</Badge>
              <Badge tone="neutral">整理证据 {organizeCount}</Badge>
              <Badge tone="violet">可产出 {outputCount}</Badge>
            </div>
          </div>
        </div>
        <div className="divide-y divide-[#e4e7e2]">
          {organizePlans.slice(0, 12).map(({ paper, plan }) => (
            <OrganizePaperCard key={paper.id} paper={paper} plan={plan} />
          ))}
          {!organizePlans.length ? (
            <div className="p-8 text-sm leading-6 text-[#667085]">
              还没有文献。点击“继续上传”，选择 PDF 或 ZIP 后，文献会出现在这里。
            </div>
          ) : null}
        </div>
      </Panel>
    </section>
  );
}

function OrganizeLane({
  title,
  count,
  text,
  action,
  href,
  onAction,
  tone,
}: {
  title: string;
  count: number;
  text: string;
  action: string;
  href?: string;
  onAction?: () => void;
  tone: BadgeTone;
}) {
  const actionNode = href ? (
    <Link href={href} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
      {action}
    </Link>
  ) : (
    <button type="button" onClick={onAction} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
      {action}
    </button>
  );

  return (
    <Panel className="p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-base font-semibold text-[#18212f]">{title}</h3>
        <Badge tone={tone}>{count}</Badge>
      </div>
      <p className="mt-2 min-h-16 text-sm leading-6 text-[#667085]">{text}</p>
      <div className="mt-4">{actionNode}</div>
    </Panel>
  );
}

function OrganizeCurrentFocus({ paper, plan }: { paper: Paper; plan: OrganizePlan }) {
  return (
    <Panel className="border-[#b9dcd4] bg-[#f4fbf8] p-5">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={plan.tone}>当前最该处理</Badge>
            <Badge tone="neutral">{plan.stageLabel}</Badge>
          </div>
          <h2 className="mt-3 line-clamp-2 text-xl font-semibold leading-7 text-[#18212f]">{displayTitle(paper)}</h2>
          <p className="mt-2 text-sm leading-6 text-[#475467]">
            <span className="font-semibold text-[#344054]">为什么先处理它：</span>
            {plan.problem}
          </p>
          <p className="mt-1 text-sm leading-6 text-[#667085]">
            <span className="font-semibold text-[#344054]">处理后能解锁：</span>
            {plan.why}
          </p>
          <OrganizeProgressChips progress={plan.progress} className="mt-3" />
        </div>
        <div className="flex flex-col gap-2">
          <Link href={plan.primaryHref} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
            {plan.primaryAction}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          {plan.secondaryHref && plan.secondaryAction ? (
            <Link href={plan.secondaryHref} className="inline-flex min-h-10 items-center justify-center rounded-md border border-[#cbd5d1] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-[#eef6f3]">
              {plan.secondaryAction}
            </Link>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

function OrganizePaperCard({ paper, plan }: { paper: Paper; plan: OrganizePlan }) {
  const ready = paperReadyStatus(paper);
  const missing = compactMissingFields(paper);
  const folderName = paper.folder?.name || "未放入文件夹";
  const tags = paper.tagNames?.length ? paper.tagNames.slice(0, 4).join("、") : "暂无标签";
  return (
    <article className="grid gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_260px] lg:items-start">
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap gap-2">
          <Badge tone={plan.tone}>{plan.stageLabel}</Badge>
          <Badge tone={ready.tone}>{ready.label}</Badge>
          <Badge tone={paper.storageKey ? "green" : "neutral"}>{paper.storageKey ? "PDF 已保存" : "仅题录"}</Badge>
          {missing.length ? <Badge tone="amber">缺 {missing.slice(0, 3).join("、")}</Badge> : null}
        </div>
        <Link href={`/papers/${paper.id}`} className="line-clamp-2 text-base font-semibold leading-6 text-[#18212f] hover:text-[#0f766e]">
          {displayTitle(paper)}
        </Link>
        <div className="mt-1 text-sm leading-6 text-[#667085]">
          {(paper.authorNames ?? []).join("; ") || "作者待确认"}
          {paper.year ? ` · ${paper.year}` : " · 年份待确认"}
          {paper.journal ? ` · ${paper.journal}` : " · 期刊待确认"}
        </div>
        <div className="mt-3 rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 text-sm leading-6">
          <div className="font-semibold text-[#344054]">{plan.problem}</div>
          <div className="mt-1 text-[#667085]">{plan.why}</div>
          <OrganizeProgressChips progress={plan.progress} compact className="mt-3" />
        </div>
        <div className="mt-2 grid gap-2 text-xs leading-5 text-[#667085] sm:grid-cols-2">
          <div className="rounded-md bg-[#fafbf8] px-3 py-2">
            <span className="font-semibold text-[#344054]">本地存储：</span>
            {paper.fileName || "无 PDF 文件名"}
          </div>
          <div className="rounded-md bg-[#fafbf8] px-3 py-2">
            <span className="font-semibold text-[#344054]">归档：</span>
            {folderName}；{tags}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Link href={plan.primaryHref} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
          {plan.primaryAction}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
        <div className="grid grid-cols-2 gap-2">
          {plan.secondaryHref && plan.secondaryAction ? (
            <Link href={plan.secondaryHref} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#cbd5d1] bg-white px-3 py-2 text-sm font-medium text-[#344054] hover:bg-[#f3f5f2]">
              {plan.secondaryAction}
            </Link>
          ) : null}
          <Link href={`/papers/${paper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#cbd5d1] bg-white px-3 py-2 text-sm font-medium text-[#344054] hover:bg-[#f3f5f2]">
            详情
          </Link>
        </div>
      </div>
    </article>
  );
}

function OrganizeProgressChips({
  progress,
  compact = false,
  className = "",
}: {
  progress: OrganizePlan["progress"];
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {progress.map((item) => (
        <span
          key={item.label}
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs ${
            item.done ? "border-[#b9dcd4] bg-[#e7f7f0] text-[#0f766e]" : "border-[#e4e7e2] bg-white text-[#667085]"
          } ${compact ? "py-0.5" : ""}`}
        >
          {item.done ? <Check className="h-3 w-3" aria-hidden /> : <span className="h-1.5 w-1.5 rounded-full bg-[#98a2b3]" aria-hidden />}
          {item.label}
        </span>
      ))}
    </div>
  );
}

function organizePlanForPaper(paper: Paper): OrganizePlan {
  const missing = compactMissingFields(paper);
  const hasPdf = Boolean(paper.storageKey);
  const hasReadableText = paperHasReadableText(paper);
  const needsOcr = paper.ocrStatus === "needs_ocr" || !hasReadableText;
  const hasPendingKeyInfo = Boolean(paper.keyInfoExtractions?.some((item) => item.status === "pending"));
  const hasConfirmedKeyInfo = paperHasConfirmedKeyInfo(paper);
  const hasEvidence = paperHasEvidence(paper);
  const hasKnowledgeNode = paperHasKnowledgeNode(paper);
  const isRead = isReadLikeStatus(paper.status) || isReadLikeStatus(paper.readingStatus);
  const progress = [
    { label: "PDF", done: hasPdf },
    { label: "可读文本", done: hasReadableText && !needsOcr },
    { label: "题录", done: missing.length === 0 },
    { label: "精读字段", done: hasConfirmedKeyInfo },
    { label: "原文证据", done: hasEvidence },
    { label: "知识网络", done: hasKnowledgeNode },
  ];

  if (needsOcr) {
    return {
      stage: "repair",
      stageLabel: paper.ocrStatus === "needs_ocr" ? "处理 OCR" : "重提文本",
      tone: "amber",
      rank: 10,
      problem: paper.ocrStatus === "needs_ocr" ? "PDF 文字层不稳定，后续摘要、矩阵和知识网络容易乱码。" : "还没有稳定的可读文本，AI 精读和本地搜索会失真。",
      why: "修好全文后，系统才能把题名、摘要、证据句和关键字段连接起来。",
      primaryAction: paper.ocrStatus === "needs_ocr" ? "处理 OCR" : "重提全文",
      primaryHref: `/papers/${paper.id}#ocr-action-panel`,
      secondaryAction: "先看 PDF",
      secondaryHref: `/reader?paperId=${paper.id}`,
      progress,
    };
  }

  if (missing.length) {
    return {
      stage: "repair",
      stageLabel: "补题录",
      tone: "amber",
      rank: 20,
      problem: `缺少 ${missing.slice(0, 4).join("、")}，引用、筛选和矩阵可能不完整。`,
      why: "先补齐基础信息，后续 GB/T、APA、文献矩阵和证据链来源才更可靠。",
      primaryAction: "补齐信息",
      primaryHref: `/papers/${paper.id}#metadata-review`,
      secondaryAction: "允许先阅读",
      secondaryHref: `/reader?paperId=${paper.id}`,
      progress,
    };
  }

  if (hasPendingKeyInfo) {
    return {
      stage: "repair",
      stageLabel: "确认 AI",
      tone: "amber",
      rank: 30,
      problem: "AI 已生成主题、理论、方法或结论候选，但还没有人工确认。",
      why: "确认后的内容才会进入正式文献矩阵、知识网络和综述素材，避免错判被继续放大。",
      primaryAction: "确认 AI 判断",
      primaryHref: `/papers/${paper.id}#key-info-review`,
      secondaryAction: "打开原文核对",
      secondaryHref: `/reader?paperId=${paper.id}`,
      progress,
    };
  }

  if (!hasEvidence) {
    return {
      stage: "read",
      stageLabel: "去阅读",
      tone: "green",
      rank: 40,
      problem: "题录和文本基本可用，但还没有保存原文证据句。",
      why: "保存证据句后，观点证据链、知识网络和综述段落都会有可追溯来源。",
      primaryAction: "阅读并摘录",
      primaryHref: `/reader?paperId=${paper.id}`,
      secondaryAction: "看详情",
      secondaryHref: `/papers/${paper.id}`,
      progress,
    };
  }

  if (!hasKnowledgeNode || !hasConfirmedKeyInfo || !isRead) {
    return {
      stage: "organize",
      stageLabel: "整理证据",
      tone: "green",
      rank: 50,
      problem: !hasKnowledgeNode ? "已有证据，但还没有沉淀到知识网络。" : !hasConfirmedKeyInfo ? "已有证据，但关键字段还没进入正式矩阵。" : "已有证据，建议标记精读完成并进入综述比较。",
      why: "这一步会把单篇阅读变成可复用的主题、理论、方法、观点和研究空白线索。",
      primaryAction: !hasKnowledgeNode ? "点亮知识网络" : "整理详情",
      primaryHref: !hasKnowledgeNode ? `/knowledge?q=${encodeURIComponent(displayTitle(paper))}` : `/papers/${paper.id}#key-info-review`,
      secondaryAction: "继续阅读",
      secondaryHref: `/reader?paperId=${paper.id}`,
      progress,
    };
  }

  return {
    stage: "output",
    stageLabel: "可产出",
    tone: "violet",
    rank: 60,
    problem: "这篇文献已具备进入综述素材和矩阵比较的基本条件。",
    why: "可以用于生成文献矩阵、证据链比较、知识网络扩展和综述段落草稿。",
    primaryAction: "进入综述素材",
    primaryHref: `/review?paperId=${paper.id}`,
    secondaryAction: "回到阅读页",
    secondaryHref: `/reader?paperId=${paper.id}`,
    progress,
  };
}

function paperHasReadableText(paper: Paper) {
  if (paper.ocrStatus === "needs_ocr") return false;
  if ((paper._count?.pageTexts ?? 0) > 0) return true;
  const inlineText = `${paper.extractedText || ""}\n${paper.pdfText || ""}`.trim();
  if (inlineText.length >= 500) return true;
  return Boolean(paper.pageTexts?.some((page) => page.content.trim().length >= 120));
}

function paperHasConfirmedKeyInfo(paper: Paper) {
  const officialFields = [
    paper.researchTopic,
    paper.researchMethod,
    paper.researchObject,
    paper.dataSources,
    paper.theoreticalBases,
    paper.mainArguments,
    paper.mainFindings,
    paper.academicContribution,
    paper.researchGaps,
    paper.futureDirections,
  ];
  return officialFields.some((value) => isUsefulFieldValue(value)) || Boolean(paper.keyInfoExtractions?.some((item) => item.status === "confirmed"));
}

function paperHasEvidence(paper: Paper) {
  if ((paper._count?.excerpts ?? 0) > 0 || (paper._count?.evidenceLinks ?? 0) > 0 || (paper._count?.evidences ?? 0) > 0) return true;
  return Boolean(paper.excerpts?.some((excerpt) => excerpt.content.trim().length >= 20));
}

function paperHasKnowledgeNode(paper: Paper) {
  if ((paper._count?.knowledgeNodes ?? 0) > 0) return true;
  return Boolean(paper.knowledgeNodes?.length);
}

function isReadLikeStatus(value?: string | null) {
  return /^(read|done|finished|completed|reviewed|已读|已完成|精读完成)$/i.test(String(value || "").trim());
}

function isUsefulFieldValue(value?: string | null) {
  const text = String(value || "").trim();
  if (!text) return false;
  if (/^(暂缺|未识别|待确认|unknown|null|无|暂无)$/i.test(text)) return false;
  return text.length >= 2;
}

function SelectedFileList({ files, onClear }: { files: SelectedUploadFile[]; onClear: () => void }) {
  if (!files.length) {
    return (
      <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-4 py-3 text-sm leading-6 text-[#667085]">
        尚未选择文件。支持一次选择多个 PDF，或上传包含 PDF 的 ZIP 压缩包；选择后这里会显示文件名和大小。
      </div>
    );
  }

  const pdfCount = files.filter((file) => file.kind === "pdf").length;
  const zipCount = files.filter((file) => file.kind === "zip").length;
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);

  return (
    <div className="rounded-md border border-[#b9dcd4] bg-[#f4fbf8] px-4 py-3">
      <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-sm font-semibold text-[#0f766e]">已选择 {files.length} 个文件</div>
          <div className="mt-1 text-xs text-[#667085]">
            PDF {pdfCount} 个{zipCount ? `，ZIP ${zipCount} 个` : ""}，合计 {formatFileSize(totalSize)}。点击“开始上传”后才会写入文献库。
          </div>
        </div>
        <button type="button" onClick={onClear} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#cbd5d1] bg-white px-3 py-1.5 text-xs font-semibold text-[#344054] hover:bg-[#eef6f3]">
          清空选择
        </button>
      </div>
      <div className="space-y-1 text-sm leading-6 text-[#344054]">
        {files.slice(0, 6).map((file) => (
          <div key={`${file.name}-${file.size}`} className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate">
              <span className="mr-2 rounded bg-white px-1.5 py-0.5 text-xs text-[#0f766e] ring-1 ring-[#b9dcd4]">{file.kind.toUpperCase()}</span>
              {file.name}
            </span>
            <span className="shrink-0 text-xs text-[#667085]">{formatFileSize(file.size)}</span>
          </div>
        ))}
        {files.length > 6 ? <div className="text-xs text-[#667085]">还有 {files.length - 6} 个文件将一起上传。</div> : null}
      </div>
    </div>
  );
}

function ReviewQueueSummary({ papers, onReview }: { papers: Paper[]; onReview: () => void }) {
  const ocrCount = papers.filter((paper) => paper.ocrStatus === "needs_ocr").length;
  const metadataCount = papers.filter((paper) => compactMissingFields(paper).length > 0).length;
  const keyInfoCount = papers.filter((paper) => paper.keyInfoExtractions?.some((item) => item.status === "pending")).length;
  return (
    <Panel className="p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-[#18212f]">识别结果确认队列</h2>
            <Badge tone="amber">{papers.length} 篇待确认</Badge>
          </div>
          <p className="mt-1 text-sm leading-6 text-[#667085]">像系统综述工具一样，先把“不确定项”集中处理。确认后再阅读、进矩阵和知识网络。</p>
        </div>
        <Button variant="secondary" onClick={onReview}>
          只看待确认
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <QueueMetric label="元数据缺项" value={metadataCount} text="作者、期刊、年份或摘要待补" />
        <QueueMetric label="需要 OCR" value={ocrCount} text="避免乱码进入摘要和矩阵" />
        <QueueMetric label="AI 待确认" value={keyInfoCount} text="主题、方法、理论、结论候选" />
      </div>
      <div className="mt-4 grid gap-2 lg:grid-cols-3">
        {papers.slice(0, 3).map((paper) => {
          const ready = paperReadyStatus(paper);
          const missing = compactMissingFields(paper);
          const hasPendingKeyInfo = paper.keyInfoExtractions?.some((item) => item.status === "pending");
          return (
            <Link key={paper.id} href={`/papers/${paper.id}`} className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 hover:bg-[#eef6f3]">
              <div className="line-clamp-2 text-sm font-semibold text-[#18212f]">{displayTitle(paper)}</div>
              <div className="mt-2 flex flex-wrap gap-1">
                <Badge tone={ready.tone}>{ready.label}</Badge>
                {paper.ocrStatus === "needs_ocr" ? <Badge tone="amber">OCR</Badge> : null}
                {missing.slice(0, 4).map((field) => (
                  <Badge key={field} tone="amber">
                    缺{field}
                  </Badge>
                ))}
                {hasPendingKeyInfo ? <Badge tone="green">AI 建议待确认</Badge> : null}
              </div>
              <div className="mt-2 text-xs leading-5 text-[#667085]">{ready.detail}</div>
            </Link>
          );
        })}
      </div>
    </Panel>
  );
}

function QueueMetric({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-[#18212f]">{label}</span>
        <Badge tone={value ? "amber" : "green"}>{value}</Badge>
      </div>
      <p className="mt-2 text-xs leading-5 text-[#667085]">{text}</p>
    </div>
  );
}

function uploadFileKind(name: string): SelectedUploadFile["kind"] {
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.zip$/i.test(name)) return "zip";
  return "other";
}

function formatFileSize(size: number) {
  if (!Number.isFinite(size) || size <= 0) return "未知大小";
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function buildParams(input: { query: string; status: string; tag: string; folderId: string; sort: string }) {
  const params = new URLSearchParams();
  if (input.query) params.set("q", input.query);
  if (input.status) params.set("status", input.status);
  if (input.tag) params.set("tag", input.tag);
  if (input.folderId) params.set("folderId", input.folderId);
  if (input.sort) params.set("sort", input.sort);
  return params;
}

function TabButton({ active, children, onClick }: { active: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-9 rounded-md border px-3 py-2 text-sm font-semibold transition ${
        active ? "border-[#b9dcd4] bg-[#dff2ed] text-[#0f766e]" : "border-[#d9ded7] bg-white text-[#667085] hover:bg-[#f3f5f2]"
      }`}
    >
      {children}
    </button>
  );
}

function ImportNotice({ result, onPaperUpdated }: { result: ImportResult; onPaperUpdated: (paper: Paper) => void }) {
  const imported = result.importedCount ?? result.papers?.length ?? 0;
  return (
    <div className="rounded-md border border-[#b9dcd4] bg-[#eef8f5] p-4 text-sm leading-6 text-[#0f766e]">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="font-semibold">{result.message || `已导入 ${imported} 篇文献。`}</div>
        {imported ? <Badge tone="green">{imported} 篇已入库</Badge> : null}
      </div>
      {imported ? (
        <div className="mt-3 rounded-md border border-[#cfe5df] bg-white px-3 py-2 text-sm leading-6 text-[#344054]">
          <span className="font-semibold text-[#0f766e]">文献没有丢：</span>
          系统已自动放到本页下方的“待确认文献”。先点“确认信息”核对题名、作者、期刊和年份；确认后再点“阅读”进入 PDF 和可读文本。
        </div>
      ) : null}
      {result.processing?.length ? <UploadProcessingQueue items={result.processing} onPaperUpdated={onPaperUpdated} /> : null}
      {result.errors?.length ? (
        <ul className="mt-2 list-disc pl-5 text-[#92400e]">
          {result.errors.map((item) => (
            <li key={`${item.fileName}-${item.error}`}>
              {item.fileName}：{item.error}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function TaskActionStrip({ tasks }: { tasks: WorkbenchTask[] }) {
  return (
    <section className="rounded-md border border-[#cfe6df] bg-[#f7fcfa] p-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-2">
          <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0f766e]" aria-hidden />
          <div>
            <h2 className="font-semibold text-[#18212f]">系统建议你先处理这些</h2>
            <p className="mt-1 text-sm leading-6 text-[#667085]">这里不是普通提醒，而是会影响知识网络、证据链和文献矩阵质量的待办。</p>
          </div>
        </div>
        <Link href="/" className="inline-flex items-center gap-1 text-sm font-medium text-[#0f766e]">
          查看完整工作台
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        {tasks.slice(0, 3).map((task) => (
          <Link key={task.id} href={task.href} className="rounded-md border border-[#d9ded7] bg-white p-3 transition hover:border-[#0f766e] hover:bg-[#fbfdfb]">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={taskPriorityTone(task.priority)}>{taskPriorityLabel(task.priority)}</Badge>
              <Badge tone="neutral">{taskTypeLabel(task.type)}</Badge>
            </div>
            <div className="mt-2 line-clamp-2 text-sm font-semibold leading-5 text-[#18212f]">{task.title}</div>
            {task.paperTitle ? <div className="mt-1 line-clamp-1 text-xs text-[#667085]">{task.paperTitle}</div> : null}
            <div className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-[#0f766e]">
              {task.actionLabel}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function UploadProcessingQueue({ items, onPaperUpdated }: { items: UploadProcessingResult[]; onPaperUpdated: (paper: Paper) => void }) {
  const itemsKey = items.map((item) => item.paperId).join("|");
  const [localState, setLocalState] = useState(() => ({ key: itemsKey, items }));
  const localItems = localState.key === itemsKey ? localState.items : items;

  function handleQuickSaved(updatedItem: UploadProcessingResult, paper: Paper) {
    setLocalState({
      key: itemsKey,
      items: localItems.map((item) => (item.paperId === updatedItem.paperId ? updatedItem : item)),
    });
    onPaperUpdated(paper);
  }

  return (
    <div className="mt-4 space-y-3">
      {localItems.map((item) => {
        const ready = uploadReadyStatus(item);
        return (
        <article key={`${item.paperId}-${item.fileName}`} className="rounded-md border border-[#cfe5df] bg-white p-4 text-[#344054]">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap gap-2">
                <Badge tone={ready.tone}>{ready.label}</Badge>
                <Badge>{item.titleSource}</Badge>
                <Badge tone={item.textQuality.usable ? "green" : "amber"}>文本评分 {item.textQuality.score.toFixed(2)}</Badge>
              </div>
              <h3 className="line-clamp-2 text-base font-semibold leading-6 text-[#18212f]">{item.title}</h3>
              <p className="mt-1 break-all text-xs leading-5 text-[#667085]">原文件：{item.fileName}</p>
              <p className={`mt-3 rounded-md border px-3 py-2 text-sm leading-6 ${readyStatusPanelClass(ready.tone)}`}>
                <span className="font-semibold">入库体检：</span>
                {ready.detail}
                <br />
                <span className="font-semibold">下一步：</span>
                {item.nextAction}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Link
                href={`/papers/${item.paperId}`}
                className="inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-medium text-white transition hover:bg-[#0b5f59]"
              >
                <Check className="h-4 w-4" aria-hidden />
                确认信息
              </Link>
              <Link
                href={`/reader?paperId=${item.paperId}`}
                className="inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-[#cbd5d1] bg-white px-3 py-2 text-sm font-medium text-[#344054] transition hover:bg-[#f3f5f2]"
              >
                <FileText className="h-4 w-4" aria-hidden />
                阅读
              </Link>
            </div>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
              <div className="mb-2 text-xs font-semibold text-[#667085]">处理步骤</div>
              <ol className="space-y-2">
                {item.steps.map((step) => (
                  <li key={step.id} className="flex gap-2 text-sm leading-6">
                    <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ${stepDotClass(step.status)}`} />
                    <span>
                      <span className="font-semibold text-[#18212f]">{step.label}</span>
                      <span className="ml-2 text-xs text-[#667085]">{stepStatusText(step.status)}</span>
                      <br />
                      <span className="text-[#667085]">{step.detail}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
              <div className="mb-2 text-xs font-semibold text-[#667085]">系统读到的元数据</div>
              <div className="space-y-2 text-sm leading-6">
                <MetadataLine label="作者" value={item.metadata.authors} />
                <MetadataLine label="期刊" value={item.metadata.journal} />
                <MetadataLine label="年份" value={item.metadata.year ? String(item.metadata.year) : ""} />
                <MetadataLine label="DOI" value={item.metadata.doi} />
              </div>
              {item.missingFields.length ? (
                <div className="mt-3 rounded-md border border-[#f6d58d] bg-[#fff8e8] px-3 py-2 text-xs leading-5 text-[#92400e]">
                  待补充：{item.missingFields.join("、")}。这些字段不补齐时，引用、矩阵和知识网络都会变弱。
                </div>
              ) : null}
              <QuickMetadataForm key={item.paperId} item={item} onSaved={handleQuickSaved} />
            </div>
          </div>
        </article>
        );
      })}
    </div>
  );
}

function MetadataLine({ label, value }: { label: string; value?: string }) {
  return (
    <div className="grid grid-cols-[44px_minmax(0,1fr)] gap-2">
      <span className="text-[#667085]">{label}</span>
      <span className={value ? "break-words text-[#18212f]" : "text-[#98a2b3]"}>{value || "待识别"}</span>
    </div>
  );
}

function QuickMetadataForm({ item, onSaved }: { item: UploadProcessingResult; onSaved: (item: UploadProcessingResult, paper: Paper) => void }) {
  const [fields, setFields] = useState(() => quickMetadataDefaults(item));
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [message, setMessage] = useState("");
  const [suggestionMessage, setSuggestionMessage] = useState("");
  const [suggestions, setSuggestions] = useState<MetadataSuggestionResponse | null>(null);
  const [checkMessages, setCheckMessages] = useState<MetadataCheckMessage[]>([]);
  const [appliedSuggestionFields, setAppliedSuggestionFields] = useState<MetadataSuggestionField[]>([]);

  const missingFields = quickMetadataVisibleFields(item);
  const confirmedFields = allEditableMetadataFields.filter((field) => !missingFields.includes(field));

  async function loadSuggestions() {
    setSuggesting(true);
    setSuggestionMessage("");
    const response = await fetch(`/api/papers/${item.paperId}/metadata-suggestions`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    setSuggesting(false);

    if (!response.ok) {
      setSuggestionMessage(data.error || "生成建议失败，请稍后重试。");
      return;
    }

    setSuggestions(data as MetadataSuggestionResponse);
    setAppliedSuggestionFields([]);
    setSuggestionMessage("已生成候选建议。你可以逐项采用，不会自动覆盖。");
  }

  function applySuggestion(field: keyof QuickMetadataFields) {
    const value = suggestions?.suggestions?.[field];
    if (value === undefined || value === null || value === "") return;
    setFields((prev) => ({ ...prev, [field]: String(value) }));
    setAppliedSuggestionFields((prev) => (prev.includes(field) ? prev : [...prev, field]));
    setSuggestionMessage(`已把${fieldLabelMap[field]}建议填入表单，保存前还能继续修改。`);
  }

  function applyAllSuggestions() {
    if (!suggestions) return;
    const entries = metadataSuggestionEntries(suggestions);
    if (!entries.length) {
      setSuggestionMessage("没有可采用的稳定建议。");
      return;
    }
    setFields((prev) => {
      const next = { ...prev };
      for (const entry of entries) next[entry.field] = String(entry.value);
      return next;
    });
    setAppliedSuggestionFields(entries.map((entry) => entry.field));
    setSuggestionMessage(`已填入 ${entries.length} 项建议，保存前还能继续修改。`);
  }

  async function saveQuickMetadata(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const localProblems = validateQuickMetadata(fields);
    if (localProblems.length) {
      setCheckMessages(localProblems);
      setMessage("请先修正标红项。");
      return;
    }

    setSaving(true);
    setMessage("");
    const payload = buildQuickMetadataPayload(fields);
    const response = await fetch(`/api/papers/${item.paperId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    setSaving(false);

    if (!response.ok || !data.paper) {
      setMessage(data.error || "保存失败，请稍后重试。");
      return;
    }

    const paper = data.paper as Paper;
    const updatedItem = mergeProcessingWithPaper(item, paper);
    setFields(quickMetadataDefaults(updatedItem));
    setCheckMessages(metadataCheckMessages(updatedItem));
    setSuggestions((prev) => markQuickMetadataSuggestionsAfterSave(prev, updatedItem));
    setAppliedSuggestionFields([]);
    const savedLabels = savedQuickMetadataLabels(updatedItem);
    setMessage(updatedItem.missingFields.length ? `已保存：${savedLabels}。仍有字段建议补充。` : `已保存并检查通过：${savedLabels}。`);
    onSaved(updatedItem, paper);
  }

  return (
    <details className="mt-3 rounded-md border border-[#d9ded7] bg-white p-3" open={item.needsReview || item.missingFields.length > 0}>
      <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">
        {item.needsReview || item.missingFields.length ? "快速补全、采用建议并检查" : "编辑已识别信息"}
      </summary>
      <p className="mt-2 text-xs leading-5 text-[#667085]">
        缺项可以让系统先给建议；已识别的信息也可以改。AI 摘要是草稿，不会被当成原文摘要，保存前请复核。
      </p>
      <form onSubmit={saveQuickMetadata} className="mt-3 space-y-3">
        <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-[#18212f]">系统建议</div>
              <div className="mt-1 text-xs leading-5 text-[#667085]">题名、作者、期刊来自 PDF 线索；摘要可由 AI 生成草稿。</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {suggestions ? (
                <Button type="button" variant="secondary" disabled={suggesting} onClick={applyAllSuggestions}>
                  填入全部建议
                </Button>
              ) : null}
              <Button type="button" variant="secondary" disabled={suggesting} onClick={() => void loadSuggestions()}>
                <Sparkles className="h-4 w-4" aria-hidden />
                {suggesting ? "正在生成..." : "生成建议"}
              </Button>
            </div>
          </div>
          {suggestionMessage ? <div className="mt-2 text-xs leading-5 text-[#667085]">{suggestionMessage}</div> : null}
          {suggestions ? <MetadataSuggestionsPanel suggestions={suggestions} appliedFields={appliedSuggestionFields} onApply={applySuggestion} /> : null}
        </div>

        {missingFields.length ? (
          <div>
            <div className="mb-2 text-xs font-semibold text-[#92400e]">需要确认或补充</div>
            <MetadataFieldGrid fields={missingFields} values={fields} onChange={setFields} />
          </div>
        ) : (
          <div className="rounded-md border border-[#cfe5df] bg-[#f4fbf8] px-3 py-2 text-xs leading-5 text-[#0f766e]">
            系统检查：关键引用字段已补齐。下面仍可展开修改已识别信息。
          </div>
        )}

        <details className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3" open={!missingFields.length}>
          <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">编辑已识别信息</summary>
          <div className="mt-3">
            <MetadataFieldGrid fields={confirmedFields} values={fields} onChange={setFields} />
          </div>
        </details>

        <div>
          <div className="mb-2 text-xs font-semibold text-[#667085]">辅助字段</div>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="DOI（可选）">
              <Input value={fields.doi} onChange={(event) => setFields((prev) => ({ ...prev, doi: event.target.value }))} placeholder="10.xxxx/xxxxx" />
            </Field>
            <Field label="关键词（可选）">
              <Input value={fields.keywords} onChange={(event) => setFields((prev) => ({ ...prev, keywords: event.target.value }))} placeholder="多个关键词用分号分隔" />
            </Field>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={saving} variant="secondary">
            <Check className="h-4 w-4" aria-hidden />
            {saving ? "正在检查..." : "保存并检查"}
          </Button>
          {message ? <span className="text-xs text-[#667085]">{message}</span> : null}
        </div>

        {checkMessages.length ? (
          <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
            <div className="mb-2 text-xs font-semibold text-[#667085]">系统检查结果</div>
            <div className="space-y-1 text-xs leading-5">
              {checkMessages.map((check) => (
                <div key={check.label} className={check.ok ? "text-[#0f766e]" : "text-[#92400e]"}>
                  {check.ok ? "✓" : "!"} {check.label}：{check.detail}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </form>
    </details>
  );
}

function MetadataFieldGrid({
  fields,
  values,
  onChange,
}: {
  fields: QuickMetadataVisibleField[];
  values: QuickMetadataFields;
  onChange: React.Dispatch<React.SetStateAction<QuickMetadataFields>>;
}) {
  if (!fields.length) return <div className="text-xs leading-5 text-[#667085]">暂无需要编辑的字段。</div>;

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {fields.includes("title") ? (
        <Field label="题名">
          <Input value={values.title} onChange={(event) => onChange((prev) => ({ ...prev, title: event.target.value }))} placeholder="文献正式题名" />
        </Field>
      ) : null}
      {fields.includes("authors") ? (
        <Field label="作者">
          <Input value={values.authors} onChange={(event) => onChange((prev) => ({ ...prev, authors: event.target.value }))} placeholder="多位作者用分号分隔" />
        </Field>
      ) : null}
      {fields.includes("journal") ? (
        <Field label="期刊">
          <Input value={values.journal} onChange={(event) => onChange((prev) => ({ ...prev, journal: event.target.value }))} placeholder="期刊或会议名称" />
        </Field>
      ) : null}
      {fields.includes("year") ? (
        <Field label="年份">
          <Input value={values.year} onChange={(event) => onChange((prev) => ({ ...prev, year: event.target.value }))} inputMode="numeric" placeholder="例如 2024" />
        </Field>
      ) : null}
      {fields.includes("abstract") ? (
        <div className="md:col-span-2">
          <Field label="摘要">
            <Textarea value={values.abstract} onChange={(event) => onChange((prev) => ({ ...prev, abstract: event.target.value }))} rows={3} placeholder="可粘贴原文摘要，也可采用 AI 摘要草稿后再修改" />
          </Field>
        </div>
      ) : null}
    </div>
  );
}

function MetadataSuggestionsPanel({
  suggestions,
  appliedFields,
  onApply,
}: {
  suggestions: MetadataSuggestionResponse;
  appliedFields: MetadataSuggestionField[];
  onApply: (field: keyof QuickMetadataFields) => void;
}) {
  const entries = metadataSuggestionEntries(suggestions);
  return (
    <div className="mt-3 space-y-2">
      {suggestions.qualityGate ? <QuickMetadataQualityGate gate={suggestions.qualityGate} /> : null}
      <QuickMetadataDiagnostics diagnostics={suggestions.fieldDiagnostics} />
      {suggestions.warnings?.map((warning) => (
        <div key={warning} className="rounded-md border border-[#f6d58d] bg-[#fff8e8] px-3 py-2 text-xs leading-5 text-[#92400e]">
          {warning}
        </div>
      ))}
      {entries.length ? (
        entries.map((entry) => {
          const applied = appliedFields.includes(entry.field);
          return (
          <div key={entry.field} className={`rounded-md border p-3 ${applied ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#e4e7e2] bg-white"}`}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#667085]">
                  {fieldLabelMap[entry.field]}建议 · {entry.source?.source || "系统识别"} · 置信度 {Math.round((entry.source?.confidence ?? 0.5) * 100)}%
                </div>
                <div className="mt-1 line-clamp-4 break-words text-sm leading-6 text-[#18212f]">{entry.value}</div>
                {entry.source?.reason ? <div className="mt-1 text-xs leading-5 text-[#667085]">{entry.source.reason}</div> : null}
                {applied ? <div className="mt-1 text-xs font-semibold text-[#0f766e]">已填入表单，还未正式保存。</div> : null}
              </div>
              <Button type="button" variant="ghost" className="shrink-0" onClick={() => onApply(entry.field)}>
                {applied ? "重新填入" : "采用"}
              </Button>
            </div>
          </div>
        );
        })
      ) : (
        <div className="rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
          这篇文献暂时没有稳定建议。系统不会编造题名、作者、期刊或 DOI；请先回到 PDF 首页核对，或运行 OCR/重新提取文本后再生成建议。
        </div>
      )}
    </div>
  );
}

function QuickMetadataDiagnostics({ diagnostics }: { diagnostics?: MetadataSuggestionResponse["fieldDiagnostics"] }) {
  if (!diagnostics) return null;
  const items = (Object.entries(diagnostics) as Array<[MetadataSuggestionField, MetadataFieldDiagnostic]>)
    .filter(([, item]) => item.status !== "ready" && item.status !== "kept")
    .slice(0, 6);
  if (!items.length) return null;

  return (
    <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
      <div className="text-xs font-semibold text-[#344054]">字段下一步</div>
      <div className="mt-2 grid gap-2 md:grid-cols-2">
        {items.map(([field, item]) => (
          <div key={field} className={`rounded-md border px-3 py-2 text-xs leading-5 ${quickDiagnosticClass(item.status)}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{item.label || fieldLabelMap[field]}</span>
              <Badge tone={quickDiagnosticTone(item.status)}>{quickDiagnosticStatusLabel(item.status)}</Badge>
            </div>
            <div className="mt-1">{item.message}</div>
            <div className="mt-1 text-[#667085]">{item.nextAction}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function QuickMetadataQualityGate({ gate }: { gate: NonNullable<MetadataSuggestionResponse["qualityGate"]> }) {
  const tone = gate.score >= 86 ? "green" : gate.score >= 68 ? "amber" : "red";
  const className =
    tone === "green"
      ? "border-[#b9dcd4] bg-[#f0fbf6] text-[#0f766e]"
      : tone === "amber"
        ? "border-[#f6d58d] bg-[#fff8e8] text-[#92400e]"
        : "border-[#f4a7a1] bg-[#fff5f4] text-[#b42318]";

  return (
    <div className={`rounded-md border px-3 py-2 text-xs leading-5 ${className}`}>
      <div className="font-semibold">
        元数据可信度 {gate.score} 分 · {gate.label}
      </div>
      <div className="mt-1">{gate.nextAction}</div>
      {gate.blockingFields.length ? <div className="mt-1">必须先处理：{gate.blockingFields.join("、")}</div> : null}
    </div>
  );
}

type QuickMetadataFields = {
  title: string;
  authors: string;
  journal: string;
  year: string;
  doi: string;
  keywords: string;
  abstract: string;
};

type MetadataCheckMessage = {
  label: string;
  ok: boolean;
  detail: string;
};

type QuickMetadataVisibleField = "title" | "authors" | "journal" | "year" | "abstract";
type MetadataSuggestionField = keyof QuickMetadataFields;

type MetadataFieldDiagnostic = {
  status: "ready" | "suggested" | "kept" | "missing" | "blocked";
  label: string;
  message: string;
  nextAction: string;
  source?: string;
  confidence?: number;
  canApply: boolean;
};

type MetadataSuggestionResponse = {
  suggestions: Partial<Record<MetadataSuggestionField, string | number>>;
  sources?: Partial<Record<MetadataSuggestionField, { label: string; source: string; confidence: number; reason: string }>>;
  warnings?: string[];
  reviewReminder?: string;
  qualityGate?: {
    score: number;
    label: string;
    blockingFields: string[];
    warnings: string[];
    nextAction: string;
  };
  fieldDiagnostics?: Partial<Record<MetadataSuggestionField, MetadataFieldDiagnostic>>;
};

type MetadataSuggestionEntry = {
  field: MetadataSuggestionField;
  value: string;
  source?: { label: string; source: string; confidence: number; reason: string };
};

const allEditableMetadataFields: QuickMetadataVisibleField[] = ["title", "authors", "journal", "year", "abstract"];
const fieldLabelMap: Record<MetadataSuggestionField, string> = {
  title: "题名",
  authors: "作者",
  journal: "期刊",
  year: "年份",
  doi: "DOI",
  keywords: "关键词",
  abstract: "摘要",
};

function markQuickMetadataSuggestionsAfterSave(suggestions: MetadataSuggestionResponse | null, item: UploadProcessingResult): MetadataSuggestionResponse | null {
  if (!suggestions) return null;
  const savedValues = quickMetadataDefaults(item);
  const fieldDiagnostics = { ...(suggestions.fieldDiagnostics ?? {}) };
  const fields: MetadataSuggestionField[] = ["title", "authors", "journal", "year", "doi", "keywords", "abstract"];
  for (const field of fields) {
    if (!savedValues[field].trim()) continue;
    const previous = fieldDiagnostics[field];
    fieldDiagnostics[field] = {
      status: "ready",
      label: fieldLabelMap[field],
      message: `${fieldLabelMap[field]}已保存到正式文献信息。`,
      nextAction: "如发现错误，可以在详情页或此处继续修改后保存。",
      source: previous?.source,
      confidence: previous?.confidence,
      canApply: false,
    };
  }
  return { ...suggestions, fieldDiagnostics };
}

function savedQuickMetadataLabels(item: UploadProcessingResult) {
  const savedValues = quickMetadataDefaults(item);
  const fields: MetadataSuggestionField[] = ["title", "authors", "journal", "year", "doi", "keywords", "abstract"];
  const labels = fields.filter((field) => savedValues[field].trim()).map((field) => fieldLabelMap[field]);
  return labels.length ? labels.join("、") : "基础信息";
}

function quickDiagnosticTone(status: MetadataFieldDiagnostic["status"]): BadgeTone {
  if (status === "blocked") return "red";
  if (status === "suggested" || status === "missing") return "amber";
  return "green";
}

function quickDiagnosticStatusLabel(status: MetadataFieldDiagnostic["status"]) {
  return (
    {
      ready: "已确认",
      suggested: "可采用",
      kept: "保留原值",
      missing: "待补",
      blocked: "先处理文本",
    }[status] ?? status
  );
}

function quickDiagnosticClass(status: MetadataFieldDiagnostic["status"]) {
  if (status === "blocked") return "border-[#f4a7a1] bg-[#fff5f4] text-[#b42318]";
  if (status === "suggested" || status === "missing") return "border-[#f6d58d] bg-[#fffaf0] text-[#92400e]";
  return "border-[#cfe5df] bg-[#f4fbf8] text-[#0f766e]";
}

function quickMetadataDefaults(item: UploadProcessingResult): QuickMetadataFields {
  return {
    title: item.title === "待识别文献" ? "" : item.metadata.title || item.title || "",
    authors: item.metadata.authors || "",
    journal: item.metadata.journal || "",
    year: item.metadata.year ? String(item.metadata.year) : "",
    doi: item.metadata.doi || "",
    keywords: item.metadata.keywords || "",
    abstract: item.metadata.abstract || "",
  };
}

function quickMetadataVisibleFields(item: UploadProcessingResult): QuickMetadataVisibleField[] {
  const missing = new Set(item.missingFields);
  const fields: QuickMetadataVisibleField[] = [];
  if (missing.has("题名") || item.title === "待识别文献") fields.push("title");
  if (missing.has("作者")) fields.push("authors");
  if (missing.has("期刊")) fields.push("journal");
  if (missing.has("年份")) fields.push("year");
  if (missing.has("摘要")) fields.push("abstract");
  return fields;
}

function metadataSuggestionEntries(suggestions: MetadataSuggestionResponse): MetadataSuggestionEntry[] {
  const order: MetadataSuggestionField[] = ["title", "authors", "journal", "year", "doi", "keywords", "abstract"];
  const entries: MetadataSuggestionEntry[] = [];
  for (const field of order) {
    const value = suggestions.suggestions?.[field];
    if (value === undefined || value === null || value === "") continue;
    entries.push({ field, value: String(value), source: suggestions.sources?.[field] });
  }
  return entries;
}

function validateQuickMetadata(fields: QuickMetadataFields): MetadataCheckMessage[] {
  const checks: MetadataCheckMessage[] = [];
  if (fields.title.trim() && isWeakDisplayTitle(fields.title, "")) {
    checks.push({ label: "题名", ok: false, detail: "题名看起来像正文句子、机构名或占位文件名，请回到 PDF 首页核对后再保存。" });
  }
  if (fields.year.trim() && !/^(19|20)\d{2}$/.test(fields.year.trim())) {
    checks.push({ label: "年份", ok: false, detail: "年份建议填写四位数字，例如 2024。" });
  }
  if (fields.doi.trim() && !/^10\.\d{4,9}\/\S+$/i.test(fields.doi.trim())) {
    checks.push({ label: "DOI", ok: false, detail: "DOI 格式看起来不完整，可以留空或填写 10.xxxx/xxxxx。" });
  }
  return checks;
}

function buildQuickMetadataPayload(fields: QuickMetadataFields) {
  return {
    title: fields.title.trim() || undefined,
    authors: fields.authors.trim() || undefined,
    journal: fields.journal.trim() || undefined,
    year: fields.year.trim() || "",
    doi: fields.doi.trim() || undefined,
    keywords: fields.keywords.trim() || undefined,
    abstract: fields.abstract.trim() || undefined,
  };
}

function mergeProcessingWithPaper(item: UploadProcessingResult, paper: Paper): UploadProcessingResult {
  const missingFields = compactMissingFields(paper);
  const nextAction = missingFields.length ? `还需要补充 ${missingFields.slice(0, 3).join("、")}；补齐后矩阵和知识网络会更稳。` : "关键字段已补齐，可以进入详情页确认 AI 建议，或直接阅读摘录。";

  return {
    ...item,
    title: displayTitle(paper),
    metadata: {
      ...item.metadata,
      title: paper.title,
      authors: (paper.authorNames ?? []).join("; "),
      journal: paper.journal || undefined,
      year: paper.year || undefined,
      doi: paper.doi || undefined,
      keywords: paper.keywords || undefined,
      abstract: paper.abstract || undefined,
    },
    missingFields,
    needsReview: missingFields.length > 0 || item.ocrStatus === "needs_ocr",
    nextAction,
    steps: item.steps.map((step) => {
      if (step.id === "metadata") {
        return {
          ...step,
          status: missingFields.length ? ("warning" as const) : ("done" as const),
          detail: missingFields.length ? `已保存你补充的信息；仍待补充：${missingFields.join("、")}。` : "你已补齐关键元数据，后续引用、矩阵和知识网络会更可靠。",
        };
      }
      if (step.id === "review") {
        return {
          ...step,
          status: missingFields.length ? ("warning" as const) : ("done" as const),
          detail: nextAction,
        };
      }
      return step;
    }),
  };
}

function metadataCheckMessages(item: UploadProcessingResult): MetadataCheckMessage[] {
  return [
    {
      label: "题名",
      ok: Boolean(item.title && item.title !== "待识别文献"),
      detail: item.title && item.title !== "待识别文献" ? "已可用于文献列表和引用。" : "仍需要填写正式题名。",
    },
    {
      label: "作者",
      ok: Boolean(item.metadata.authors?.trim()),
      detail: item.metadata.authors?.trim() ? "已可用于引用格式生成。" : "仍缺作者，APA/GB/T 引用会不完整。",
    },
    {
      label: "期刊",
      ok: Boolean(item.metadata.journal?.trim()),
      detail: item.metadata.journal?.trim() ? "已可用于筛选和引用。" : "仍缺期刊，文献矩阵会标为待确认。",
    },
    {
      label: "年份",
      ok: Boolean(item.metadata.year),
      detail: item.metadata.year ? "年份格式正常。" : "仍缺年份，排序和引用会受影响。",
    },
    {
      label: "摘要",
      ok: Boolean(item.metadata.abstract && item.metadata.abstract.length >= 40),
      detail: item.metadata.abstract && item.metadata.abstract.length >= 40 ? "摘要长度足够用于 AI 快读复核。" : "摘要过短或缺失，AI 总结和矩阵结论会偏弱。",
    },
  ];
}

function stepDotClass(status: ProcessingStepStatus) {
  if (status === "done") return "bg-[#0f766e]";
  if (status === "failed") return "bg-[#c0261b]";
  if (status === "warning") return "bg-[#d97706]";
  return "bg-[#98a2b3]";
}

function stepStatusText(status: ProcessingStepStatus) {
  return (
    {
      done: "完成",
      warning: "需确认",
      failed: "失败",
      pending: "等待",
    }[status] ?? status
  );
}

function ReviewCard({ paper, processing }: { paper?: Paper; processing?: UploadProcessingResult }) {
  if (!paper) {
    return (
      <div className="mt-5 rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-5 text-sm leading-6 text-[#667085]">
        上传后，这里会显示系统刚识别出的题名、来源和复核建议。
      </div>
    );
  }

  const missingFields = processing?.missingFields ?? compactMissingFields(paper);
  return (
    <div className="mt-5 rounded-md border border-[#e4e7e2] bg-white p-5">
      <div className="mb-3 flex items-center justify-between gap-3 text-xs text-[#667085]">
        <span>{processing?.titleSource || (paper.ocrStatus === "needs_ocr" ? "标题可能来自首页 OCR" : "自动解析结果")}</span>
        <span>{paper.ocrStatus === "needs_ocr" ? "全文仍需 OCR" : "可读文本"}</span>
      </div>
      <h3 className="line-clamp-3 text-base font-semibold leading-6 text-[#18212f]">{displayTitle(paper)}</h3>
      <div className="mt-3 space-y-1 text-sm leading-6 text-[#667085]">
        <div>
          原文件名：<strong className="break-all text-[#18212f]">{paper.fileName || "无 PDF 文件"}</strong>
        </div>
        <div>
          状态：<strong className="text-[#18212f]">{paper.ocrStatus === "needs_ocr" ? "题名可用，全文仍需 OCR" : "已自动处理"}</strong>
        </div>
        {missingFields.length ? (
          <div>
            待确认：<strong className="text-[#92400e]">{missingFields.join("、")}</strong>
          </div>
        ) : null}
        {processing?.nextAction ? (
          <div className="rounded-md bg-[#f4fbf8] px-3 py-2 text-[#0f766e]">
            <strong>下一步：</strong>
            {processing.nextAction}
          </div>
        ) : null}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link
          href={`/papers/${paper.id}`}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-medium text-white transition hover:bg-[#0b5f59]"
        >
          <Check className="h-4 w-4" aria-hidden />
          确认
        </Link>
        <Link
          href={`/papers/${paper.id}`}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-[#cbd5d1] bg-white px-3 py-2 text-sm font-medium text-[#344054] transition hover:bg-[#f3f5f2]"
        >
          <Pencil className="h-4 w-4" aria-hidden />
          修改
        </Link>
      </div>
    </div>
  );
}

function NextTask({ title, action, href, onAction, children }: { title: string; action: string; href?: string; onAction?: () => void; children: React.ReactNode }) {
  return (
    <Panel className="p-5">
      <h3 className="text-base font-semibold text-[#18212f]">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-[#667085]">{children}</p>
      {href ? (
        <Link href={href} className="mt-4 inline-flex text-sm font-semibold text-[#0f766e] hover:underline">
          {action}
        </Link>
      ) : (
        <button type="button" onClick={onAction} className="mt-4 text-left text-sm font-semibold text-[#0f766e] hover:underline">
          {action}
        </button>
      )}
    </Panel>
  );
}

function taskPriorityTone(priority: WorkbenchTask["priority"]) {
  return ({ high: "amber", medium: "green", low: "neutral" } as const)[priority];
}

function taskPriorityLabel(priority: WorkbenchTask["priority"]) {
  return ({ high: "优先处理", medium: "建议处理", low: "可稍后" } as const)[priority];
}

function taskTypeLabel(type: string) {
  return (
    {
      metadata: "补全文献",
      ocr: "文本质量",
      key_info: "确认提取",
      knowledge: "知识网络",
      evidence: "证据链",
      review_matrix: "文献矩阵",
      ai_failed: "解析重试",
    }[type] ?? "待办"
  );
}

function AdvancedTools({
  tags,
  folders,
  status,
  tag,
  folderId,
  sort,
  selectedCount,
  batchTags,
  batchFolderId,
  bibtex,
  busy,
  onStatusChange,
  onTagChange,
  onFolderChange,
  onSortChange,
  onBatchTagsChange,
  onBatchFolderChange,
  onBatchUpdate,
  onRepairTitles,
  onRepairText,
  onDeleteSelected,
  onExportBibtex,
  onExportRis,
  onBibtexChange,
  onImportBibtex,
  onCreateManual,
}: {
  tags: Tag[];
  folders: Folder[];
  status: string;
  tag: string;
  folderId: string;
  sort: string;
  selectedCount: number;
  batchTags: string;
  batchFolderId: string;
  bibtex: string;
  busy: boolean;
  onStatusChange: (value: string) => void;
  onTagChange: (value: string) => void;
  onFolderChange: (value: string) => void;
  onSortChange: (value: string) => void;
  onBatchTagsChange: (value: string) => void;
  onBatchFolderChange: (value: string) => void;
  onBatchUpdate: () => void;
  onRepairTitles: () => void;
  onRepairText: () => void;
  onDeleteSelected: () => void;
  onExportBibtex: () => void;
  onExportRis: () => void;
  onBibtexChange: (value: string) => void;
  onImportBibtex: () => void;
  onCreateManual: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Panel className="p-5">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-[#18212f]">高级功能</h2>
        <p className="mt-1 text-sm text-[#667085]">筛选、批量管理、导出、手动录入和 BibTeX 导入都放在这里。</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-[#344054]">筛选和排序</h3>
          <Select value={status} onChange={(event) => onStatusChange(event.target.value)}>
            <option value="">全部状态</option>
            <option value="processed">已处理</option>
            <option value="to_read">待读</option>
            <option value="reading">阅读中</option>
            <option value="read">已读</option>
            <option value="important">重点阅读</option>
          </Select>
          <Select value={tag} onChange={(event) => onTagChange(event.target.value)}>
            <option value="">全部标签</option>
            {tags.map((item) => (
              <option key={item.id} value={item.name}>
                {item.name}
              </option>
            ))}
          </Select>
          <Select value={folderId} onChange={(event) => onFolderChange(event.target.value)}>
            <option value="">全部文件夹</option>
            {folders.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
          <Select value={sort} onChange={(event) => onSortChange(event.target.value)}>
            <option value="updated">最近更新</option>
            <option value="year">年份</option>
            <option value="journal">期刊</option>
            <option value="title">标题</option>
          </Select>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-[#344054]">批量处理：已选 {selectedCount} 篇</h3>
          <Input value={batchTags} onChange={(event) => onBatchTagsChange(event.target.value)} placeholder="批量添加标签" />
          <Select value={batchFolderId} onChange={(event) => onBatchFolderChange(event.target.value)}>
            <option value="">不变更文件夹</option>
            {folders.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={onBatchUpdate} disabled={busy || !selectedCount}>
              应用
            </Button>
            <Button variant="secondary" onClick={onRepairTitles} disabled={busy || !selectedCount}>
              修复标题
            </Button>
            <Button variant="secondary" onClick={onRepairText} disabled={busy || !selectedCount}>
              重解析文本
            </Button>
            <Button variant="danger" onClick={onDeleteSelected} disabled={busy || !selectedCount}>
              删除选中
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={onExportBibtex}>
              <Download className="h-4 w-4" aria-hidden />
              BibTeX
            </Button>
            <Button variant="secondary" onClick={onExportRis}>
              <Download className="h-4 w-4" aria-hidden />
              RIS
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-[#344054]">手动录入 / BibTeX</h3>
          <form onSubmit={onCreateManual} className="grid gap-2">
            <Input name="title" required placeholder="标题" />
            <Input name="authors" placeholder="作者，多人用分号分隔" />
            <div className="grid grid-cols-2 gap-2">
              <Input name="year" type="number" placeholder="年份" />
              <Input name="doi" placeholder="DOI" />
            </div>
            <Button disabled={busy} variant="secondary" className="w-full">
              新建记录
            </Button>
          </form>
          <Textarea value={bibtex} onChange={(event) => onBibtexChange(event.target.value)} rows={4} placeholder="@article{...}" />
          <Button disabled={busy || !bibtex.trim()} variant="secondary" onClick={onImportBibtex} className="w-full">
            导入 BibTeX
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function PaperRow({
  paper,
  checked,
  onCheckedChange,
  onDelete,
  onQuickUpdate,
}: {
  paper: Paper;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  onDelete: () => void;
  onQuickUpdate: (patch: Record<string, unknown>) => void;
}) {
  const aiSummary = latestPaperAiSummary(paper);
  const ready = paperReadyStatus(paper);
  const nextAction = nextLibraryAction(paper);
  const canMarkRead = paper.status !== "read";
  const canMarkCore = !paper.isCore;
  return (
    <article className="grid gap-3 rounded-md border border-[#d9ded7] bg-white p-4 md:grid-cols-[28px_minmax(0,1fr)_auto] md:items-center">
      <input type="checkbox" className="mt-1" checked={checked} onChange={(event) => onCheckedChange(event.target.checked)} title="勾选后可批量导出、打标签、加入文件夹或删除" />
      <div className="min-w-0">
        <Link href={`/papers/${paper.id}`} className="line-clamp-2 text-base font-semibold leading-6 text-[#18212f] hover:text-[#0f766e]">
          {displayTitle(paper)}
        </Link>
        <p className="mt-1 break-all text-xs text-[#667085]">文件名：{paper.fileName || "无 PDF 文件"}</p>
        <p className="mt-1 text-sm text-[#667085]">
          {(paper.authorNames ?? []).join("; ") || "作者未填写"}
          {paper.year ? ` · ${paper.year}` : ""}
          {paper.journal ? ` · ${paper.journal}` : " · 期刊待识别"}
        </p>
        <div className={`mt-2 rounded-md border px-3 py-2 text-xs leading-5 ${readyStatusPanelClass(ready.tone)}`}>
          <span className="font-semibold text-[#344054]">状态：</span>
          {ready.detail}
          <br />
          <span className="font-semibold text-[#344054]">下一步：</span>
          {nextAction}
          {aiSummary ? (
            <>
              <br />
              <span className="font-semibold text-[#344054]">AI候选（待复核）：</span>
              {aiSummary}
            </>
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge tone={ready.tone}>{ready.label}</Badge>
          <Badge tone={paper.status === "processed" || paper.status === "read" ? "green" : paper.status === "important" ? "red" : "amber"}>{statusLabel(paper.status)}</Badge>
          {paper.ocrStatus === "needs_ocr" ? (
            <Badge tone="amber">
              <AlertTriangle className="mr-1 h-3 w-3" aria-hidden />
              需要 OCR
            </Badge>
          ) : null}
          {(paper.tagNames ?? []).slice(0, 3).map((name) => (
            <Badge key={name}>{name}</Badge>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 md:justify-end">
        {canMarkRead ? (
          <Button variant="secondary" onClick={() => onQuickUpdate({ status: "read", readingStatus: "read" })} title="标为已读后，首页“已读”数量会增加">
            已读
          </Button>
        ) : null}
        {canMarkCore ? (
          <Button variant="secondary" onClick={() => onQuickUpdate({ isCore: true })} title="标为核心文献后，可用于后续重点筛选">
            核心
          </Button>
        ) : null}
        <Link
          href={`/reader?paperId=${paper.id}`}
          className="inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-[#cbd5d1] bg-white px-3 py-2 text-sm font-medium text-[#344054] transition hover:bg-[#f3f5f2]"
          title="进入 PDF 阅读页"
        >
          <FileText className="h-4 w-4" aria-hidden />
          阅读
        </Link>
        <Button variant="danger" onClick={onDelete} title="删除这篇文献，并同步删除本地 PDF、笔记、摘录、翻译和改写">
          <Trash2 className="h-4 w-4" aria-hidden />
          删除
        </Button>
      </div>
    </article>
  );
}

function paperReadyStatus(paper: Paper): ReadyStatus {
  if (paper.ocrStatus === "needs_ocr") {
    return {
      code: "ocr",
      label: "需 OCR",
      tone: "amber",
      detail: "文字层不稳定，先 OCR 或重提全文，避免乱码进入摘要、矩阵和知识网络。",
    };
  }

  const missing = compactMissingFields(paper);
  if (missing.length) {
    return {
      code: "metadata",
      label: "待补信息",
      tone: "amber",
      detail: `缺 ${missing.slice(0, 4).join("、")}。补齐后引用、矩阵和知识网络会更可靠。`,
    };
  }

  if (paper.keyInfoExtractions?.some((item) => item.status === "pending")) {
    return {
      code: "ai",
      label: "待确认 AI",
      tone: "green",
      detail: "AI 已读出主题、方法或结论候选，确认后再进入正式矩阵和知识网络。",
    };
  }

  return {
    code: "ready",
    label: "可精读",
    tone: "green",
    detail: "题名、作者、期刊和文本状态基本可用，可以进入阅读、摘录和证据沉淀。",
  };
}

function uploadReadyStatus(item: UploadProcessingResult): ReadyStatus {
  if (item.ocrStatus === "needs_ocr" || !item.textQuality.usable) {
    return {
      code: "ocr",
      label: "需 OCR",
      tone: "amber",
      detail: "这篇 PDF 的文字层质量不稳，建议先 OCR 或在阅读页重提全文。",
    };
  }

  if (item.missingFields.length) {
    return {
      code: "metadata",
      label: "待补信息",
      tone: "amber",
      detail: `还缺 ${item.missingFields.slice(0, 4).join("、")}。可以点“生成建议”，再逐项采用。`,
    };
  }

  if (item.needsReview) {
    return {
      code: "ai",
      label: "待确认 AI",
      tone: "green",
      detail: "系统已经完成自动识别，建议确认 AI 候选后再纳入矩阵和知识网络。",
    };
  }

  return {
    code: "ready",
    label: "可精读",
    tone: "green",
    detail: "已保存 PDF、提取文本并识别基础信息，可以直接阅读和摘录。",
  };
}

function readyStatusPanelClass(tone: BadgeTone) {
  if (tone === "amber") return "border-[#f6d58d] bg-[#fff8e8] text-[#92400e]";
  if (tone === "red") return "border-[#f4a7a1] bg-[#fff5f4] text-[#b42318]";
  return "border-[#b9dcd4] bg-[#eef8f5] text-[#0f766e]";
}

function latestPaperAiSummary(paper: Paper) {
  if (paper.ocrStatus === "needs_ocr") return "";
  const extractions = paper.keyInfoExtractions ?? [];
  const extraction =
    extractions.find((item) => item.status === "pending" && hasStructuredKeyInfoResult(item.resultJson)) ??
    extractions.find((item) => item.status === "confirmed" && hasStructuredKeyInfoResult(item.resultJson)) ??
    extractions.find((item) => !["superseded", "rejected"].includes(item.status) && hasStructuredKeyInfoResult(item.resultJson));
  if (!extraction?.resultJson) return "";
  try {
    const parsed = JSON.parse(extraction.resultJson) as Record<string, unknown>;
    if (!parsed.sources || !parsed.sourcePolicy) return "";
    const topic = cleanListValue(parsed.researchTopic, "topic", paper.title);
    const method = cleanListValue(parsed.researchMethods, "method", paper.title);
    const finding = cleanListValue(parsed.mainFindings, "finding", paper.title);
    const parts = [
      topic ? `主题：${topic}` : "",
      method ? `方法：${method}` : "",
      finding ? `结论候选：${finding}` : "",
    ].filter(Boolean);
    return parts.join("；").slice(0, 160);
  } catch {
    return "";
  }
}

function hasStructuredKeyInfoResult(resultJson?: string | null) {
  if (!resultJson) return false;
  try {
    const parsed = JSON.parse(resultJson) as { sources?: unknown; sourcePolicy?: unknown };
    return Boolean(parsed.sources && typeof parsed.sources === "object" && parsed.sourcePolicy);
  } catch {
    return false;
  }
}

function cleanListValue(value: unknown, field: "topic" | "method" | "finding" = "topic", title?: string | null) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || /^(未识别|待识别|待人工确认|未可靠识别|unknown|null)/i.test(text)) return "";
  if (/未在摘要、结果或结论段落中找到明确发现|文本质量不足|需要更清晰/.test(text)) return "";
  if (looksLikeWeakAiListValue(text, field, title)) return "";
  return text;
}

function looksLikeWeakAiListValue(value: string, field: "topic" | "method" | "finding", title?: string | null) {
  const normalized = value.replace(/\s+/g, "");
  const normalizedTitle = String(title || "").replace(/\s+/g, "");
  if (normalizedTitle && normalizedTitle.length >= 8 && (normalized.includes(normalizedTitle) || normalizedTitle.includes(normalized))) return field !== "topic";
  if (/^(党的二十大报告指出|近年来|当前|随着|在.*背景下|我国|中国政府|要“|要")/.test(value)) return true;
  if (/DOI|参考文献|作者简介|基金项目|通讯作者|电子政务\s*E-GOVERNMENT|Study\s*&\s*Exploration|Ｓｔｕｄｙ|Ｅｘｐｌｏｒａｔｉｏｎ|sr\s*proof|proof\s*read/i.test(value)) return true;
  if (/大学|学院|研究院|研究所|课题|基金/.test(value)) return true;
  if (/^\d+(\s+\d+){3,}$/.test(value)) return true;
  if (field === "topic" && (value.length > 48 || /[。；;]/.test(value))) return true;
  if (field === "finding") {
    if (value.length < 18) return true;
    if (/^摘\s*要|^摘要[:：]/.test(value)) return true;
    if (!/(研究发现|结果表明|研究表明|本文发现|发现|表明|说明|认为|提出|建议|shows?|suggests?|indicates?|finds?)/i.test(value)) return true;
  }
  return false;
}

function nextLibraryAction(paper: Paper) {
  if (paper.ocrStatus === "needs_ocr") return "先打开详情页运行 OCR 或补录摘要，避免乱码进入知识网络。";
  const missing = compactMissingFields(paper);
  if (missing.length) return `先补齐 ${missing.slice(0, 3).join("、")}。详情页会给出可一键填入的 AI 建议，确认后再进入阅读和矩阵。`;
  if (paper.keyInfoExtractions?.some((item) => item.status === "pending")) return "打开详情页确认 AI 建议，确认后再进入文献矩阵。";
  return "可以直接阅读、摘录，或加入文献矩阵生成综述素材。";
}

function visiblePapers(activeTab: ActiveTab, papers: Paper[], reviewPapers: Paper[], recentPapers: Paper[]) {
  if (activeTab === "review") return reviewPapers.length ? reviewPapers : papers.filter(needsReview);
  if (activeTab === "organize") return recentPapers;
  if (activeTab === "upload") return reviewPapers.length ? reviewPapers.slice(0, 5) : recentPapers;
  if (activeTab === "recent") return recentPapers;
  return papers;
}

function needsReview(paper: Paper) {
  const tagNames = paper.tagNames ?? [];
  return (
    tagNames.includes("待复核") ||
    paper.ocrStatus === "needs_ocr" ||
    compactMissingFields(paper).length > 0 ||
    Boolean(paper.keyInfoExtractions?.some((item) => item.status === "pending"))
  );
}

function compactMissingFields(paper: Paper) {
  const missing: string[] = [];
  if (isWeakDisplayTitle(paper.title, paper.fileName)) missing.push("题名");
  if (!(paper.authorNames ?? []).length) missing.push("作者");
  if (!paper.journal) missing.push("期刊");
  if (!paper.year) missing.push("年份");
  if (!paper.abstract) missing.push("摘要");
  return missing;
}

function displayTitle(paper: Paper) {
  if (!isWeakDisplayTitle(paper.title, paper.fileName)) return paper.title;
  const fallback = cleanFileTitleForDisplay(paper.fileName);
  return fallback ? `题名待确认：${fallback}` : "题名待确认";
}

function isWeakDisplayTitle(title?: string | null, fileName?: string | null) {
  const rawTitle = String(title || "").trim();
  const normalizedTitle = rawTitle.toLowerCase().replace(/[\s_\-().[\]【】《》]/g, "");
  const normalizedFile = String(fileName || "")
    .replace(/\.pdf$/i, "")
    .toLowerCase()
    .replace(/[\s_\-().[\]【】《》]/g, "");
  if (!normalizedTitle) return true;
  if (/待识别文献|未命名文献|unknown|untitled|document|paper|srproofread|proofread/.test(normalizedTitle)) return true;
  if (/摘要|关键词|参考文献|作者简介|基金项目|通讯作者|DOI|CNKI|中国知网|PublicDisclosureAuthorized|allrightsreserved/i.test(normalizedTitle)) return true;
  if (/大学|学院|研究院|实验室|中心|University|College|Institute|Department/i.test(rawTitle) && rawTitle.length < 80) return true;
  if (rawTitle.length > 96 && /(本文|本研究|研究表明|结果表明|指出|认为|提出|构建|包括|发现|当前|随着|This paper|We examine|Results show)/i.test(rawTitle)) return true;
  if (rawTitle.length > 135 && /[，。；;,.]/.test(rawTitle)) return true;
  const digits = normalizedTitle.match(/\d/g)?.length ?? 0;
  const letters = normalizedTitle.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  if (digits / Math.max(normalizedTitle.length, 1) > 0.42 && letters < 18) return true;
  return Boolean(normalizedFile && normalizedTitle === normalizedFile && /(proof|scan|download|fulltext|cnki|caj|正文|全文)/i.test(fileName || ""));
}

function cleanFileTitleForDisplay(fileName?: string | null) {
  const raw = String(fileName || "")
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.pdf$/i, "")
    .replace(/^[0-9a-f]{8}-[0-9a-f-]{27}-/i, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw || /^(sr\s*proof\s*read|proof\s*read|download|fulltext|document|paper|scan|cnki|caj)$/i.test(raw)) return "";
  return raw.length > 80 ? `${raw.slice(0, 80)}...` : raw;
}

function statusLabel(status: string) {
  return (
    {
      processed: "已处理",
      to_read: "待读",
      reading: "阅读中",
      read: "已读",
      important: "重点阅读",
    }[status] ?? status
  );
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
