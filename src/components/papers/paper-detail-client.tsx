"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bot, Check, Download, FileText, Languages, RefreshCw, Save, Sparkles, Trash2 } from "lucide-react";
import { Badge, Button, Field, Input, PageHeader, Panel, PanelHeader, Select, Textarea } from "@/components/ui";
import type { Excerpt, Note, Paper } from "@/components/papers/types";
import { analyzePaperHealth, type PaperHealthReport } from "@/lib/research-intelligence";

type PendingKeyInfo = {
  extractionId: string;
  keyInfo: Record<string, string>;
  sources?: Record<string, KeyInfoSource>;
  sourcePolicy?: string;
};

type KeyInfoSource = {
  label?: string;
  suggestion?: string;
  suggestionConfidence?: number;
  diagnostic?: string;
  sourceSection?: string;
  sourceText?: string;
  confidence?: number;
  evidenceConfidence?: number;
  quality?: string;
  evidenceQuality?: string;
  reason?: string;
  plainExplanation?: string;
  provisionalSuggestion?: string;
  provisionalReason?: string;
  provisionalAction?: string;
  writingUse?: string;
  suggestionType?: string;
  reviewStatus?: "ready_for_review" | "needs_human_review" | "blocked" | string;
  nextAction?: string;
};

type MetadataDraft = {
  title: string;
  authors: string;
  journal: string;
  year: string;
  abstract: string;
  doi: string;
  keywords: string;
};

type MetadataSuggestionSource = {
  label: string;
  source: string;
  confidence: number;
  reason: string;
  url?: string;
};

type MetadataSuggestionResponse = {
  suggestions: Partial<Record<keyof MetadataDraft, string | number>>;
  sources?: Partial<Record<keyof MetadataDraft, MetadataSuggestionSource>>;
  warnings?: string[];
  reviewReminder?: string;
  textQuality?: { usable: boolean; score: number; reason: string };
  openMetadata?: { provider?: string; confidence?: number; url?: string };
  openAccessCandidate?: { url: string; provider?: string; confidence?: number; reminder?: string } | null;
  qualityGate?: {
    score: number;
    label: string;
    blockingFields: string[];
    warnings: string[];
    nextAction: string;
  };
  fieldDiagnostics?: Partial<Record<keyof MetadataDraft, MetadataFieldDiagnostic>>;
};

type MetadataFieldDiagnostic = {
  status: "ready" | "suggested" | "kept" | "missing" | "blocked";
  label: string;
  message: string;
  nextAction: string;
  source?: string;
  confidence?: number;
  canApply: boolean;
};

type CheckMessage = {
  field: string;
  message: string;
  tone: "green" | "amber" | "red";
};

type MissingGuide = {
  reason: string;
  next: string;
};

type FieldEvidenceCandidate = {
  label: string;
  text: string;
  reason: string;
  hrefText: string;
  pageNumber?: number | null;
};

type KeyInfoFlowResult = {
  nodes?: Array<{ id: string; title: string; type: string; status: string }>;
  edgesCreated?: number;
  evidenceSuggestionCount?: number;
  message?: string;
};

type KeyInfoFieldState = "draft" | "accepted" | "edited" | "ignored" | "needs_evidence" | "not_applicable";

type KeyInfoFieldStatus = Record<string, KeyInfoFieldState>;

const keyInfoFields = [
  ["researchTopic", "研究主题"],
  ["researchObject", "研究对象"],
  ["researchRegion", "研究区域"],
  ["dataSources", "数据来源"],
  ["researchMethods", "研究方法"],
  ["theoreticalBases", "理论基础"],
  ["coreVariables", "核心变量"],
  ["researchHypotheses", "研究假设"],
  ["mainArguments", "主要观点"],
  ["secondaryArguments", "次要观点"],
  ["mainFindings", "主要结论"],
  ["academicContribution", "学术贡献"],
  ["researchGaps", "研究空白"],
  ["futureDirections", "发展方向"],
  ["innovations", "创新点"],
  ["limitations", "局限性"],
  ["quotableStatements", "可引用语句"],
  ["relevanceToUser", "相关性"],
] as const;

export function PaperDetailClient({ paperId }: { paperId: string }) {
  const [paper, setPaper] = useState<Paper | null>(null);
  const [busy, setBusy] = useState(false);
  const [sourceText, setSourceText] = useState("");
  const [aiResult, setAiResult] = useState("");
  const [rewriteMode, setRewriteMode] = useState("适合文献综述");
  const [pendingKeyInfo, setPendingKeyInfo] = useState<PendingKeyInfo | null>(null);
  const [readableMode, setReadableMode] = useState<"reader" | "raw">("reader");
  const [metadataDraft, setMetadataDraft] = useState<MetadataDraft>(emptyMetadataDraft);
  const [metadataSuggestions, setMetadataSuggestions] = useState<MetadataSuggestionResponse | null>(null);
  const [metadataCheck, setMetadataCheck] = useState<CheckMessage[]>([]);
  const [metadataActionMessage, setMetadataActionMessage] = useState("");
  const [keyInfoDraft, setKeyInfoDraft] = useState<Record<string, string>>({});
  const [keyInfoFieldStatus, setKeyInfoFieldStatus] = useState<KeyInfoFieldStatus>({});
  const [keyInfoCheck, setKeyInfoCheck] = useState<CheckMessage[]>([]);
  const [keyInfoFlow, setKeyInfoFlow] = useState<KeyInfoFlowResult | null>(null);
  const [keyInfoActionMessage, setKeyInfoActionMessage] = useState("");
  const metadataReviewRef = useRef<HTMLDivElement | null>(null);
  const ocrActionRef = useRef<HTMLDivElement | null>(null);
  const keyInfoReviewRef = useRef<HTMLDetailsElement | null>(null);

  const textBlocks = useMemo(() => formatPaperDetailTextBlocks(paper), [paper]);
  const rawReadableText = useMemo(() => normalizePaperDetailReadableRaw(paper), [paper]);
  const storedPendingKeyInfo = useMemo(() => parsePendingKeyInfo(paper), [paper]);
  const activeKeyInfo = pendingKeyInfo ?? storedPendingKeyInfo;
  const isTheoryOnlyPaper = useMemo(() => (paper ? isLikelyNonVariablePaper(paper) : false), [paper]);
  const visibleKeyInfoFields = useMemo(
    () => (isTheoryOnlyPaper ? keyInfoFields.filter(([field]) => field !== "coreVariables") : keyInfoFields),
    [isTheoryOnlyPaper],
  );
  const liveMetadataCheck = useMemo(() => checkMetadataDraft(metadataDraft), [metadataDraft]);

  function syncPaperState(nextPaper: Paper) {
    setPaper(nextPaper);
    const metadata = paperToMetadataDraft(nextPaper);
    setMetadataDraft(metadata);
    setMetadataCheck(checkMetadataDraft(metadata));
    const pending = parsePendingKeyInfo(nextPaper);
    const keyInfo = buildKeyInfoDraft(nextPaper, pending);
    const fieldStatus = buildKeyInfoFieldStatus(keyInfo, pending, nextPaper);
    setKeyInfoDraft(keyInfo);
    setKeyInfoFieldStatus(fieldStatus);
    setKeyInfoCheck(checkKeyInfoDraft(keyInfo, fieldStatus));
  }

  async function load() {
    const response = await fetch(`/api/papers/${paperId}`);
    if (response.ok) syncPaperState((await response.json()).paper);
  }

  useEffect(() => {
    void fetch(`/api/papers/${paperId}`)
      .then((response) => response.json())
      .then((data) => syncPaperState(data.paper));
  }, [paperId]);

  function updateMetadataDraft(field: keyof MetadataDraft, value: string) {
    setMetadataDraft((prev) => ({ ...prev, [field]: value }));
    setMetadataCheck([]);
  }

  async function generateMetadataSuggestions() {
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}/metadata-suggestions`, { method: "POST" });
    const data = await response.json().catch(() => null);
    setBusy(false);
    if (response.ok) {
      setMetadataSuggestions(data);
      scrollToMetadataReview();
      setMetadataActionMessage("已生成字段建议。先逐项采用或修改，再点击“保存并检查”正式入库。");
      setAiResult(data?.reviewReminder || "已生成基础信息建议。请先检查来源，再保存。");
    } else {
      setMetadataActionMessage(data?.error || "生成基础信息建议失败。");
      setAiResult(data?.error || "生成基础信息建议失败。");
    }
  }

  function scrollToMetadataReview() {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const target = metadataReviewRef.current ?? document.getElementById("metadata-review");
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
        if (window.location.hash !== "#metadata-review") window.history.replaceState(null, "", "#metadata-review");
      });
    });
  }

  function scrollToMetadataField(field: keyof MetadataDraft) {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const target = metadataReviewRef.current ?? document.getElementById("metadata-review");
        const input = document.getElementById(`metadata-${field}`);
        (input ?? target)?.scrollIntoView({ behavior: "smooth", block: "center" });
        if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) input.focus();
        if (window.location.hash !== "#metadata-review") window.history.replaceState(null, "", "#metadata-review");
      });
    });
  }

  function scrollToOcrAction() {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const target = ocrActionRef.current ?? document.getElementById("ocr-action-panel");
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
        if (window.location.hash !== "#ocr-action-panel") window.history.replaceState(null, "", "#ocr-action-panel");
      });
    });
  }

  function applyMetadataSuggestion(field: keyof MetadataDraft) {
    const value = metadataSuggestions?.suggestions?.[field];
    if (value === undefined || value === null || value === "") return;
    updateMetadataDraft(field, String(value));
    scrollToMetadataField(field);
    setMetadataActionMessage(`已把“${metadataFieldLabel(field)}”建议填入表单。它还没有正式保存，请核对来源后点击“保存并检查”。`);
    setAiResult(`已采用“${metadataFieldLabel(field)}”建议到草稿。下一步：核对输入框内容，再点击“保存并检查”。`);
  }

  function applyMissingMetadataSuggestions() {
    if (!metadataSuggestions?.suggestions) return;
    const fieldsToApply = metadataDraftFields.filter((field) => {
      const value = metadataSuggestions.suggestions[field];
      return !metadataDraft[field]?.trim() && value !== undefined && value !== null && value !== "";
    });
    setMetadataDraft((prev) => {
      const next = { ...prev };
      for (const field of fieldsToApply) {
        const value = metadataSuggestions.suggestions[field];
        if (value !== undefined && value !== null && value !== "") next[field] = String(value);
      }
      return next;
    });
    setMetadataCheck([]);
    if (fieldsToApply.length) scrollToMetadataField(fieldsToApply[0]);
    else scrollToMetadataReview();
    setMetadataActionMessage(fieldsToApply.length ? `已填入 ${fieldsToApply.length} 个空缺字段。请逐项复核后点击“保存并检查”。` : "没有新的空缺字段可填入；仍为空的字段需要人工核对、OCR 或标记为暂缺。");
    setAiResult(fieldsToApply.length ? `已批量填入 ${fieldsToApply.length} 个基础信息草稿。下一步：从第一个字段开始核对并保存。` : "系统没有找到可直接填入的新字段；请查看每个空字段下方的原因和下一步。");
  }

  async function saveMetadataDraft() {
    const checks = checkMetadataDraft(metadataDraft);
    setMetadataCheck(checks);
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: metadataDraft.title,
        authors: metadataDraft.authors,
        journal: metadataDraft.journal,
        year: metadataDraft.year,
        abstract: metadataDraft.abstract,
        doi: metadataDraft.doi,
        keywords: metadataDraft.keywords,
      }),
    });
    const data = await response.json().catch(() => null);
    setBusy(false);
    if (response.ok) {
      const savedDraft = paperToMetadataDraft(data.paper);
      const updatedChecks = checkMetadataDraft(savedDraft);
      syncPaperState(data.paper);
      setMetadataSuggestions((prev) => markMetadataSuggestionsAfterSave(prev, savedDraft, updatedChecks));
      const unresolved = updatedChecks.filter((item) => item.tone !== "green");
      const message = unresolved.length
        ? `已保存。仍需处理：${unresolved.map((item) => item.field).join("、")}。这些字段会继续保留提醒。`
        : "已保存并检查通过。基础信息可用于阅读、引用、知识网络和文献矩阵。";
      setMetadataActionMessage(message);
      setAiResult(message);
    } else {
      setMetadataActionMessage(data?.error || "保存基础信息失败。");
      setAiResult(data?.error || "保存基础信息失败。");
    }
  }

  function updateKeyInfoDraft(field: string, value: string) {
    setKeyInfoDraft((prev) => ({ ...prev, [field]: value }));
    setKeyInfoFieldStatus((prev) => ({ ...prev, [field]: "edited" }));
    setKeyInfoCheck([]);
    setKeyInfoActionMessage(`已修改“${keyInfoFieldLabel(field)}”。保存并检查后才会进入正式知识网络和矩阵。`);
  }

  function applyKeyInfoSuggestion(field: string, visibleSuggestion?: string) {
    const suggestion = cleanDisplayValue(visibleSuggestion ?? activeKeyInfo?.keyInfo[field]);
    if (!suggestion) {
      setKeyInfoActionMessage(`“${keyInfoFieldLabel(field)}”当前没有可直接采用的建议，系统已保留原因说明。`);
      return;
    }
    const nextDraft = { ...keyInfoDraft, [field]: suggestion };
    const nextStatus: KeyInfoFieldStatus = { ...keyInfoFieldStatus, [field]: "accepted" };
    setKeyInfoDraft(nextDraft);
    setKeyInfoFieldStatus(nextStatus);
    setKeyInfoCheck(checkKeyInfoDraft(buildKeyInfoSavePayload(nextDraft, nextStatus), nextStatus));
    setKeyInfoActionMessage(`已把“${keyInfoFieldLabel(field)}”写入草稿。请快速核对来源，确认无误后点“保存并检查”。`);
    scrollToKeyInfoField(field);
  }

  function markKeyInfoNeedsEvidence(field: string) {
    const nextStatus: KeyInfoFieldStatus = { ...keyInfoFieldStatus, [field]: "needs_evidence" };
    setKeyInfoFieldStatus(nextStatus);
    setKeyInfoCheck(checkKeyInfoDraft(buildKeyInfoSavePayload(keyInfoDraft, nextStatus), nextStatus));
    setKeyInfoActionMessage(`已把“${keyInfoFieldLabel(field)}”标记为需补证据。它不会进入正式矩阵，直到你补充原文依据。`);
    scrollToKeyInfoField(field);
  }

  function markKeyInfoEdited(field: string) {
    const nextStatus: KeyInfoFieldStatus = { ...keyInfoFieldStatus, [field]: "edited" };
    setKeyInfoFieldStatus(nextStatus);
    setKeyInfoCheck(checkKeyInfoDraft(buildKeyInfoSavePayload(keyInfoDraft, nextStatus), nextStatus));
    setKeyInfoActionMessage(`“${keyInfoFieldLabel(field)}”已进入人工修改状态。你可以直接编辑文本后保存。`);
    scrollToKeyInfoField(field);
  }

  function ignoreKeyInfoField(field: string) {
    const nextDraft = { ...keyInfoDraft, [field]: "" };
    const nextStatus: KeyInfoFieldStatus = { ...keyInfoFieldStatus, [field]: "ignored" };
    setKeyInfoDraft(nextDraft);
    setKeyInfoFieldStatus(nextStatus);
    setKeyInfoCheck(checkKeyInfoDraft(buildKeyInfoSavePayload(nextDraft, nextStatus), nextStatus));
    setKeyInfoActionMessage(`已忽略“${keyInfoFieldLabel(field)}”。系统不会把它写入知识网络、证据链或矩阵。`);
    scrollToKeyInfoField(field);
  }

  function markKeyInfoNotApplicable(field: string) {
    const nextDraft = { ...keyInfoDraft, [field]: "" };
    const nextStatus: KeyInfoFieldStatus = { ...keyInfoFieldStatus, [field]: "not_applicable" };
    setKeyInfoDraft(nextDraft);
    setKeyInfoFieldStatus(nextStatus);
    setKeyInfoCheck(checkKeyInfoDraft(buildKeyInfoSavePayload(nextDraft, nextStatus), nextStatus));
    setKeyInfoActionMessage(`已把“${keyInfoFieldLabel(field)}”标记为不适用。它会从正式整理清单中排除。`);
    scrollToKeyInfoField(field);
  }

  function applyAllKeyInfoSuggestions() {
    if (!paper) return;
    const organized = organizeKeyInfoSuggestions(paper, activeKeyInfo, keyInfoDraft, keyInfoFieldStatus);
    setKeyInfoDraft(organized.draft);
    setKeyInfoFieldStatus(organized.statuses);
    setKeyInfoCheck(checkKeyInfoDraft(buildKeyInfoSavePayload(organized.draft, organized.statuses), organized.statuses));
    setKeyInfoActionMessage(
      `已整理 AI 建议：采用 ${organized.acceptedCount} 项，标记需补证据 ${organized.needsEvidenceCount} 项，标记不适用 ${organized.notApplicableCount} 项。下一步请人工扫一遍黄色项，再保存并检查。`,
    );
    if (organized.firstActionableField) scrollToKeyInfoField(organized.firstActionableField);
    else scrollToKeyInfoReview();
  }

  async function saveKeyInfoDraft() {
    const savePayload = buildKeyInfoSavePayload(keyInfoDraft, keyInfoFieldStatus);
    const checks = checkKeyInfoDraft(savePayload, keyInfoFieldStatus);
    setKeyInfoCheck(checks);
    const blockers = checks.filter((item) => item.tone === "red");
    if (blockers.length) {
      const message = `保存已暂停：${blockers.map((item) => item.field).join("、")} 没有通过质量门。请先修改成学术判断，或标记为“需补证据 / 不适用 / 忽略”后再保存。`;
      setKeyInfoActionMessage(message);
      setAiResult(message);
      return;
    }
    setBusy(true);
    const response = activeKeyInfo
      ? await fetch(`/api/papers/${paperId}/key-info/confirm`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ extractionId: activeKeyInfo.extractionId, keyInfo: savePayload }),
        })
      : await fetch(`/api/papers/${paperId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(keyInfoDraftToPatch(savePayload)),
        });
    const data = await response.json().catch(() => null);
    setBusy(false);
    if (response.ok) {
      setPendingKeyInfo(null);
      setKeyInfoFlow(data?.networkUpdates ?? null);
      await load();
      const filteredFields = Array.isArray(data?.filteredFields) ? data.filteredFields : [];
      const filteredMessage = filteredFields.length
        ? `后端质量门拦截了 ${filteredFields.map((item: { label?: string }) => item.label).filter(Boolean).join("、")}，这些内容没有进入正式字段。`
        : "";
      const polishedFields = Array.isArray(data?.polishedFields) ? data.polishedFields : [];
      const polishedMessage = polishedFields.length
        ? `系统已把 ${polishedFields.map((item: { label?: string }) => item.label).filter(Boolean).join("、")} 压缩成学术判断短句；原文依据仍保留在证据区。`
        : "";
      const message =
        [data?.networkUpdates?.message, polishedMessage, filteredMessage].filter(Boolean).join(" ") ||
        (checks.some((item) => item.tone !== "green") ? "关键内容已保存。仍有黄色项目需要继续补证据或人工复核。" : "关键内容已确认保存，可进入文献矩阵、知识网络和证据链。");
      setKeyInfoActionMessage(message);
      setAiResult(message);
    } else {
      const message = data?.error || "保存关键内容失败。";
      setKeyInfoActionMessage(message);
      setAiResult(message);
    }
  }

  async function saveMetadata(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...Object.fromEntries(form.entries()),
        isFavorite: form.get("isFavorite") === "on",
        isCore: form.get("isCore") === "on",
      }),
    });
    setBusy(false);
    if (response.ok) syncPaperState((await response.json()).paper);
  }

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const body = Object.fromEntries(new FormData(formElement).entries());
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (response.ok) {
      formElement.reset();
      await load();
    }
  }

  async function addExcerpt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const body = Object.fromEntries(new FormData(formElement).entries());
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}/excerpts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, isKeySentence: true }),
    });
    setBusy(false);
    if (response.ok) {
      formElement.reset();
      await load();
    }
  }

  async function extractText() {
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}/extract-text`, { method: "POST" });
    const data = await response.json().catch(() => null);
    setBusy(false);
    if (response.ok) {
      setAiResult(data?.quality?.usable ? "文本已重新提取，质量可用于基础解析。" : `文本仍需 OCR 或人工补录：${data?.quality?.reason ?? ""}`);
      await load();
    } else {
      setAiResult(data?.error || "文本提取失败。");
    }
  }

  async function runOcr() {
    setBusy(true);
    setAiResult("正在运行 OCR。首次识别中英文可能会下载语言数据，请稍等...");
    const response = await fetch(`/api/papers/${paperId}/ocr`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ maxPages: 5 }),
    });
    const data = await response.json().catch(() => null);
    setBusy(false);
    if (response.ok) {
      setAiResult(
        [
          data?.reviewReminder || "OCR 已完成。",
          data?.ocr?.averageConfidence ? `平均置信度：${Number(data.ocr.averageConfidence).toFixed(1)}` : null,
          data?.ocr?.quality?.reason ? `文本质量：${data.ocr.quality.reason}` : null,
        ]
          .filter(Boolean)
          .join("\n"),
      );
      await load();
    } else {
      setAiResult(data?.error || "OCR 失败。请确认已安装 pdftoppm，或降低页数后重试。");
      await load();
    }
  }

  function handleHealthOcrAction() {
    scrollToOcrAction();
    if (!busy && paper?.storageKey) void runOcr();
  }

  async function runTranslate() {
    if (!sourceText.trim()) return;
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}/translations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceText, sourceLang: "en", targetLang: "zh" }),
    });
    const data = await response.json();
    setBusy(false);
    if (response.ok) {
      const aiMessage = data.ai?.message ? `AI 状态：${data.ai.message}` : data.ai?.provider ? `AI 状态：${data.ai.provider}${data.ai.fallback ? " 已回退" : " 已返回真实模型结果"}` : "";
      setAiResult([data.translation.translatedText, aiMessage, `提示：${data.reviewReminder}`].filter(Boolean).join("\n\n"));
      await load();
    }
  }

  async function runRewrite() {
    if (!sourceText.trim()) return;
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}/rewrites`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceText, mode: rewriteMode, language: "zh" }),
    });
    const data = await response.json();
    setBusy(false);
    if (response.ok) {
      setAiResult(`${data.rewrite.rewrittenText}\n\n改写理由：${data.rewrite.reason ?? ""}\n来源：${data.rewrite.sourceCitation ?? ""}\n状态：AI 草稿，需要人工审核`);
      await load();
    }
  }

  async function extractKeyInfo() {
    setBusy(true);
    const response = await fetch(`/api/papers/${paperId}/key-info`, { method: "POST" });
    const data = await response.json();
    setBusy(false);
    if (response.ok) {
      const nextPending = normalizePendingKeyInfo(data.extraction.id, data.keyInfo);
      setPendingKeyInfo(nextPending);
      if (paper) {
        const draft = buildKeyInfoDraft(paper, nextPending);
        const fieldStatus = buildKeyInfoFieldStatus(draft, nextPending, paper);
        const organized = organizeKeyInfoSuggestions(paper, nextPending, draft, fieldStatus);
        setKeyInfoDraft(organized.draft);
        setKeyInfoFieldStatus(organized.statuses);
        setKeyInfoCheck(checkKeyInfoDraft(buildKeyInfoSavePayload(organized.draft, organized.statuses), organized.statuses));
        const firstActionableField = organized.firstActionableField;
        if (firstActionableField) {
          window.setTimeout(() => scrollToKeyInfoField(firstActionableField), 80);
        }
      }
      const count = countKeyInfoSuggestions(nextPending);
      const message = `已生成 ${count} 项关键内容建议，并已自动整理成“可采用 / 需补证据 / 不适用”。下一步：核对黄色项，再点“保存并检查”。`;
      setKeyInfoActionMessage(message);
      setAiResult(data.reviewReminder || message);
      if (!paper) scrollToKeyInfoReview();
    } else {
      const message = data?.error || "生成关键内容建议失败。请先确认 PDF 文本是否可读，或到阅读页重提全文/OCR。";
      setKeyInfoActionMessage(message);
      setAiResult(message);
      scrollToKeyInfoReview();
    }
  }

  async function rerunDeepAiReview() {
    const startMessage = "正在用真实 AI 重新精读这篇文献：会重看摘要、方法、理论、变量、结论、创新、局限和证据候选。";
    setKeyInfoActionMessage(startMessage);
    setAiResult(startMessage);
    scrollToKeyInfoReview();
    await extractKeyInfo();
  }

  function scrollToKeyInfoReview() {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const target = keyInfoReviewRef.current ?? document.getElementById("key-info-review");
        if (target instanceof HTMLDetailsElement) target.open = true;
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
        if (window.location.hash !== "#key-info-review") window.history.replaceState(null, "", "#key-info-review");
      });
    });
  }

  function scrollToKeyInfoField(field: string) {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const container = keyInfoReviewRef.current ?? document.getElementById("key-info-review");
        if (container instanceof HTMLDetailsElement) container.open = true;
        const target = document.querySelector(`[data-field="${field}"]`);
        (target ?? container)?.scrollIntoView({ behavior: "smooth", block: "center" });
        if (window.location.hash !== "#key-info-review") window.history.replaceState(null, "", "#key-info-review");
      });
    });
  }

  async function confirmKeyInfo() {
    await saveKeyInfoDraft();
  }

  async function deletePaper() {
    if (!confirm("确认删除这篇文献及其笔记、摘录、翻译和改写记录？")) return;
    const response = await fetch(`/api/papers/${paperId}`, { method: "DELETE" });
    if (response.ok) window.location.href = "/library";
  }

  if (!paper) return <div className="p-8 text-sm text-[#667085]">正在加载文献...</div>;
  const currentMetadataCheck = metadataCheck.length ? metadataCheck : liveMetadataCheck;
  const metadataIssueCount = currentMetadataCheck.filter((item) => item.tone !== "green").length;
  const keyInfoIssueCount = keyInfoCheck.filter((item) => item.tone !== "green").length;
  const healthReport = analyzePaperHealth(paper);
  const readiness = buildReadinessScore(paper, metadataIssueCount, keyInfoIssueCount, Boolean(activeKeyInfo), textBlocks.length);

  return (
    <>
      <PageHeader
        eyebrow="文献详情"
        title={paper.title}
        description="这里负责把一篇文献整理到可引用、可阅读、可进入矩阵和知识网络的状态。先看体检报告，再确认基础信息和 AI 精读字段。"
        actions={
          <>
            <Button variant="secondary" onClick={rerunDeepAiReview} disabled={busy}>
              <Sparkles className="h-4 w-4" aria-hidden />
              真实 AI 重新精读
            </Button>
            <Link href={`/reader?paperId=${paper.id}`}>
              <Button variant="secondary">
                <FileText className="h-4 w-4" aria-hidden />
                去阅读
              </Button>
            </Link>
            <a href={`/api/export/paper/${paper.id}/markdown`}>
              <Button variant="secondary">
                <Download className="h-4 w-4" aria-hidden />
                导出笔记
              </Button>
            </a>
            <Button variant="danger" onClick={deletePaper}>
              <Trash2 className="h-4 w-4" aria-hidden />
              删除
            </Button>
          </>
        }
      />

      <div className="mx-auto max-w-6xl space-y-5">
        <main className="space-y-5">
          <div ref={ocrActionRef} id="ocr-action-panel" className="scroll-mt-4">
          <Panel className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Badge tone={paper.ocrStatus === "needs_ocr" ? "amber" : "green"}>{paper.ocrStatus === "needs_ocr" ? "需要 OCR/人工补录" : "已解析"}</Badge>
                  <Badge>{statusLabel(paper.status)}</Badge>
                  {paper.isCore ? <Badge tone="violet">核心文献</Badge> : null}
                  {isTheoryOnlyPaper ? <Badge tone="neutral">理论/综述类：核心变量已隐藏</Badge> : null}
                </div>
                <p className="max-w-3xl text-sm leading-6 text-[#667085]">
                  上传后系统会尝试提取文本、生成摘要、推荐知识网络节点和证据候选。带“待复核”的内容都需要你确认后再进入正式综述材料。
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={extractText} disabled={busy || !paper.storageKey}>
                  <RefreshCw className="h-4 w-4" aria-hidden />
                  重新提取文本
                </Button>
                <Button variant="secondary" onClick={runOcr} disabled={busy || !paper.storageKey}>
                  <FileText className="h-4 w-4" aria-hidden />
                  OCR 识别
                </Button>
              </div>
            </div>
            {paper.ocrStatus === "needs_ocr" ? (
              <div className="mt-4 flex gap-2 rounded-md bg-[#fff8e6] p-3 text-sm leading-6 text-[#92400e]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>这份 PDF 的文字层质量不足，系统不会把乱码继续生成结论。可以点击“OCR 识别”先识别前几页，再生成摘要和关键信息。</span>
              </div>
            ) : null}
          </Panel>
          </div>

          <PaperHealthReportPanel
            report={healthReport}
            busy={busy}
            hasStorageKey={Boolean(paper.storageKey)}
            onFixJournal={() => {
              scrollToMetadataField("journal");
              if (!metadataSuggestions && !busy) void generateMetadataSuggestions();
            }}
            onRunOcr={handleHealthOcrAction}
          />

          <PaperCurrentStepPanel
            paper={paper}
            metadataIssueCount={metadataIssueCount}
            keyInfoIssueCount={keyInfoIssueCount}
            hasPendingKeyInfo={Boolean(activeKeyInfo)}
            hasEvidence={Boolean((paper.excerpts?.length ?? 0) > 0)}
            onFixMetadata={() => {
              scrollToMetadataField("journal");
              if (!metadataSuggestions && !busy) void generateMetadataSuggestions();
            }}
            onReviewKeyInfo={scrollToKeyInfoReview}
          />

          <details className="rounded-md border border-[#d9ded7] bg-white">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">完整整理流程和修复按钮（可选展开）</summary>
            <div className="border-t border-[#e4e7e2] p-4">
              <ReadinessPanel
                paper={paper}
                readiness={readiness}
                actions={{
                  busy,
                  hasStorageKey: Boolean(paper.storageKey),
                  hasMetadataSuggestions: Boolean(metadataSuggestions),
                  metadataSuggestionCount: countMetadataSuggestions(metadataSuggestions),
                  hasPendingKeyInfo: Boolean(activeKeyInfo),
                  keyInfoSuggestionCount: countKeyInfoSuggestions(activeKeyInfo),
                  onGenerateMetadata: generateMetadataSuggestions,
                  onApplyMissingMetadata: applyMissingMetadataSuggestions,
                  onSaveMetadata: saveMetadataDraft,
                  onExtractText: extractText,
                  onRunOcr: runOcr,
                  onExtractKeyInfo: extractKeyInfo,
                  onApplyKeyInfoSuggestions: applyAllKeyInfoSuggestions,
                  onSaveKeyInfo: saveKeyInfoDraft,
                }}
              />
            </div>
          </details>

          {keyInfoFlow ? <KeyInfoFlowResultPanel result={keyInfoFlow} paperId={paper.id} /> : null}

          <details className="rounded-md border border-[#d9ded7] bg-white">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">
              学术解读清单（需要系统帮你按导师思路拆文章时展开）
            </summary>
            <div className="border-t border-[#e4e7e2] p-4">
              <AcademicReadingGuide paper={paper} draft={keyInfoDraft} statuses={keyInfoFieldStatus} />
            </div>
          </details>

          <details className="rounded-md border border-[#d9ded7] bg-white">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">
              标杆论文拆解（想把这篇文章学成自己的选题时展开）
            </summary>
            <div className="border-t border-[#e4e7e2] p-4">
              <PublicationBenchmarkRoadmap paper={paper} draft={keyInfoDraft} statuses={keyInfoFieldStatus} />
            </div>
          </details>

          <details className="rounded-md border border-[#d9ded7] bg-white">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">详细处理步骤：基础信息、AI 字段和整理入口</summary>
            <Panel className="rounded-none border-0 border-t p-4">
            <div className="mb-3 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#18212f]">下一步怎么处理</h2>
                <p className="mt-1 text-sm leading-6 text-[#667085]">先确认基础信息，再确认 AI 提取字段，最后进入阅读、证据链和文献矩阵。</p>
              </div>
              <Badge tone={metadataIssueCount || keyInfoIssueCount || activeKeyInfo ? "amber" : "green"}>
                {metadataIssueCount || keyInfoIssueCount || activeKeyInfo ? "还有待确认" : "可进入综述素材"}
              </Badge>
            </div>
            <div className="grid gap-3 lg:grid-cols-3">
              <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
                <div className="text-sm font-semibold text-[#18212f]">1. 基础信息</div>
                <p className="mt-1 min-h-12 text-sm leading-6 text-[#667085]">
                  {metadataIssueCount ? `还有 ${metadataIssueCount} 项需要补充，主要影响引用、期刊筛选和矩阵质量。` : "题名、作者、期刊、年份和摘要已可用于后续整理。"}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={generateMetadataSuggestions} disabled={busy}>
                    联网补全
                  </Button>
                  <Button variant="secondary" onClick={saveMetadataDraft} disabled={busy}>
                    保存并检查
                  </Button>
                </div>
              </div>
              <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
                <div className="text-sm font-semibold text-[#18212f]">2. AI 提取字段</div>
                <p className="mt-1 min-h-12 text-sm leading-6 text-[#667085]">
                  {activeKeyInfo ? "已有主题、方法、理论和结论候选，确认后才进入知识网络、证据链和矩阵。" : "可以重新提取主题、方法、理论、变量、结论和局限。"}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {activeKeyInfo ? (
                    <Button variant="secondary" onClick={applyAllKeyInfoSuggestions} disabled={busy}>
                      填入建议
                    </Button>
                  ) : null}
                  <Button variant="secondary" onClick={activeKeyInfo ? saveKeyInfoDraft : extractKeyInfo} disabled={busy}>
                    {activeKeyInfo ? "保存并检查" : "重新提取"}
                  </Button>
                </div>
              </div>
              <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
                <div className="text-sm font-semibold text-[#18212f]">3. 进入整理</div>
                <p className="mt-1 min-h-12 text-sm leading-6 text-[#667085]">确认后的内容会变成摘录、证据链、知识网络节点和文献矩阵素材。</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`/reader?paperId=${paper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
                    阅读摘录
                  </Link>
                  <Link href="/evidence" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                    证据链
                  </Link>
                  <Link href="/review" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                    矩阵
                  </Link>
                </div>
              </div>
            </div>
            </Panel>
          </details>

          <div ref={metadataReviewRef} id="metadata-review" className="scroll-mt-4">
            <MetadataReviewPanel
              draft={metadataDraft}
              suggestions={metadataSuggestions}
              checks={currentMetadataCheck}
              actionMessage={metadataActionMessage}
              busy={busy}
              onChange={updateMetadataDraft}
              onGenerateSuggestions={generateMetadataSuggestions}
              onApplySuggestion={applyMetadataSuggestion}
              onApplyMissingSuggestions={applyMissingMetadataSuggestions}
              onSave={saveMetadataDraft}
            />
          </div>

          <details ref={keyInfoReviewRef} id="key-info-review" className="scroll-mt-4 rounded-md border border-[#d9ded7] bg-white" open={Boolean(activeKeyInfo) || keyInfoIssueCount > 0}>
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">第 2 步：确认主题、方法和结论</summary>
            <Panel className="rounded-none border-0 border-t">
            <PanelHeader
              title="自动提取结果"
              action={
                <div className="flex flex-wrap items-center gap-2">
                  {activeKeyInfo ? (
                    <Button onClick={applyAllKeyInfoSuggestions} disabled={busy}>
                      <Sparkles className="h-4 w-4" aria-hidden />
                      采用可用建议
                    </Button>
                  ) : null}
                  {activeKeyInfo ? (
                    <Button variant="secondary" onClick={saveKeyInfoDraft} disabled={busy}>
                      <Check className="h-4 w-4" aria-hidden />
                      保存并检查
                    </Button>
                  ) : (
                    <Button onClick={extractKeyInfo} disabled={busy}>
                      <Sparkles className="h-4 w-4" aria-hidden />
                      生成 AI 建议
                    </Button>
                  )}
                  {activeKeyInfo ? (
                    <details className="relative">
                      <summary className="list-none rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#f6f8f5]">
                        高级
                      </summary>
                      <div className="absolute right-0 z-20 mt-2 w-56 rounded-md border border-[#d9ded7] bg-white p-2 shadow-lg">
                        <Button className="w-full justify-start" variant="ghost" onClick={rerunDeepAiReview} disabled={busy}>
                          <Sparkles className="h-4 w-4" aria-hidden />
                          重新精读并覆盖建议
                        </Button>
                      </div>
                    </details>
                  ) : null}
                </div>
              }
            />
            <KeyInfoReviewOverview
              paper={paper}
              pending={activeKeyInfo}
              draft={keyInfoDraft}
              statuses={keyInfoFieldStatus}
              onApplyAll={applyAllKeyInfoSuggestions}
              onSave={saveKeyInfoDraft}
              busy={busy}
            />
            <KeyInfoActionMessage message={keyInfoActionMessage} />
            {activeKeyInfo ? <div className="border-b border-[#e4e7e2] bg-[#fff8e6] px-4 py-3 text-sm text-[#92400e]">AI 建议已生成，确认前不会覆盖正式字段。黄色卡片表示正式字段还需要你确认；“需补证据”和“不适用”不会进入正式矩阵。</div> : null}
            <CheckSummary messages={keyInfoCheck} />
            <div className="grid gap-3 p-4 md:grid-cols-2">
              {visibleKeyInfoFields.map(([key, label]) => {
                const officialValue = readPaperField(paper, key);
                const trustedOfficialValue = trustedKeyInfoValue(key, officialValue);
                const rawSuggestion = fieldSuggestion(key, paper, keyInfoSuggestionValue(activeKeyInfo, key));
                const suggestion = isAdoptableKeyInfoSuggestion(key, rawSuggestion, activeKeyInfo?.sources?.[key]) ? rawSuggestion : "";
                return (
                  <InfoCard
                    key={key}
                    paperId={paper.id}
                    fieldKey={key}
                    label={label}
                    value={trustedOfficialValue}
                    suggestion={suggestion}
                    source={activeKeyInfo?.sources?.[key]}
                    evidenceCandidate={keyInfoEvidenceCandidate(key, paper, activeKeyInfo?.sources?.[key])}
                    status={keyInfoFieldStatus[key] ?? "draft"}
                    draftValue={keyInfoDraft[key] ?? trustedOfficialValue ?? suggestion ?? ""}
                    onChange={(value) => updateKeyInfoDraft(key, value)}
                    onAccept={suggestion ? () => applyKeyInfoSuggestion(key, suggestion) : undefined}
                    onEdit={() => markKeyInfoEdited(key)}
                    onIgnore={() => ignoreKeyInfoField(key)}
                    onNeedsEvidence={() => markKeyInfoNeedsEvidence(key)}
                    onNotApplicable={() => markKeyInfoNotApplicable(key)}
                  />
                );
              })}
            </div>
            </Panel>
          </details>

          <details className="rounded-md border border-[#d9ded7] bg-white">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">PDF 与可读文本（可选查看）</summary>
            <Panel className="rounded-none border-0 border-t">
            <PanelHeader
              title="PDF 与可读文本"
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/reader?paperId=${paper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#0b5f59]">
                    进入舒适阅读
                  </Link>
                  <div className="flex rounded-md border border-[#cbd5d1] bg-white p-1">
                    <button
                      type="button"
                      className={`rounded px-3 py-1.5 text-sm ${readableMode === "reader" ? "bg-[#0f766e] text-white" : "text-[#344054]"}`}
                      onClick={() => setReadableMode("reader")}
                    >
                      阅读版
                    </button>
                    <button
                      type="button"
                      className={`rounded px-3 py-1.5 text-sm ${readableMode === "raw" ? "bg-[#0f766e] text-white" : "text-[#344054]"}`}
                      onClick={() => setReadableMode("raw")}
                    >
                      原始提取
                    </button>
                  </div>
                </div>
              }
            />
            <div className="grid gap-4 p-4">
              <div className="min-h-[520px] overflow-hidden rounded-md border border-[#d9ded7] bg-[#f1f3ef]">
                {paper.storageKey ? (
                  <iframe title={paper.title} src={`/api/papers/${paper.id}/file`} className="h-[560px] w-full" />
                ) : (
                  <div className="flex h-[520px] items-center justify-center text-sm text-[#667085]">未上传 PDF</div>
                )}
              </div>
              <div className="thin-scrollbar max-h-[720px] overflow-auto rounded-md border border-[#d9ded7] bg-[#f3f6f1] p-4">
                {readableMode === "raw" && rawReadableText ? (
                  <pre className="min-h-full whitespace-pre-wrap rounded-md border border-[#d9ded7] bg-white px-6 py-5 font-mono text-sm leading-7 text-[#344054] shadow-sm">{rawReadableText}</pre>
                ) : textBlocks.length ? (
                  <article className="mx-auto max-w-[860px] rounded-md border border-[#d9ded7] bg-white px-7 py-8 shadow-sm">
                    <div className="mb-5 rounded-md border border-[#d9ded7] bg-[#f8faf7] px-4 py-3 text-sm leading-6 text-[#667085]">
                      这里是整理后的文本预览，已经尽量合并 PDF 断行和英文断词。需要摘录、翻译或改写时，点击上方“进入舒适阅读”。
                    </div>
                    {textBlocks.map((block, index) =>
                      isDetailPageMarker(block) ? (
                        <div key={`${index}-${block}`} className="my-6 flex items-center gap-3 text-xs font-semibold text-[#667085]">
                          <span className="h-px flex-1 bg-[#e4e7e2]" />
                          <span className="rounded-full border border-[#d9ded7] bg-[#f8faf7] px-3 py-1">{block}</span>
                          <span className="h-px flex-1 bg-[#e4e7e2]" />
                        </div>
                      ) : (
                        <p key={`${index}-${block.slice(0, 16)}`} className="mb-5 whitespace-pre-line break-words text-[16px] leading-8 text-[#263447]">
                          {block}
                        </p>
                      ),
                    )}
                  </article>
                ) : (
                  <p className="rounded-md border border-[#d9ded7] bg-white p-5 text-sm text-[#667085]">暂无可读文本。扫描版 PDF 需要 OCR，或先手动补录摘要。</p>
                )}
              </div>
            </div>
            </Panel>
          </details>

          <details className="rounded-md border border-[#d9ded7] bg-white">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#1f2933]">编辑元数据、标签与状态</summary>
            <form onSubmit={saveMetadata} className="grid gap-4 border-t border-[#e4e7e2] p-4 lg:grid-cols-2">
              <Field label="标题">
                <Input name="title" defaultValue={paper.title} />
              </Field>
              <Field label="作者">
                <Input name="authors" defaultValue={(paper.authorNames ?? []).join("; ")} />
              </Field>
              <Field label="年份">
                <Input name="year" type="number" defaultValue={paper.year ?? ""} />
              </Field>
              <Field label="期刊">
                <Input name="journal" defaultValue={paper.journal ?? ""} placeholder="系统会尝试读取，识别不到时可补录" />
              </Field>
              <Field label="DOI">
                <Input name="doi" defaultValue={paper.doi ?? ""} />
              </Field>
              <Field label="关键词">
                <Input name="keywords" defaultValue={paper.keywords ?? ""} />
              </Field>
              <Field label="来源类型">
                <Select name="sourceType" defaultValue={paper.sourceType || "user_upload"}>
                  <option value="user_upload">用户上传</option>
                  <option value="manual_entry">手动录入</option>
                  <option value="doi_lookup">DOI 查询</option>
                  <option value="open_access_link">开放获取链接</option>
                  <option value="external_database_link">外部数据库链接</option>
                </Select>
              </Field>
              <Field label="阅读状态">
                <Select name="status" defaultValue={paper.status}>
                  <option value="processed">已解析</option>
                  <option value="to_read">待读</option>
                  <option value="reading">阅读中</option>
                  <option value="read">已读</option>
                  <option value="important">重点阅读</option>
                </Select>
              </Field>
              <Field label="开放获取链接">
                <Input name="openAccessUrl" defaultValue={paper.openAccessUrl ?? ""} />
              </Field>
              <Field label="数据库/期刊链接">
                <Input name="externalDatabaseUrl" defaultValue={paper.externalDatabaseUrl ?? ""} />
              </Field>
              <Field label="标签">
                <Input name="tags" defaultValue={(paper.tagNames ?? []).join(", ")} />
              </Field>
              <div className="flex items-center gap-5 text-sm text-[#475467]">
                <label className="inline-flex items-center gap-2">
                  <input name="isFavorite" type="checkbox" defaultChecked={paper.isFavorite} /> 收藏
                </label>
                <label className="inline-flex items-center gap-2">
                  <input name="isCore" type="checkbox" defaultChecked={paper.isCore} /> 核心文献
                </label>
              </div>
              <div className="lg:col-span-2 flex justify-end">
                <Button disabled={busy}>
                  <Save className="h-4 w-4" aria-hidden />
                  保存元数据
                </Button>
              </div>
            </form>
          </details>
        </main>

        <details className="rounded-md border border-[#d9ded7] bg-white">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">可选工具：AI 草稿、快速摘录和笔记</summary>
          <aside className="grid gap-5 border-t border-[#e4e7e2] p-4 lg:grid-cols-3">
          <Panel>
            <PanelHeader title="AI 建议（待确认）" />
            <div className="space-y-3 p-4 text-sm leading-6 text-[#667085]">
              <p>系统建议只放在这里做参考，不会自动覆盖正式字段。你确认后，才会进入文献矩阵、知识网络和证据链。</p>
              {activeKeyInfo ? (
                <>
                  <div className="space-y-2">
                    {visibleKeyInfoFields.slice(0, 8).map(([key, label]) => {
                      const suggestion = fieldSuggestion(key, paper, keyInfoSuggestionValue(activeKeyInfo, key));
                      if (!suggestion) return null;
                      return (
                        <div key={key} className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-3">
                          <div className="text-xs font-medium text-[#92400e]">{label}</div>
                          <div className="mt-1 text-[#344054]">{suggestion}</div>
                        </div>
                      );
                    })}
                  </div>
                  <Button variant="secondary" onClick={confirmKeyInfo} disabled={busy} className="w-full">
                    <Check className="h-4 w-4" aria-hidden />
                    确认采用这些建议
                  </Button>
                </>
              ) : (
                <Button variant="secondary" onClick={extractKeyInfo} disabled={busy} className="w-full">
                  <Sparkles className="h-4 w-4" aria-hidden />
                  生成 AI 建议
                </Button>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="AI 工具" />
            <div className="space-y-3 p-4">
              <p className="text-xs leading-5 text-[#667085]">粘贴摘要、摘录或一段原文，生成翻译或改写草稿。系统会保留来源提醒，不会生成新引用。</p>
              <Textarea value={sourceText} onChange={(event) => setSourceText(event.target.value)} rows={5} placeholder="粘贴需要处理的文字" />
              <Button disabled={busy || !sourceText.trim()} onClick={runTranslate} className="w-full">
                <Languages className="h-4 w-4" aria-hidden />
                中英互译
              </Button>
              <Select value={rewriteMode} onChange={(event) => setRewriteMode(event.target.value)}>
                <option>保持原意</option>
                <option>更加凝练</option>
                <option>更加学术</option>
                <option>降低重复表达</option>
                <option>适合文献综述</option>
                <option>适合论文引言</option>
              </Select>
              <Button variant="secondary" disabled={busy || !sourceText.trim()} onClick={runRewrite} className="w-full">
                <Bot className="h-4 w-4" aria-hidden />
                学术改写
              </Button>
              {aiResult ? <Textarea value={aiResult} onChange={(event) => setAiResult(event.target.value)} rows={7} /> : null}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="快速摘录" />
            <form onSubmit={addExcerpt} className="space-y-3 p-4">
              <Textarea name="content" rows={4} required placeholder="粘贴原文语句" />
              <div className="grid grid-cols-2 gap-3">
                <Field label="页码">
                  <Input name="pageNumber" type="number" />
                </Field>
                <Field label="标签">
                  <Input name="tagText" placeholder="理论/方法/结论" />
                </Field>
              </div>
              <Field label="用途">
                <Select name="writingUse" defaultValue="文献综述">
                  <option>引言</option>
                  <option>文献综述</option>
                  <option>理论机制</option>
                  <option>方法说明</option>
                  <option>讨论部分</option>
                </Select>
              </Field>
              <Textarea name="comment" rows={3} placeholder="中文解释或适用场景" />
              <Button disabled={busy} variant="secondary" className="w-full">
                保存摘录
              </Button>
            </form>
            <CompactList items={paper.excerpts ?? []} empty="暂无摘录" render={(item: Excerpt) => item.content} />
          </Panel>

          <Panel>
            <PanelHeader title="笔记" />
            <form onSubmit={addNote} className="space-y-3 p-4">
              <Input name="title" placeholder="笔记标题" />
              <Textarea name="content" rows={4} required placeholder="阅读笔记" />
              <Button disabled={busy} variant="secondary" className="w-full">
                保存笔记
              </Button>
            </form>
            <CompactList items={paper.notes ?? []} empty="暂无笔记" render={(item: Note) => `${item.title ? `${item.title}: ` : ""}${item.content}`} />
          </Panel>
          </aside>
        </details>
      </div>
    </>
  );
}

type ReadinessScore = {
  score: number;
  label: string;
  tone: "green" | "amber" | "red";
  nextAction: string;
  checks: Array<{ label: string; ok: boolean; text: string }>;
};

type ReadinessActions = {
  busy: boolean;
  hasStorageKey: boolean;
  hasMetadataSuggestions: boolean;
  metadataSuggestionCount: number;
  hasPendingKeyInfo: boolean;
  keyInfoSuggestionCount: number;
  onGenerateMetadata: () => void;
  onApplyMissingMetadata: () => void;
  onSaveMetadata: () => void;
  onExtractText: () => void;
  onRunOcr: () => void;
  onExtractKeyInfo: () => void;
  onApplyKeyInfoSuggestions: () => void;
  onSaveKeyInfo: () => void;
};

function PaperHealthReportPanel({
  report,
  busy,
  hasStorageKey,
  onFixJournal,
  onRunOcr,
}: {
  report: PaperHealthReport;
  busy: boolean;
  hasStorageKey: boolean;
  onFixJournal: () => void;
  onRunOcr: () => void;
}) {
  return (
    <Panel className="p-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-[#18212f]">文献体检报告</h2>
            <Badge tone={report.tone}>体检分 {report.score}</Badge>
            <Badge tone={report.tone}>{report.label}</Badge>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#667085]">{report.summary}</p>
          <p className="mt-2 text-sm leading-6 text-[#344054]">下一步：{report.nextAction}</p>
        </div>
        <div className="grid min-w-[280px] grid-cols-3 gap-2 text-center">
          <HealthFlag label="入矩阵" ok={report.canEnterMatrix} />
          <HealthFlag label="证据链" ok={report.canEnterEvidence} />
          <HealthFlag label="知识网" ok={report.canEnterKnowledgeNetwork} />
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {report.checks.map((item) => (
          <div key={item.id} className={`rounded-md border p-3 ${item.ok ? "border-[#bfe8d8] bg-[#f0fbf6]" : item.tone === "red" ? "border-[#fecdca] bg-[#fff5f5]" : "border-[#f8d99a] bg-[#fffaf0]"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#18212f]">{item.label}</span>
              <Badge tone={item.ok ? "green" : item.tone === "red" ? "red" : "amber"}>{item.ok ? "通过" : "待处理"}</Badge>
            </div>
            <p className="mt-2 min-h-10 text-sm leading-6 text-[#667085]">{item.detail}</p>
            {!item.ok ? <HealthCheckAction item={item} busy={busy} hasStorageKey={hasStorageKey} onFixJournal={onFixJournal} onRunOcr={onRunOcr} /> : null}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function HealthCheckAction({
  item,
  busy,
  hasStorageKey,
  onFixJournal,
  onRunOcr,
}: {
  item: PaperHealthReport["checks"][number];
  busy: boolean;
  hasStorageKey: boolean;
  onFixJournal: () => void;
  onRunOcr: () => void;
}) {
  if (["title", "authors", "journal", "year", "abstract", "sourceMatch"].includes(item.id)) {
    return (
      <Button type="button" variant="ghost" className="mt-2 px-0 text-[#0f766e] hover:bg-transparent hover:underline" onClick={onFixJournal} disabled={busy}>
        {item.action}
      </Button>
    );
  }

  if (item.id === "text") {
    return (
      <Button type="button" variant="ghost" className="mt-2 px-0 text-[#0f766e] hover:bg-transparent hover:underline" onClick={onRunOcr} disabled={busy || !hasStorageKey}>
        {busy ? "正在处理 OCR" : hasStorageKey ? item.action : "请先上传 PDF"}
      </Button>
    );
  }

  return <div className="mt-2 text-xs font-semibold text-[#0f766e]">{item.action}</div>;
}

function PaperCurrentStepPanel({
  paper,
  metadataIssueCount,
  keyInfoIssueCount,
  hasPendingKeyInfo,
  hasEvidence,
  onFixMetadata,
  onReviewKeyInfo,
}: {
  paper: Paper;
  metadataIssueCount: number;
  keyInfoIssueCount: number;
  hasPendingKeyInfo: boolean;
  hasEvidence: boolean;
  onFixMetadata: () => void;
  onReviewKeyInfo: () => void;
}) {
  const currentStep =
    metadataIssueCount > 0
      ? "metadata"
      : hasPendingKeyInfo || keyInfoIssueCount > 0
        ? "judgment"
        : !hasEvidence
          ? "evidence"
          : "network";
  const stepText = {
    metadata: {
      title: "当前只做：补齐基础信息",
      detail: "先把题名、作者、期刊、年份和摘要处理好。它们决定引用、筛选和矩阵是否可靠。",
      action: "去补信息",
    },
    judgment: {
      title: "当前只做：确认学术判断",
      detail: "把 AI 候选分成研究问题、理论、方法、结果和空白。确认前不会进入正式矩阵。",
      action: "去审核判断",
    },
    evidence: {
      title: "当前只做：保存一条原文证据",
      detail: "进入阅读页，选中一句能支撑观点的原文。没有原文证据，就不要急着写综述结论。",
      action: "去阅读摘句",
    },
    network: {
      title: "当前只做：沉淀到知识网络",
      detail: "这篇文献已经具备进入知识网络和综述矩阵的基础，可以继续比较相邻文献。",
      action: "看知识网络",
    },
  }[currentStep];

  const steps = [
    { key: "metadata", label: "基础信息", ok: metadataIssueCount === 0 },
    { key: "judgment", label: "学术判断", ok: !hasPendingKeyInfo && keyInfoIssueCount === 0 },
    { key: "evidence", label: "原文证据", ok: hasEvidence },
    { key: "network", label: "知识网络", ok: (paper.knowledgeNodes?.length ?? 0) > 0 },
  ];

  return (
    <Panel className="border-[#b9dcd4] bg-[#f7fcfa] p-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">当前任务</Badge>
            <h2 className="text-lg font-semibold text-[#18212f]">{stepText.title}</h2>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#475467]">{stepText.detail}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {currentStep === "metadata" ? (
            <Button type="button" onClick={onFixMetadata}>
              {stepText.action}
            </Button>
          ) : currentStep === "judgment" ? (
            <Button type="button" onClick={onReviewKeyInfo}>
              {stepText.action}
            </Button>
          ) : currentStep === "evidence" ? (
            <Link href={`/reader?paperId=${paper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
              {stepText.action}
            </Link>
          ) : (
            <Link href={`/knowledge?q=${encodeURIComponent(paper.researchTopic || paper.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
              {stepText.action}
            </Link>
          )}
        </div>
      </div>
      <div className="mt-4 grid gap-2 md:grid-cols-4">
        {steps.map((step, index) => (
          <div key={step.key} className={`rounded-md border px-3 py-2 text-sm ${step.key === currentStep ? "border-[#0f766e] bg-white text-[#0f766e]" : step.ok ? "border-[#cfe5df] bg-white text-[#315c59]" : "border-[#e4e7e2] bg-white text-[#667085]"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{index + 1}. {step.label}</span>
              <Badge tone={step.ok ? "green" : step.key === currentStep ? "amber" : "neutral"}>{step.ok ? "完成" : step.key === currentStep ? "当前" : "待做"}</Badge>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function HealthFlag({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className={`rounded-md border px-2 py-3 ${ok ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f8d99a] bg-[#fffaf0]"}`}>
      <div className="text-lg font-semibold text-[#18212f]">{ok ? "是" : "否"}</div>
      <div className="mt-1 text-xs text-[#667085]">{label}</div>
    </div>
  );
}

function KeyInfoFlowResultPanel({ result, paperId }: { result: KeyInfoFlowResult; paperId: string }) {
  const nodes = result.nodes ?? [];
  return (
    <Panel className="border-[#b9dcd4] bg-[#f7fcfa] p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">已沉淀</Badge>
            <h2 className="text-lg font-semibold text-[#18212f]">确认结果已经进入工作流</h2>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">
            {result.message || "关键字段已保存，并同步到知识网络和证据链候选。"}
          </p>
        </div>
        <div className="grid min-w-[300px] grid-cols-3 gap-2 text-center max-lg:min-w-0">
          <FlowMetric label="知识节点" value={nodes.length} />
          <FlowMetric label="关系边" value={result.edgesCreated ?? 0} />
          <FlowMetric label="证据候选" value={result.evidenceSuggestionCount ?? 0} />
        </div>
      </div>

      {nodes.length ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {nodes.slice(0, 8).map((node) => (
            <Link key={node.id} href={`/knowledge?q=${encodeURIComponent(node.title)}`} className="rounded-md border border-[#cfe5df] bg-white px-3 py-2 text-sm leading-5 text-[#0f766e] hover:bg-[#eef8f5]">
              <span className="font-semibold">{node.title}</span>
              <span className="ml-2 text-xs text-[#667085]">{nodeTypeLabelForDetail(node.type)}</span>
            </Link>
          ))}
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <FlowNextStep
          title="看知识网络"
          text="查看这些节点分别由哪些文献支撑，是否需要合并或补摘录。"
          href="/knowledge"
        />
        <FlowNextStep
          title="确认证据候选"
          text="如果系统生成了候选证据，在证据链页确认后才进入正式材料。"
          href="/evidence"
        />
        <FlowNextStep
          title="继续精读原文"
          text="回到阅读页选中关键原文句，让结论具备可追溯证据。"
          href={`/reader?paperId=${paperId}`}
        />
      </div>
    </Panel>
  );
}

function AcademicReadingGuide({ paper, draft, statuses }: { paper: Paper; draft: Record<string, string>; statuses: KeyInfoFieldStatus }) {
  const items = [
    { field: "researchTopic", label: "研究方向", question: "这篇文章研究什么问题？" },
    { field: "theoreticalBases", label: "研究理论", question: "它借用了哪些理论或机制？" },
    { field: "researchHypotheses", label: "研究假设", question: "作者预期变量之间是什么关系？" },
    { field: "researchMethods", label: "研究方法", question: "它用什么数据和方法证明？" },
    { field: "mainFindings", label: "研究结果", question: "最可靠的结果是什么？" },
    { field: "mainArguments", label: "主要观点", question: "作者最想让读者接受的主张是什么？" },
    { field: "secondaryArguments", label: "次要观点", question: "有哪些机制、异质性或补充观点？" },
    { field: "academicContribution", label: "学术创新", question: "它相对已有研究新增了什么？" },
    { field: "researchGaps", label: "研究空白", question: "它暴露了哪些尚未解决的问题？" },
    { field: "futureDirections", label: "发展方向", question: "下一步可以怎么做研究？" },
  ];
  const rows = items.map((item) => {
    const field = item.field as (typeof keyInfoFields)[number][0];
    const draftValue = trustedKeyInfoValue(field, draft[item.field]);
    const officialValue = trustedKeyInfoValue(field, readPaperField(paper, field));
    const status = statuses[item.field] ?? (draftValue || officialValue ? "accepted" : "draft");
    const value = draftValue || (status === "needs_evidence" ? "" : officialValue);
    return { ...item, value, status };
  });
  const readyCount = rows.filter((item) => item.value && item.status !== "needs_evidence" && item.status !== "ignored").length;

  return (
    <Panel className="p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-[#18212f]">学术解读清单</h2>
            <Badge tone={readyCount >= 8 ? "green" : "amber"}>{readyCount}/10 项可用</Badge>
          </div>
          <p className="mt-1 text-sm leading-6 text-[#667085]">
            按这张清单读一篇文献：先确认问题、理论、假设和方法，再保存结果、观点、创新、空白和未来方向。缺证据的项目不会进入正式矩阵。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/reader?paperId=${paper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
            去原文补证据
          </Link>
          <Link href="/review" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
            生成综述矩阵
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {rows.map((item) => {
          const meta = keyInfoStatusMeta(item.status);
          return (
            <div key={item.field} className={`rounded-md border p-3 ${item.value ? "border-[#d9ded7] bg-[#fafbf8]" : "border-[#f0d698] bg-[#fffaf0]"}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[#18212f]">{item.label}</div>
                <Badge tone={item.value ? meta.tone : "amber"}>{item.value ? meta.label : "待补"}</Badge>
              </div>
              <p className="text-xs leading-5 text-[#667085]">{item.question}</p>
              <p className="mt-2 line-clamp-4 text-sm leading-6 text-[#344054]">{item.value || "建议先用 AI 提取，再到原文中核对并保存证据。"}</p>
              <ChineseAssistText value={item.value} />
            </div>
          );
        })}
      </div>

      <div className="mt-4 rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm leading-6 text-[#475467]">
        使用顺序：确认清单 → 在阅读页保存原文证据 → 点亮知识节点 → 进入综述矩阵比较多篇文献 → 再写论文综述素材。
      </div>
    </Panel>
  );
}

function PublicationBenchmarkRoadmap({ paper, draft, statuses }: { paper: Paper; draft: Record<string, string>; statuses: KeyInfoFieldStatus }) {
  const roadmap = buildPublicationRoadmap(paper, draft, statuses);
  const [copied, setCopied] = useState(false);
  return (
    <Panel id="publication-roadmap" className="scroll-mt-4 border-[#b9dcd4] bg-[#fbfdfc] p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="violet">标杆论文拆解</Badge>
            <h2 className="text-lg font-semibold text-[#18212f]">把这篇文献学成一条可投稿研究路线</h2>
          </div>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-[#667085]">
            这里不只是总结文章，而是把它拆成高水平论文的骨架：研究问题、理论机制、数据方法、可信结论、贡献边界和可迁移选题。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={roadmap.score >= 88 ? "green" : "amber"}>路线成熟度 {roadmap.score}</Badge>
          <Badge tone={roadmap.score >= 88 ? "green" : "amber"}>{roadmap.label}</Badge>
        </div>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-4">
        {roadmap.publishLogic.map((item) => (
          <div key={item.title} className="rounded-md border border-[#d9ded7] bg-white p-3">
            <div className="text-sm font-semibold text-[#18212f]">{item.title}</div>
            <p className="mt-2 min-h-20 text-sm leading-6 text-[#475467]">{item.value}</p>
            <div className="mt-3 rounded-md bg-[#f4fbf8] px-3 py-2 text-xs leading-5 text-[#0f5f59]">{item.use}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-md border border-[#d9ded7] bg-white">
          <div className="border-b border-[#e4e7e2] px-4 py-3">
            <h3 className="text-sm font-semibold text-[#18212f]">这篇文章为什么像一篇能发表的论文</h3>
            <p className="mt-1 text-xs leading-5 text-[#667085]">按编辑和导师会看的逻辑拆解，而不是按原文顺序复述。</p>
          </div>
          <div className="divide-y divide-[#eef1ed]">
            {roadmap.skeleton.map((row) => (
              <div key={row.label} className="grid gap-2 px-4 py-3 md:grid-cols-[120px_1fr]">
                <div className="text-sm font-semibold text-[#0f766e]">{row.label}</div>
                <div>
                  <p className="text-sm leading-6 text-[#344054]">{row.value}</p>
                  <p className="mt-1 text-xs leading-5 text-[#667085]">写作作用：{row.writingRole}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-md border border-[#d9ded7] bg-white p-4">
          <h3 className="text-sm font-semibold text-[#18212f]">如果你要写同等级论文，先补齐这 6 件事</h3>
          <div className="mt-3 space-y-2">
            {roadmap.checklist.map((item, index) => (
              <div key={item.label} className="flex gap-2 rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2">
                <div className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${item.ready ? "bg-[#d9f4ea] text-[#0f766e]" : "bg-[#fff1d6] text-[#92400e]"}`}>
                  {item.ready ? "✓" : index + 1}
                </div>
                <div>
                  <div className="text-sm font-semibold text-[#18212f]">{item.label}</div>
                  <p className="mt-1 text-xs leading-5 text-[#667085]">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-md border border-[#cfe5df] bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="green">我的论文方案草图</Badge>
              <h3 className="text-sm font-semibold text-[#18212f]">把标杆论文迁移成你的可执行研究设计</h3>
            </div>
            <p className="mt-1 text-xs leading-5 text-[#667085]">
              这不是最终论文题目，而是先把“问题意识、理论机制、数据方法、贡献边界”搭成一个可讨论、可查文献、可找数据的研究方案。
            </p>
          </div>
          <Button type="button" variant="secondary" onClick={() => void copyBenchmarkRoadmap(roadmap.proposalDraft, setCopied)}>
            {copied ? "已复制" : "复制方案草图"}
          </Button>
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-[0.85fr_1.15fr]">
          <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
            <div className="text-sm font-semibold text-[#18212f]">方案质量门槛</div>
            <div className="mt-3 space-y-2">
              {roadmap.proposalGates.map((gate) => (
                <div key={gate.label} className="rounded-md bg-white px-3 py-2 text-xs leading-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#344054]">{gate.label}</span>
                    <Badge tone={gate.ready ? "green" : "amber"}>{gate.ready ? "已有基础" : "需要补"}</Badge>
                  </div>
                  <p className="mt-1 text-[#667085]">{gate.text}</p>
                </div>
              ))}
            </div>
          </div>
          <Textarea readOnly value={roadmap.proposalDraft} rows={16} className="bg-[#fbfdfc] text-sm leading-7" />
        </div>
      </div>

      <div className="mt-4 rounded-md border border-[#d9ded7] bg-white p-4">
        <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#18212f]">迁移到你的研究方向：可发展成论文的切口</h3>
            <p className="mt-1 text-xs leading-5 text-[#667085]">这些不是最终题目，而是把标杆论文的方法和问题意识迁移到农业社会化服务、农民增收、数字农业等方向。</p>
          </div>
          <Badge tone="amber">需继续查文献和找数据</Badge>
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          {roadmap.topicIdeas.map((idea) => (
            <div key={idea.question} className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
              <div className="text-sm font-semibold leading-6 text-[#18212f]">{idea.question}</div>
              <div className="mt-2 text-xs leading-5 text-[#667085]">
                <div><span className="font-semibold text-[#475467]">理论线：</span>{idea.theory}</div>
                <div className="mt-1"><span className="font-semibold text-[#475467]">数据线：</span>{idea.data}</div>
                <div className="mt-1"><span className="font-semibold text-[#475467]">方法线：</span>{idea.method}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-4">
        {roadmap.nextActions.map((action) => (
          <Link key={action.title} href={action.href} className="rounded-md border border-[#d9ded7] bg-white p-3 transition hover:border-[#0f766e] hover:bg-[#eef8f5]">
            <div className="text-sm font-semibold text-[#18212f]">{action.title}</div>
            <p className="mt-1 text-xs leading-5 text-[#667085]">{action.text}</p>
          </Link>
        ))}
      </div>

      <div className="mt-4 rounded-md border border-[#f0d698] bg-[#fffaf0] px-3 py-2 text-xs leading-5 text-[#92400e]">
        边界提醒：工作台可以帮你形成问题意识、理论网络、证据链、综述段落和研究路线；真正达到高水平发表，还需要你补数据、做识别设计、跑稳健性检验，并逐条核对原文和结果。
      </div>
    </Panel>
  );
}

function buildPublicationRoadmap(paper: Paper, draft: Record<string, string>, statuses: KeyInfoFieldStatus) {
  const value = (field: (typeof keyInfoFields)[number][0]) => benchmarkFieldValue(paper, draft, statuses, field);
  const title = cleanDisplayValue(paper.title) || "这篇文献";
  const topic = value("researchTopic") || title;
  const theory = value("theoreticalBases") || "理论机制待补：先回到文献综述或分析框架部分确认作者借用的理论。";
  const method = value("researchMethods") || "方法路线待补：先确认数据来源、变量设定、模型和稳健性检验。";
  const data = value("dataSources") || "数据来源待补：高水平论文必须说明样本、时间、区域和变量来源。";
  const variables = value("coreVariables") || "变量体系待补：如果不是实证文章，可标记为不适用；如果是实证文章，要明确处理变量、结果变量和机制变量。";
  const findings = value("mainFindings") || value("mainArguments") || "稳定结论待补：不要只贴原文，需要形成一句可复核的学术判断。";
  const contribution = value("academicContribution") || value("innovations") || "贡献待补：需要说明相对已有研究新增了什么问题、数据、方法或机制。";
  const gaps = value("researchGaps") || value("limitations") || "研究空白待补：需要从已有研究不足、数据限制或识别边界中提炼。";
  const future = value("futureDirections") || "后续方向待补：可从新样本、新机制、新方法或政策情景扩展。";
  const evidenceCount = paper.excerpts?.length ?? 0;
  const knowledgeCount = paper.knowledgeNodes?.length ?? 0;
  const topicIdeas = buildTransferTopicIdeas(topic, theory, method, data);
  const proposalDraft = buildBenchmarkProposalDraft({ paper, topic, theory, method, data, variables, findings, contribution, gaps, future, topicIdea: topicIdeas[0] });
  const proposalGates = [
    {
      label: "问题能被一句话说清",
      ready: Boolean(topic && !/待补/.test(topic)),
      text: "如果只能说“研究数字农业/农民增收”，还不够；要说清处理因素、结果变量、机制和场景。",
    },
    {
      label: "理论机制能落到变量",
      ready: Boolean(theory && variables && !/待补/.test(`${theory}${variables}`)),
      text: "理论不能停在名词层面，必须能解释为什么变量之间会发生关系。",
    },
    {
      label: "数据路线可执行",
      ready: Boolean(data && !/待补/.test(data)),
      text: "高水平论文需要可复核的数据来源、样本范围、时间跨度和变量构造。",
    },
    {
      label: "识别策略能回应反驳",
      ready: Boolean(method && !/待补/.test(method)),
      text: "需要说明为什么不是反向因果、遗漏变量、共同趋势或样本选择导致的结果。",
    },
    {
      label: "贡献不是简单套题",
      ready: Boolean(contribution && !/待补/.test(contribution)),
      text: "贡献要落在新问题、新机制、新数据、新方法或新政策情景，而不是只说“具有重要意义”。",
    },
  ];

  const score = Math.min(
    98,
    52 +
      [topic, theory, method, data, findings, contribution, gaps].filter((item) => Boolean(cleanDisplayValue(item))).length * 5 +
      Math.min(10, evidenceCount * 2) +
      Math.min(8, knowledgeCount),
  );

  return {
    score,
    label: score >= 90 ? "可作为标杆学习" : score >= 78 ? "可学习，仍需补证据" : "先补关键信息",
    publishLogic: [
      {
        title: "1. 问题意识",
        value: trimReadableSuggestion(topic, 150),
        use: "好的论文不是只说主题重要，而是提出一个可检验、可解释、能回应文献空白的问题。",
      },
      {
        title: "2. 理论机制",
        value: trimReadableSuggestion(theory, 150),
        use: "理论负责解释“为什么会这样”，后面的方法、变量和机制检验都要围绕它展开。",
      },
      {
        title: "3. 识别与方法",
        value: trimReadableSuggestion(method, 150),
        use: "方法不是装饰，而是让读者相信结论不是偶然相关、样本噪声或口号推断。",
      },
      {
        title: "4. 贡献边界",
        value: trimReadableSuggestion(contribution, 150),
        use: "投稿时要讲清楚相对已有研究新增了什么，同时承认样本、方法和外推边界。",
      },
    ],
    skeleton: [
      { label: "研究问题", value: trimReadableSuggestion(topic, 220), writingRole: "决定引言第一段之后的问题收束和研究动机。" },
      { label: "理论机制", value: trimReadableSuggestion(theory, 220), writingRole: "决定理论框架、研究假设和机制检验写法。" },
      { label: "数据变量", value: trimReadableSuggestion(`${data}；${variables}`, 260), writingRole: "决定方法部分能否让读者复现和判断可信度。" },
      { label: "方法组合", value: trimReadableSuggestion(method, 240), writingRole: "决定结果是否能支撑因果或机制判断。" },
      { label: "核心结论", value: trimReadableSuggestion(findings, 240), writingRole: "决定摘要、结论和讨论部分的主句。" },
      { label: "贡献空白", value: trimReadableSuggestion(`${contribution}；${gaps}；${future}`, 280), writingRole: "决定投稿价值、讨论边界和未来研究方向。" },
    ],
    checklist: [
      { label: "一个尖锐问题", ready: Boolean(topic), text: "能用一句话说清楚处理对象、结果变量、机制和研究场景。" },
      { label: "一条理论主线", ready: Boolean(value("theoreticalBases")), text: "不是罗列理论名词，而是解释变量之间为什么会发生关系。" },
      { label: "一套可复核数据", ready: Boolean(value("dataSources")), text: "样本、年份、区域、变量来源和清洗逻辑都要能被别人检查。" },
      { label: "一个可信识别策略", ready: Boolean(value("researchMethods")), text: "明确模型、识别假设、稳健性、机制和异质性安排。" },
      { label: "一组可追溯证据", ready: evidenceCount > 0, text: "每个综述判断都能回到原文摘录、页码或结果表。" },
      { label: "一个期刊贡献句", ready: Boolean(value("academicContribution") || value("innovations")), text: "说清楚相对已有研究新增了什么，而不是只说本文具有意义。" },
    ],
    topicIdeas,
    proposalDraft,
    proposalGates,
    nextActions: [
      { title: "读标杆原文", text: "回到 PDF 逐段看作者如何提出问题、铺理论和呈现结果。", href: `/reader?paperId=${paper.id}` },
      { title: "看知识网络", text: "查看这篇文章沉淀到了哪些主题、理论、方法和空白节点。", href: `/knowledge?q=${encodeURIComponent(topic)}` },
      { title: "进综述矩阵", text: "把它和同主题文献横向比较，形成可写综述段落。", href: `/review?paperId=${paper.id}` },
      { title: "补证据链", text: "为关键判断保存原文证据，避免综述变成无来源判断。", href: "/evidence" },
    ],
  };
}

function benchmarkFieldValue(
  paper: Paper,
  draft: Record<string, string>,
  statuses: KeyInfoFieldStatus,
  field: (typeof keyInfoFields)[number][0],
) {
  if (statuses[field] === "ignored" || statuses[field] === "not_applicable") return "";
  const draftValue = trustedKeyInfoValue(field, draft[field]);
  const officialValue = trustedKeyInfoValue(field, readPaperField(paper, field));
  return cleanDisplayValue(draftValue || officialValue);
}

function buildTransferTopicIdeas(topic: string, theory: string, method: string, data: string) {
  const text = `${topic} ${theory} ${method} ${data}`;
  if (/气候|climate|绿色全要素|AGTFP|GTFP|green total factor productivity/i.test(text)) {
    return [
      {
        question: "数字农业能否缓解气候冲击对农业绿色全要素生产率的负面影响？",
        theory: "数字技术提高信息获取、生产决策和资源配置效率，可能形成气候适应能力。",
        data: "省级或县域面板、气象数据、农业绿色生产率测度、数字乡村/数字农业指标。",
        method: "面板模型、机制检验、异质性分析；若有政策冲击，可进一步做 DID 或合成控制。",
      },
      {
        question: "农业社会化服务是否能提高农户或地区面对极端天气的生产韧性？",
        theory: "服务外包降低小农户技术和设备约束，提升灾害前预防、灾后恢复和绿色投入效率。",
        data: "农户调查、县域服务组织数据、极端天气事件、收入或生产率结果变量。",
        method: "处理效应模型、PSM-DID、工具变量或事件研究；重点补充机制和反事实。",
      },
      {
        question: "农业保险、社会化服务与数字农业是否存在互补效应，共同影响农民增收？",
        theory: "风险分担、交易成本降低和信息能力提升可能共同改善农户经营决策。",
        data: "农户微观数据、保险覆盖、服务可得性、数字基础设施和收入结构数据。",
        method: "交互项模型、门槛模型、机制检验和分组异质性，避免只做相关性描述。",
      },
    ];
  }

  return [
    {
      question: "把这篇文章的问题迁移到农业社会化服务：服务供给如何影响农户收入或绿色生产？",
      theory: "交易成本、分工协作、技术扩散和资源配置效率。",
      data: "农户调查、县域面板、服务组织数据、年鉴和政策文本。",
      method: "固定效应、DID、IV 或匹配方法，核心是找到可信外生变化。",
    },
    {
      question: "把这篇文章的方法迁移到数字农业：数字技术是否改变农业生产率和收入结构？",
      theory: "信息成本下降、技术采纳、要素配置和市场接入。",
      data: "数字乡村指数、农业生产率、农民收入、县域或省级面板。",
      method: "面板模型、机制检验、异质性分析和稳健性检验。",
    },
    {
      question: "把这篇文章的贡献写法迁移到你的论文：找到一个已有研究没解释清楚的机制。",
      theory: "先从文献网络中找争议，再用数据和方法缩小解释边界。",
      data: "围绕机制变量补数据，而不是先堆可得数据。",
      method: "主模型回答是否存在，机制模型回答为什么存在，稳健性回答是否可靠。",
    },
  ];
}

function buildBenchmarkProposalDraft({
  paper,
  topic,
  theory,
  method,
  data,
  variables,
  findings,
  contribution,
  gaps,
  future,
  topicIdea,
}: {
  paper: Paper;
  topic: string;
  theory: string;
  method: string;
  data: string;
  variables: string;
  findings: string;
  contribution: string;
  gaps: string;
  future: string;
  topicIdea: ReturnType<typeof buildTransferTopicIdeas>[number];
}) {
  const benchmarkTitle = cleanDisplayValue(paper.title) || "当前标杆文献";
  const candidateQuestion = topicIdea?.question || `围绕“${trimReadableSuggestion(topic, 40)}”提出一个可检验的新问题`;
  const theoryRoute = topicIdea?.theory || theory;
  const dataRoute = topicIdea?.data || data;
  const methodRoute = topicIdea?.method || method;
  const authors = paper.authorNames?.length ? paper.authorNames.join("、") : parsePaperAuthors(paper).join("、");
  const citation = `${benchmarkTitle}${paper.year ? `（${paper.year}）` : ""}${authors ? `，${authors}` : ""}`;

  return [
    `【标杆来源】${citation}`,
    `这篇文章可学习的核心不是题目本身，而是它把“${trimReadableSuggestion(topic, 80)}”组织成了问题、机制、数据和识别策略的一整套研究设计。`,
    "",
    "【可迁移研究问题】",
    candidateQuestion,
    "",
    "【理论主线】",
    theoryRoute,
    "",
    "【变量与数据路线】",
    dataRoute,
    `可参考的变量组织方式：${trimReadableSuggestion(variables, 180)}`,
    "",
    "【方法路线】",
    methodRoute,
    "",
    "【预期可写贡献】",
    `1. 在问题上：不要只复述“${trimReadableSuggestion(topic, 40)}”，而要找到现有研究没有解释清楚的机制或异质性。`,
    `2. 在证据上：参考标杆论文的可信结论写法，目前可学习的结论表达是：${trimReadableSuggestion(findings, 180)}`,
    `3. 在贡献上：标杆论文的贡献线索是：${trimReadableSuggestion(contribution, 180)}`,
    "",
    "【需要主动规避的退稿风险】",
    `- 文献空白不能只写“研究较少”，要具体说明：${trimReadableSuggestion(gaps, 160)}`,
    "- 方法不能只堆模型，要解释识别假设、机制检验、异质性和稳健性为什么成立。",
    "- 结论不能比证据更强，所有核心判断都要回到原文、数据表或模型结果。",
    "",
    "【下一步】",
    `围绕这个方案补 20-30 篇相邻文献：先查理论线，再查方法线，再查数据线。后续方向可以从这里展开：${trimReadableSuggestion(future, 180)}`,
  ].join("\n");
}

function parsePaperAuthors(paper: Paper) {
  if (paper.authors?.length) return paper.authors.map((item) => item.author.name).filter(Boolean);
  return [];
}

async function copyBenchmarkRoadmap(text: string, setCopied: (value: boolean) => void) {
  await navigator.clipboard.writeText(text);
  setCopied(true);
  window.setTimeout(() => setCopied(false), 1800);
}

function ChineseAssistText({ value }: { value: string }) {
  const translation = buildChineseAssist(value);
  if (!translation) return null;
  return (
    <div className="mt-2 rounded-md border border-[#d7ebe5] bg-[#f3fbf8] px-3 py-2 text-xs leading-5 text-[#0f5f59]">
      <div className="font-semibold">中文理解</div>
      <p className="mt-1 text-[#315c59]">{translation}</p>
    </div>
  );
}

function FlowMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[#d9ded7] bg-white px-3 py-3">
      <div className="text-lg font-semibold text-[#18212f]">{value}</div>
      <div className="mt-1 text-xs text-[#667085]">{label}</div>
    </div>
  );
}

function FlowNextStep({ title, text, href }: { title: string; text: string; href: string }) {
  return (
    <Link href={href} className="rounded-md border border-[#d9ded7] bg-white p-3 transition hover:border-[#0f766e] hover:bg-[#eef8f5]">
      <div className="text-sm font-semibold text-[#18212f]">{title}</div>
      <p className="mt-1 text-xs leading-5 text-[#667085]">{text}</p>
    </Link>
  );
}

function nodeTypeLabelForDetail(type: string) {
  return (
    {
      topic: "主题",
      subtopic: "子主题",
      theory: "理论",
      concept: "概念",
      method: "方法",
      data: "数据",
      variable: "变量",
      finding: "结论",
      debate: "争议",
      gap: "空白",
      quote: "语句",
      representative_paper: "文献",
    }[type] ?? type
  );
}

function ReadinessPanel({ paper, readiness, actions }: { paper: Paper; readiness: ReadinessScore; actions: ReadinessActions }) {
  const metadataReady = readiness.checks.find((item) => item.label === "基础信息")?.ok ?? false;
  const evidenceReady = readiness.checks.find((item) => item.label === "证据素材")?.ok ?? false;
  const knowledgeCount = paper.knowledgeNodes?.length ?? 0;
  const workflowSteps = [
    {
      title: "1. 确认信息",
      ready: metadataReady,
      text: metadataReady ? "题名、作者、期刊和年份已可用于引用与筛选。" : "先补齐题名、作者、期刊、年份和摘要，避免矩阵继续出错。",
      hint: actions.hasMetadataSuggestions ? (
        <SuggestionNotice
          title={`已生成 ${actions.metadataSuggestionCount} 项基础信息建议`}
          text="建议已经显示在下方“先确认文献基础信息”表单里；你可以逐项采用，也可以先一键填入空缺再保存检查。"
          href="#metadata-review"
          hrefLabel="查看建议"
          primaryLabel="填入空缺"
          onPrimary={actions.onApplyMissingMetadata}
          disabled={actions.busy}
        />
      ) : null,
      action: (
        <>
          <Button type="button" variant="secondary" onClick={actions.onGenerateMetadata} disabled={actions.busy}>
            生成建议
          </Button>
          <Button type="button" variant={metadataReady ? "secondary" : "primary"} onClick={actions.onSaveMetadata} disabled={actions.busy}>
            {metadataReady ? "编辑信息" : "保存确认"}
          </Button>
        </>
      ),
    },
    {
      title: "2. 保存证据",
      ready: evidenceReady,
      text: evidenceReady ? "已有原文摘录，后续综述可以回到来源。" : "去阅读页选一句关键原文，保存为证据句或证据链。",
      action: (
        <Link href={`/reader?paperId=${paper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
          去选句
        </Link>
      ),
    },
    {
      title: "3. 加入知识网络",
      ready: knowledgeCount > 0,
      text: knowledgeCount > 0 ? `已关联 ${knowledgeCount} 个知识节点，可继续补证据。` : "把已保存的证据归到主题、理论或方法节点，形成可回溯网络。",
      action: (
        <Link href="/knowledge" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
          看知识网络
        </Link>
      ),
    },
  ];

  return (
    <Panel className="p-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-[#18212f]">三步整理这篇文献</h2>
            <Badge tone={readiness.tone}>可用度 {readiness.score}</Badge>
            <Badge tone={readiness.tone}>{readiness.label}</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">{readiness.nextAction}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/reader?paperId=${paper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
            去阅读
          </Link>
          <Link href="/review" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
            进矩阵
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {workflowSteps.map((step) => (
          <div key={step.title} className={`rounded-md border p-4 ${step.ready ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f8d99a] bg-[#fffaf0]"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#18212f]">{step.title}</span>
              <Badge tone={step.ready ? "green" : "amber"}>{step.ready ? "完成" : "待做"}</Badge>
            </div>
            <p className="mt-2 min-h-10 text-sm leading-6 text-[#667085]">{step.text}</p>
            {"hint" in step && step.hint ? <div className="mt-3">{step.hint}</div> : null}
            <div className="mt-3 flex flex-wrap gap-2">{step.action}</div>
          </div>
        ))}
      </div>

      <details className="mt-4 rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
        <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">查看细项检查和修复按钮</summary>
        <div className="mt-3 grid gap-3 md:grid-cols-4">
          {readiness.checks.map((item) => (
            <div key={item.label} className={`rounded-md border p-3 ${item.ok ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f8d99a] bg-[#fffaf0]"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#18212f]">{item.label}</span>
                <Badge tone={item.ok ? "green" : "amber"}>{item.ok ? "可用" : "待补"}</Badge>
              </div>
              <p className="mt-2 text-xs leading-5 text-[#667085]">{item.text}</p>
              <ReadinessCardActions label={item.label} ok={item.ok} paperId={paper.id} actions={actions} />
            </div>
          ))}
        </div>
      </details>
    </Panel>
  );
}

function ReadinessCardActions({ label, ok, paperId, actions }: { label: string; ok: boolean; paperId: string; actions: ReadinessActions }) {
  if (label === "基础信息") {
    return (
      <div className="mt-3 space-y-3">
        {actions.hasMetadataSuggestions ? (
          <SuggestionNotice
            title={`基础信息建议已生成 ${actions.metadataSuggestionCount} 项`}
            text="结果在下方基础信息表单；每个字段下都有“建议”和来源说明。"
            href="#metadata-review"
            hrefLabel="查看建议"
            primaryLabel={!ok ? "填入空缺" : undefined}
            onPrimary={!ok ? actions.onApplyMissingMetadata : undefined}
            disabled={actions.busy}
          />
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={actions.onGenerateMetadata} disabled={actions.busy}>
            生成建议
          </Button>
          {!ok && actions.hasMetadataSuggestions ? (
            <Button type="button" variant="secondary" onClick={actions.onApplyMissingMetadata} disabled={actions.busy}>
              填入空缺
            </Button>
          ) : null}
          <Button type="button" variant={ok ? "secondary" : "primary"} onClick={actions.onSaveMetadata} disabled={actions.busy}>
            {ok ? "检查编辑" : "保存检查"}
          </Button>
        </div>
      </div>
    );
  }

  if (label === "正文质量") {
    return (
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={actions.onExtractText} disabled={actions.busy || !actions.hasStorageKey}>
          重提文本
        </Button>
        {!ok ? (
          <Button type="button" variant="secondary" onClick={actions.onRunOcr} disabled={actions.busy || !actions.hasStorageKey}>
            OCR
          </Button>
        ) : null}
      </div>
    );
  }

  if (label === "关键信息") {
    return (
      <div className="mt-3 space-y-3">
        {actions.hasPendingKeyInfo ? (
          <SuggestionNotice
            title={`关键内容建议已生成 ${actions.keyInfoSuggestionCount} 项`}
            text="结果在下方“第 2 步：确认主题、方法和结论”；确认前不会覆盖正式字段。"
            href="#key-info-review"
            hrefLabel="查看字段建议"
            primaryLabel="填入建议"
            onPrimary={actions.onApplyKeyInfoSuggestions}
            disabled={actions.busy}
          />
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={actions.onExtractKeyInfo} disabled={actions.busy}>
            生成建议
          </Button>
          {actions.hasPendingKeyInfo ? (
            <Button type="button" variant="secondary" onClick={actions.onApplyKeyInfoSuggestions} disabled={actions.busy}>
              填入建议
            </Button>
          ) : null}
          <Button type="button" variant={ok ? "secondary" : "primary"} onClick={actions.onSaveKeyInfo} disabled={actions.busy}>
            {ok ? "编辑检查" : "保存检查"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <Link href={`/reader?paperId=${paperId}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
        去阅读摘句
      </Link>
    </div>
  );
}

function SuggestionNotice({
  title,
  text,
  href,
  hrefLabel,
  primaryLabel,
  onPrimary,
  disabled,
}: {
  title: string;
  text: string;
  href: string;
  hrefLabel: string;
  primaryLabel?: string;
  onPrimary?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="rounded-md border border-[#bfe8d8] bg-white px-3 py-2 text-xs leading-5 text-[#315c59]">
      <div className="font-semibold text-[#0f766e]">{title}</div>
      <p className="mt-1">{text}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <a href={href} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#cbd5d1] bg-white px-2.5 py-1 text-xs font-semibold text-[#344054] hover:bg-[#eef6f3]">
          {hrefLabel}
        </a>
        {primaryLabel && onPrimary ? (
          <Button type="button" variant="secondary" onClick={onPrimary} disabled={disabled} className="min-h-8 px-2.5 py-1 text-xs">
            {primaryLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function buildReadinessScore(paper: Paper, metadataIssues: number, keyInfoIssues: number, hasPendingKeyInfo: boolean, textBlockCount: number): ReadinessScore {
  const hasMetadata = metadataIssues === 0;
  const hasReadableText = paper.ocrStatus !== "needs_ocr" && textBlockCount > 0;
  const hasKeyInfo = !hasPendingKeyInfo && keyInfoIssues === 0 && Boolean(paper.researchTopic || paper.researchMethod || paper.mainFindings);
  const hasEvidence = Boolean((paper.excerpts ?? []).length);
  let score = 100;
  if (!hasMetadata) score -= Math.min(35, metadataIssues * 12);
  if (!hasReadableText) score -= 25;
  if (!hasKeyInfo) score -= 20;
  if (!hasEvidence) score -= 10;
  score = Math.max(0, Math.min(100, score));
  const tone = score >= 78 ? "green" : score >= 45 ? "amber" : "red";
  const label = score >= 78 ? "可以进入综述" : score >= 45 ? "先复核再使用" : "不建议直接使用";
  const nextAction = !hasMetadata
    ? "先补齐题名、作者、期刊、年份和摘要；这些字段决定引用、筛选和矩阵质量。"
    : !hasReadableText
      ? "这篇文献的文本层还不稳定，先运行 OCR 或补录摘要，避免乱码进入结论。"
      : !hasKeyInfo
        ? "先确认主题、方法、理论和主要结论，确认后再进入矩阵。"
        : !hasEvidence
          ? "建议精读并保存至少一条原文摘录，让结论有证据来源。"
          : "基础信息、正文和证据都比较完整，可以进入阅读、证据链或文献矩阵。";
  return {
    score,
    label,
    tone,
    nextAction,
    checks: [
      { label: "基础信息", ok: hasMetadata, text: hasMetadata ? "题名、作者、期刊等字段已可用于引用。" : `还有 ${metadataIssues} 项会影响引用和矩阵。` },
      { label: "正文质量", ok: hasReadableText, text: hasReadableText ? "已有可读文本，可用于搜索和摘录。" : "需要 OCR 或人工补录摘要。" },
      { label: "关键信息", ok: hasKeyInfo, text: hasKeyInfo ? "主题、方法或结论已确认。" : "AI 候选或空缺字段还需要确认。" },
      { label: "证据素材", ok: hasEvidence, text: hasEvidence ? "已有摘录或证据链线索。" : "还没有可追溯的原文证据。" },
    ],
  };
}

function MetadataReviewPanel({
  draft,
  suggestions,
  checks,
  actionMessage,
  busy,
  onChange,
  onGenerateSuggestions,
  onApplySuggestion,
  onApplyMissingSuggestions,
  onSave,
}: {
  draft: MetadataDraft;
  suggestions: MetadataSuggestionResponse | null;
  checks: CheckMessage[];
  actionMessage: string;
  busy: boolean;
  onChange: (field: keyof MetadataDraft, value: string) => void;
  onGenerateSuggestions: () => void;
  onApplySuggestion: (field: keyof MetadataDraft) => void;
  onApplyMissingSuggestions: () => void;
  onSave: () => void;
}) {
  const missingChecks = checks.filter((item) => item.tone !== "green");
  const suggestionCount = countMetadataSuggestions(suggestions);
  const adoptedCount = countAdoptedMetadataSuggestions(draft, suggestions);
  const unresolvedFields = metadataDraftFields.filter((field) => !cleanDisplayValue(draft[field]) && !cleanDisplayValue(suggestions?.suggestions?.[field]));
  return (
    <Panel>
      <PanelHeader
        title="先确认文献基础信息"
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={onGenerateSuggestions} disabled={busy}>
              <Sparkles className="h-4 w-4" aria-hidden />
              联网补全
            </Button>
            <Button variant="secondary" onClick={onApplyMissingSuggestions} disabled={busy || !suggestions}>
              <Check className="h-4 w-4" aria-hidden />
              填入空缺
            </Button>
            <Button onClick={onSave} disabled={busy}>
              <Save className="h-4 w-4" aria-hidden />
              保存并检查
            </Button>
          </div>
        }
      />
      <div className="border-b border-[#e4e7e2] bg-[#f8faf7] px-4 py-3 text-sm leading-6 text-[#667085]">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <span>先确认题名、作者、期刊、年份和摘要。系统会综合 PDF 首页线索、Crossref 开放元数据和 AI 摘要草稿给出建议，不会下载或绕过任何付费全文。</span>
          <div className="flex shrink-0 flex-wrap gap-2">
            {missingChecks.length ? (
              missingChecks.slice(0, 5).map((item) => (
                <Badge key={item.field} tone={item.tone}>
                  待补：{item.field}
                </Badge>
              ))
            ) : (
              <Badge tone="green">基础信息可用</Badge>
            )}
          </div>
        </div>
      </div>
      {suggestions?.openMetadata ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-[#d7eee7] bg-[#f0fbf6] px-4 py-3 text-sm leading-6 text-[#0f766e]">
          <Badge tone="green">开放元数据</Badge>
          <span>
            已匹配 {suggestions.openMetadata.provider || "Crossref"}，置信度约 {Math.round((suggestions.openMetadata.confidence ?? 0) * 100)}%。请确认后再保存到正式文献信息。
          </span>
          {suggestions.openMetadata.url ? (
            <a href={suggestions.openMetadata.url} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">
              查看开放记录
            </a>
          ) : null}
        </div>
      ) : null}
      {suggestions?.openAccessCandidate ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-[#d7eee7] bg-[#f7fffb] px-4 py-3 text-sm leading-6 text-[#0f766e]">
          <Badge tone="green">开放访问候选</Badge>
          <span>
            找到可能的开放全文链接，来源 {suggestions.openAccessCandidate.provider || "开放元数据"}，置信度约 {Math.round((suggestions.openAccessCandidate.confidence ?? 0) * 100)}%。
          </span>
          <a href={suggestions.openAccessCandidate.url} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">
            打开核对
          </a>
          <span className="text-xs text-[#667085]">{suggestions.openAccessCandidate.reminder || "确认合法后，可复制到下方开放获取链接字段保存。"}</span>
        </div>
      ) : null}
      <MetadataQualityGatePanel gate={suggestions?.qualityGate} />
      <MetadataFieldDiagnosticsPanel diagnostics={suggestions?.fieldDiagnostics} />
      <MetadataActionMessage message={actionMessage} />
      <CheckSummary messages={checks} />
      {suggestions?.warnings?.length ? (
        <div className="space-y-1 border-b border-[#e4e7e2] bg-[#fff8e6] px-4 py-3 text-sm leading-6 text-[#92400e]">
          {suggestions.warnings.map((warning) => (
            <div key={warning}>{warning}</div>
          ))}
        </div>
      ) : null}
      {suggestions ? (
        <div className="border-b border-[#e4e7e2] bg-white px-4 py-3 text-sm leading-6 text-[#475467]">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <span>
              已生成 {suggestionCount} 项建议，已采用 {adoptedCount} 项。采用只是写入草稿，点击“保存并检查”后才会进入正式文献信息。
            </span>
            {unresolvedFields.length ? (
              <Badge tone="amber">仍需处理：{unresolvedFields.map((field) => metadataFieldLabel(field)).join("、")}</Badge>
            ) : (
              <Badge tone="green">建议和空缺已处理</Badge>
            )}
          </div>
        </div>
      ) : null}
      <div className="grid gap-4 p-4 lg:grid-cols-2">
        <MetadataField label="题名" field="title" value={draft.title} suggestions={suggestions} diagnostic={suggestions?.fieldDiagnostics?.title} onChange={onChange} onApply={onApplySuggestion} />
        <MetadataField label="作者" field="authors" value={draft.authors} suggestions={suggestions} diagnostic={suggestions?.fieldDiagnostics?.authors} onChange={onChange} onApply={onApplySuggestion} />
        <MetadataField label="期刊" field="journal" value={draft.journal} suggestions={suggestions} diagnostic={suggestions?.fieldDiagnostics?.journal} onChange={onChange} onApply={onApplySuggestion} />
        <MetadataField label="年份" field="year" value={draft.year} suggestions={suggestions} diagnostic={suggestions?.fieldDiagnostics?.year} onChange={onChange} onApply={onApplySuggestion} />
        <MetadataField label="DOI" field="doi" value={draft.doi} suggestions={suggestions} diagnostic={suggestions?.fieldDiagnostics?.doi} onChange={onChange} onApply={onApplySuggestion} />
        <MetadataField label="关键词" field="keywords" value={draft.keywords} suggestions={suggestions} diagnostic={suggestions?.fieldDiagnostics?.keywords} onChange={onChange} onApply={onApplySuggestion} />
        <MetadataField label="摘要" field="abstract" value={draft.abstract} suggestions={suggestions} diagnostic={suggestions?.fieldDiagnostics?.abstract} onChange={onChange} onApply={onApplySuggestion} multiline className="lg:col-span-2" />
      </div>
      <CitationReadinessPanel draft={draft} />
    </Panel>
  );
}

function CitationReadinessPanel({ draft }: { draft: MetadataDraft }) {
  const authors = parseMetadataAuthors(draft.authors);
  const year = cleanDisplayValue(draft.year) || "n.d.";
  const title = cleanDisplayValue(draft.title) || "题名待补";
  const journal = cleanDisplayValue(draft.journal);
  const doi = cleanDisplayValue(draft.doi);
  const missing = [
    !title || title === "题名待补" ? "题名" : "",
    !authors.length ? "作者" : "",
    !journal ? "期刊" : "",
    year === "n.d." ? "年份" : "",
  ].filter(Boolean);
  const apa = `${authors.length ? joinPreviewAuthors(authors, "apa") : "Unknown author"} (${year}). ${title}.${journal ? ` ${journal}.` : ""}${doi ? ` https://doi.org/${doi.replace(/^https?:\/\/doi.org\//, "")}` : ""}`;
  const gb = `${authors.length ? authors.join(", ") : "作者待补"}. ${title}[J]. ${journal || "期刊待补"}, ${year}. ${doi ? `DOI:${doi}.` : ""}`;
  const bibKey = `${authors[0]?.split(/\s+/).at(-1) ?? "paper"}${year}${title.slice(0, 2)}`.replace(/[^\w\u4e00-\u9fff]/g, "") || "paper";
  const bib = `@article{${bibKey}, title={${title}}, author={${authors.join(" and ") || "作者待补"}}, year={${year}}${journal ? `, journal={${journal}}` : ""}${doi ? `, doi={${doi}}` : ""} }`;
  const nextAction = missing.length
    ? `先补 ${missing.join("、")}。这些字段缺失时，Word 插件、CSL 样式、GB/T 和 APA 导出都会不完整。`
    : "基础引用字段已可用。下一步可在设置中维护 CSL/期刊模板，或导出 BibTeX/RIS 给 Zotero、EndNote、Word 插件使用。";

  return (
    <div className="border-t border-[#e4e7e2] bg-[#fafbf8] px-4 py-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[#18212f]">引用就绪度</h3>
            <Badge tone={missing.length ? "amber" : "green"}>{missing.length ? `待补 ${missing.length} 项` : "可导出"}</Badge>
          </div>
          <p className="mt-1 text-xs leading-5 text-[#667085]">{nextAction}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge tone="green">GB/T 7714</Badge>
          <Badge tone="green">APA</Badge>
          <Badge tone="green">BibTeX/RIS</Badge>
          <Badge tone="amber">CSL/Word 插件预留</Badge>
        </div>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <CitationPreview label="APA 预览" value={apa} />
        <CitationPreview label="GB/T 7714 预览" value={gb} />
        <CitationPreview label="BibTeX 预览" value={bib} />
      </div>
    </div>
  );
}

function CitationPreview({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-xs leading-5">
      <div className="mb-1 font-semibold text-[#475467]">{label}</div>
      <div className="line-clamp-4 break-words text-[#344054]">{value}</div>
    </div>
  );
}

function parseMetadataAuthors(value?: string | null) {
  return cleanDisplayValue(value)
    .split(/[;；、,，]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function joinPreviewAuthors(authors: string[], style: "apa" | "plain") {
  if (style === "apa" && authors.length > 1) return `${authors.slice(0, -1).join(", ")} & ${authors.at(-1)}`;
  return authors.join(", ");
}

function MetadataActionMessage({ message }: { message: string }) {
  if (!message) return null;
  return <div className="border-b border-[#d7eee7] bg-[#f0fbf6] px-4 py-3 text-sm leading-6 text-[#0f766e]">{message}</div>;
}

function MetadataFieldDiagnosticsPanel({ diagnostics }: { diagnostics?: MetadataSuggestionResponse["fieldDiagnostics"] }) {
  if (!diagnostics) return null;
  const entries = metadataDraftFields
    .map((field) => ({ field, item: diagnostics[field] }))
    .filter((entry): entry is { field: keyof MetadataDraft; item: MetadataFieldDiagnostic } => Boolean(entry.item));
  if (!entries.length) return null;

  const attentionCount = entries.filter((entry) => entry.item.status === "missing" || entry.item.status === "blocked" || entry.item.status === "suggested").length;

  return (
    <details className="border-b border-[#e4e7e2] bg-white px-4 py-3" open={attentionCount > 0}>
      <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">
        字段检查清单
        <span className="ml-2 text-xs font-normal text-[#667085]">
          {attentionCount ? `${attentionCount} 项需要你确认或补充` : "全部字段已有处理说明"}
        </span>
      </summary>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {entries.map(({ field, item }) => (
          <div key={field} className={`rounded-md border px-3 py-2 text-xs leading-5 ${metadataDiagnosticClass(item.status)}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{item.label}</span>
              <Badge tone={metadataDiagnosticTone(item.status)}>{metadataDiagnosticStatusLabel(item.status)}</Badge>
            </div>
            <div className="mt-1">{item.message}</div>
            <div className="mt-1 text-[#667085]">下一步：{item.nextAction}</div>
            {item.source ? (
              <div className="mt-1 text-[#667085]">
                来源：{item.source}
                {typeof item.confidence === "number" ? ` · 置信度 ${Math.round(item.confidence * 100)}%` : ""}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </details>
  );
}

function metadataDiagnosticTone(status: MetadataFieldDiagnostic["status"]): "neutral" | "green" | "amber" | "red" | "violet" {
  if (status === "ready" || status === "kept") return "green";
  if (status === "suggested" || status === "missing") return "amber";
  if (status === "blocked") return "red";
  return "neutral";
}

function metadataDiagnosticStatusLabel(status: MetadataFieldDiagnostic["status"]) {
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

function metadataDiagnosticClass(status: MetadataFieldDiagnostic["status"]) {
  if (status === "ready" || status === "kept") return "border-[#cfe5df] bg-[#f4fbf8] text-[#0f766e]";
  if (status === "blocked") return "border-[#f4a7a1] bg-[#fff5f4] text-[#b42318]";
  return "border-[#f6d58d] bg-[#fffaf0] text-[#92400e]";
}

function MetadataField({
  label,
  field,
  value,
  suggestions,
  diagnostic,
  multiline = false,
  className = "",
  onChange,
  onApply,
}: {
  label: string;
  field: keyof MetadataDraft;
  value: string;
  suggestions: MetadataSuggestionResponse | null;
  diagnostic?: MetadataFieldDiagnostic;
  multiline?: boolean;
  className?: string;
  onChange: (field: keyof MetadataDraft, value: string) => void;
  onApply: (field: keyof MetadataDraft) => void;
}) {
  const suggestion = cleanDisplayValue(suggestions?.suggestions?.[field]);
  const source = suggestions?.sources?.[field];
  const adopted = Boolean(suggestion) && cleanDisplayValue(value) === suggestion;
  const savedOrConfirmed = Boolean(cleanDisplayValue(value)) && (diagnostic?.status === "ready" || diagnostic?.status === "kept");
  const draftAdopted = adopted && !savedOrConfirmed;
  const missingGuide = !suggestion && suggestions ? metadataMissingGuide(field, Boolean(cleanDisplayValue(value)), suggestions.textQuality) : null;
  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs font-medium text-[#475467]">
          {label}
          {savedOrConfirmed ? <Badge tone="green">已保存/已确认</Badge> : null}
          {draftAdopted ? <Badge tone="amber">已填入，待保存</Badge> : null}
        </span>
        {suggestion ? (
          <button type="button" onClick={() => onApply(field)} className="text-xs font-medium text-[#0f766e] hover:underline" aria-label={`采用${label}建议`}>
            {draftAdopted ? "重新采用" : savedOrConfirmed ? "用建议覆盖" : "采用建议"}
          </button>
        ) : null}
      </div>
      {multiline ? (
        <Textarea id={`metadata-${field}`} value={value} onChange={(event) => onChange(field, event.target.value)} rows={5} placeholder={`补充${label}`} />
      ) : (
        <Input id={`metadata-${field}`} value={value} onChange={(event) => onChange(field, event.target.value)} placeholder={`补充${label}`} />
      )}
      {suggestion ? (
        <div className={`rounded-md border px-3 py-2 text-xs leading-5 ${adopted ? "border-[#bfe8d8] bg-[#f0fbf6] text-[#315c59]" : "border-[#d9ded7] bg-[#fafbf8] text-[#667085]"}`}>
          <div className="flex flex-wrap items-center gap-2 font-medium text-[#344054]">
            <span>建议：{suggestion}</span>
            {savedOrConfirmed ? <Badge tone="green">已在正式信息中</Badge> : null}
            {draftAdopted ? <Badge tone="amber">已写入上方输入框</Badge> : null}
          </div>
          {source ? (
            <div className="mt-1">
              来源：{source.source} · 置信度 {Math.round(source.confidence * 100)}%
              {source.reason ? ` · ${source.reason}` : ""}
              {source.url ? (
                <>
                  {" · "}
                  <a href={source.url} target="_blank" rel="noreferrer" className="font-semibold text-[#0f766e] underline underline-offset-2">
                    查看来源
                  </a>
                </>
              ) : null}
            </div>
          ) : null}
          {draftAdopted ? <div className="mt-1 font-medium text-[#92400e]">下一步：检查无误后点击“保存并检查”，正式写入文献库。</div> : null}
          {savedOrConfirmed ? <div className="mt-1 font-medium text-[#0f766e]">状态：这个字段已保存或已有可信内容；如发现错误，可直接改上方输入框再保存。</div> : null}
        </div>
      ) : missingGuide ? (
        <div className="rounded-md border border-[#f8d99a] bg-[#fffaf0] px-3 py-2 text-xs leading-5 text-[#92400e]">
          <div className="font-medium">AI 没有生成建议的原因</div>
          <div className="mt-1">原因：{missingGuide.reason}</div>
          <div className="mt-1">下一步：{missingGuide.next}</div>
        </div>
      ) : null}
    </div>
  );
}

function MetadataQualityGatePanel({ gate }: { gate?: MetadataSuggestionResponse["qualityGate"] }) {
  if (!gate) return null;
  const tone = gate.score >= 86 ? "green" : gate.score >= 68 ? "amber" : "red";
  const panelClass =
    tone === "green"
      ? "border-[#b9dcd4] bg-[#f0fbf6] text-[#0f766e]"
      : tone === "amber"
        ? "border-[#f6d58d] bg-[#fff8e8] text-[#92400e]"
        : "border-[#f4a7a1] bg-[#fff5f4] text-[#b42318]";

  return (
    <div className={`border-b px-4 py-3 text-sm leading-6 ${panelClass}`}>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="font-semibold">
            元数据可信度 {gate.score} 分 · {gate.label}
          </div>
          <div className="mt-1">{gate.nextAction}</div>
        </div>
        {gate.blockingFields.length ? (
          <div className="flex flex-wrap gap-2">
            {gate.blockingFields.map((field) => (
              <Badge key={field} tone={tone}>
                先处理：{field}
              </Badge>
            ))}
          </div>
        ) : (
          <Badge tone="green">可进入阅读</Badge>
        )}
      </div>
      {gate.warnings.length ? (
        <ul className="mt-2 list-inside list-disc space-y-1">
          {gate.warnings.slice(0, 4).map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function CheckSummary({ messages }: { messages: CheckMessage[] }) {
  if (!messages.length) return null;
  return (
    <div className="grid gap-2 border-b border-[#e4e7e2] bg-white px-4 py-3 md:grid-cols-2">
      {messages.map((item) => (
        <div key={`${item.field}-${item.message}`} className="flex items-start gap-2 text-sm leading-6 text-[#475467]">
          <Badge tone={item.tone}>{item.field}</Badge>
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}

function KeyInfoActionMessage({ message }: { message: string }) {
  if (!message) return null;
  return <div className="border-b border-[#d7eee7] bg-[#f0fbf6] px-4 py-3 text-sm leading-6 text-[#0f766e]">{message}</div>;
}

function KeyInfoReviewOverview({
  paper,
  pending,
  draft,
  statuses,
  onApplyAll,
  onSave,
  busy,
}: {
  paper: Paper;
  pending: PendingKeyInfo | null;
  draft: Record<string, string>;
  statuses: KeyInfoFieldStatus;
  onApplyAll: () => void;
  onSave: () => void;
  busy: boolean;
}) {
  const stats = buildKeyInfoReviewStats(paper, pending, draft, statuses);
  const progress = Math.round(((stats.accepted + stats.notApplicable + stats.needsEvidence) / keyInfoFields.length) * 100);
  const primaryNext =
    stats.needsEvidence > 0
      ? "黄色项不会进入正式矩阵。建议先去阅读页保存原文句，或确认它确实不适用。"
      : stats.pending > 0
        ? "先点击“一键整理建议”，系统会把字段分成可采用、需补证据和不适用。"
        : "可以保存并检查；保存后会同步到文献矩阵、知识网络和证据链候选。";

  return (
    <div className="border-b border-[#e4e7e2] bg-[#f8faf7] px-4 py-4">
      <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-md border border-[#d9ded7] bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-[#18212f]">AI 建议审核台</div>
              <p className="mt-1 text-sm leading-6 text-[#667085]">这里不是直接生成结论，而是把每个字段整理成“可采用、需补证据、不适用”。你确认后，才会进入正式知识网络。</p>
            </div>
            <Badge tone={progress >= 88 ? "green" : "amber"}>处理进度 {progress}%</Badge>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e6ebe7]">
            <div className="h-full rounded-full bg-[#0f766e]" style={{ width: `${Math.max(8, progress)}%` }} />
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-4">
            <KeyInfoStat label="可采用建议" value={stats.suggestions} tone="green" />
            <KeyInfoStat label="已采用" value={stats.accepted} tone="green" />
            <KeyInfoStat label="需补证据" value={stats.needsEvidence} tone="amber" />
            <KeyInfoStat label="不适用/跳过" value={stats.notApplicable + stats.ignored} tone="neutral" />
          </div>
        </div>
        <div className="rounded-md border border-[#d9ded7] bg-white p-3">
          <div className="text-sm font-semibold text-[#18212f]">下一步</div>
          <p className="mt-1 min-h-12 text-sm leading-6 text-[#667085]">{primaryNext}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" onClick={onApplyAll} disabled={busy || !pending}>
              <Sparkles className="h-4 w-4" aria-hidden />
              一键整理建议
            </Button>
            <Button type="button" variant="secondary" onClick={onSave} disabled={busy}>
              <Check className="h-4 w-4" aria-hidden />
              保存并检查
            </Button>
          </div>
          <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
            <KeyInfoNextLink href={`/reader?paperId=${paper.id}`} title="补原文证据" text="去阅读页选中一句原文，保存为证据句。" />
            <KeyInfoNextLink href={`/knowledge?q=${encodeURIComponent(paper.researchTopic || paper.title)}`} title="看知识网络" text="查看这篇文献进入了哪些主题、理论和方法节点。" />
            <KeyInfoNextLink href={`/review?paperId=${paper.id}`} title="进综述矩阵" text="把已确认字段放进矩阵比较，不确定项会标黄。" />
          </div>
          {!pending ? <p className="mt-2 text-xs leading-5 text-[#92400e]">还没有新的 AI 建议。先点“重新生成建议”，再整理。</p> : null}
        </div>
      </div>
    </div>
  );
}

function KeyInfoNextLink({ href, title, text }: { href: string; title: string; text: string }) {
  return (
    <Link href={href} className="rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 transition hover:border-[#99d6cd] hover:bg-[#eef8f5]">
      <span className="block font-semibold text-[#18212f]">{title}</span>
      <span className="mt-1 block text-xs leading-5 text-[#667085]">{text}</span>
    </Link>
  );
}

function KeyInfoStat({ label, value, tone }: { label: string; value: number; tone: "green" | "amber" | "neutral" }) {
  const className =
    tone === "green"
      ? "border-[#bfe8d8] bg-[#f0fbf6] text-[#0f766e]"
      : tone === "amber"
        ? "border-[#f0d698] bg-[#fffaf0] text-[#92400e]"
        : "border-[#d9ded7] bg-[#fafbf8] text-[#475467]";
  return (
    <div className={`rounded-md border px-3 py-2 text-center ${className}`}>
      <div className="text-lg font-semibold">{value}</div>
      <div className="text-xs">{label}</div>
    </div>
  );
}

function InfoCard({
  paperId,
  fieldKey,
  label,
  value,
  suggestion,
  source,
  evidenceCandidate,
  status,
  draftValue,
  onChange,
  onAccept,
  onEdit,
  onIgnore,
  onNeedsEvidence,
  onNotApplicable,
}: {
  paperId: string;
  fieldKey: string;
  label: string;
  value?: string | null;
  suggestion?: string;
  source?: KeyInfoSource;
  evidenceCandidate?: FieldEvidenceCandidate | null;
  status: KeyInfoFieldState;
  draftValue: string;
  onChange: (value: string) => void;
  onAccept?: () => void;
  onEdit: () => void;
  onIgnore: () => void;
  onNeedsEvidence: () => void;
  onNotApplicable: () => void;
}) {
  const field = fieldKey as (typeof keyInfoFields)[number][0];
  const officialValue = trustedKeyInfoValue(field, value);
  const suggestionValue = trustedKeyInfoValue(field, suggestion);
  const draftClean = cleanDisplayValue(draftValue);
  const adopted = status === "accepted" && Boolean(suggestionValue) && draftClean === suggestionValue;
  const isPending = !officialValue;
  const suggestionConfidence = source?.suggestionConfidence;
  const evidenceConfidence = source?.evidenceConfidence ?? source?.confidence;
  const sourceTextForQuality = cleanKeyInfoEvidenceForDisplay(fieldKey, source?.sourceText);
  const suggestionTooCloseToEvidence = suggestionValue && sourceTextForQuality ? keyInfoTextTooClose(suggestionValue, sourceTextForQuality) : false;
  const canAcceptSuggestion = Boolean(onAccept && suggestionValue && !suggestionTooCloseToEvidence);
  const suggestionQuality = suggestionConfidenceLabel(suggestionConfidence, Boolean(suggestionValue));
  const evidenceQuality = evidenceConfidenceLabel(evidenceConfidence, source?.sourceText);
  const statusMeta = keyInfoStatusMeta(status);
  const missingGuide = !suggestionValue ? keyInfoMissingGuide(fieldKey, label, source) : null;
  const provisionalSuggestion = cleanDisplayValue(source?.provisionalSuggestion);
  const provisionalReason = cleanDisplayValue(source?.provisionalReason);
  const provisionalAction = cleanDisplayValue(source?.provisionalAction);
  const optional = isOptionalKeyInfoField(fieldKey);
  const officialChineseAssist = buildChineseAssist(officialValue);
  const suggestionChineseAssist = buildChineseAssist(suggestionValue);
  const writingUse = keyInfoWritingUse(fieldKey);
  const missingEvidenceHref = readerEvidenceHref(paperId, sourceTextForQuality || `${label} ${keyInfoReviewQuestion(fieldKey)}`);
  const [showJudgmentDetails, setShowJudgmentDetails] = useState(false);
  const cardTone =
    status === "ignored"
      ? "border-[#d9ded7] bg-[#f8faf7]"
      : status === "not_applicable"
        ? "border-[#d9ded7] bg-[#f8faf7]"
      : adopted
        ? "border-[#bfe8d8] bg-[#f0fbf6]"
        : status === "needs_evidence" || isPending
        ? "border-[#f0d698] bg-[#fffaf0]"
        : "border-[#d9ded7] bg-white";
  return (
    <div className={`rounded-md border p-3 ${cardTone}`} data-field={fieldKey}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#667085]">
        <div>
          <span className="text-sm font-semibold text-[#18212f]">{label}</span>
          <p className="mt-1 text-xs leading-5 text-[#667085]">
            {keyInfoReviewQuestion(fieldKey)} · 写作位置：{writingUse}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
          {adopted ? <Badge tone="green">已写入草稿，待保存</Badge> : null}
          {isPending ? <Badge tone="amber">正式字段待确认</Badge> : null}
          {suggestionValue ? <span className={`rounded px-2 py-0.5 ${confidenceToneClass(suggestionConfidence, Boolean(suggestionValue))}`}>{suggestionQuality}</span> : null}
          {source ? <span className={`rounded px-2 py-0.5 ${evidenceToneClass(evidenceConfidence)}`}>{evidenceQuality}</span> : null}
        </div>
      </div>

      <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2 text-sm leading-6 text-[#1f2933]">
        <div className="mb-1 text-xs font-medium text-[#667085]">当前正式值</div>
        {officialValue || (status === "not_applicable" ? notApplicableText(fieldKey, label) : "暂缺。请先采用建议、手动修改，或标记为需要补证据。")}
        {officialChineseAssist ? (
          <div className="mt-2 rounded-md border border-[#d7eee7] bg-white px-3 py-2 text-xs leading-5 text-[#0f766e]">
            中文理解：{officialChineseAssist}
          </div>
        ) : null}
      </div>

      {suggestionValue ? (
        <div className="mt-2 space-y-2">
          <div className={`rounded-md border px-3 py-2 ${adopted ? "border-[#bfe8d8] bg-white" : "border-[#f0d698] bg-white"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#667085]">AI 简洁判断</div>
              <div className="flex flex-wrap gap-1">
                <Badge tone={adopted ? "green" : "amber"}>{adopted ? "已采用" : "待确认"}</Badge>
                {typeof evidenceConfidence === "number" ? <Badge tone={evidenceConfidence >= 0.7 ? "green" : evidenceConfidence >= 0.5 ? "amber" : "red"}>证据 {Math.round(evidenceConfidence * 100)}%</Badge> : null}
              </div>
            </div>
            <p className="mt-2 text-sm leading-6 text-[#1f2933]">{suggestionValue}</p>
            {suggestionChineseAssist ? (
              <div className="mt-2 rounded-md border border-[#d7eee7] bg-[#f3fbf8] px-3 py-2 text-xs leading-5 text-[#315c59]">
                中文解释：{suggestionChineseAssist}
              </div>
            ) : null}
            <div className="mt-2 rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2 text-xs leading-5 text-[#667085]">
              <span className="font-semibold text-[#344054]">原文线索：</span>
              {sourceTextForQuality ? <span className="line-clamp-2">{sourceTextForQuality}</span> : "暂缺稳定原文线索，建议去阅读页补证据。"}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => setShowJudgmentDetails((value) => !value)}>
                {showJudgmentDetails ? "收起详细解释" : "查看详细解释"}
              </Button>
              <Link href={readerEvidenceHref(paperId, sourceTextForQuality || suggestionValue)} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1.5 text-sm font-semibold text-[#344054] hover:bg-[#f3f5f2]">
                打开原文核对
              </Link>
            </div>
          </div>
          {showJudgmentDetails ? (
            <EvidenceBasedJudgmentCard
              paperId={paperId}
              fieldKey={fieldKey}
              label={label}
              suggestion={suggestionValue}
              chineseAssist={suggestionChineseAssist}
              source={source}
              adopted={adopted}
            />
          ) : null}
          {adopted ? (
            <div className="rounded-md border border-[#bfe8d8] bg-[#f0fbf6] px-3 py-2 text-xs leading-5 text-[#0f766e]">
              已写入草稿。下一步只做一件事：核对原文证据是否支持这个判断，然后点击“保存并检查”进入正式文献矩阵、知识网络和综述素材。
            </div>
          ) : null}
        </div>
      ) : missingGuide ? (
        <div className="mt-2 space-y-2">
          <div className="rounded-md border border-[#f0d698] bg-white px-3 py-2 text-xs leading-5 text-[#92400e]">
            <div className="font-semibold">AI 没有生成可直接采用建议的原因</div>
            <div className="mt-1">原因：{missingGuide.reason}</div>
            <div className="mt-1">下一步：{missingGuide.next}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link href={missingEvidenceHref} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0b5f59]">
                去阅读页补这项证据
              </Link>
              <button type="button" onClick={onNeedsEvidence} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1 text-xs font-semibold text-[#344054] hover:bg-[#f3f5f2]">
                先标记为需补证据
              </button>
            </div>
          </div>
          {provisionalSuggestion ? (
            <div className="rounded-md border border-[#d7eee7] bg-[#f4fbf8] px-3 py-2 text-xs leading-5 text-[#315c59]">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[#0f766e]">可参考的候选概括</div>
                <Badge tone="amber">需人工改写后确认</Badge>
              </div>
              <p className="text-sm leading-6 text-[#344054]">{provisionalSuggestion}</p>
              {provisionalReason ? <p className="mt-2 text-[#667085]">为什么还不能直接采用：{provisionalReason}</p> : null}
              {provisionalAction ? <p className="mt-1 text-[#667085]">怎么用：{provisionalAction}</p> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onChange(provisionalSuggestion);
                    onEdit();
                  }}
                  className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0b5f59]"
                >
                  填入草稿后修改
                </button>
                <Link href={readerEvidenceHref(paperId, sourceTextForQuality || provisionalSuggestion)} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1 text-xs font-semibold text-[#344054] hover:bg-[#f3f5f2]">
                  打开原文核对
                </Link>
              </div>
            </div>
          ) : null}
          {evidenceCandidate ? (
            <div className="rounded-md border border-[#d7eee7] bg-[#f4fbf8] px-3 py-2 text-xs leading-5 text-[#315c59]">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[#0f766e]">可参考的候选证据</div>
                <Badge tone="amber">不是正式答案</Badge>
              </div>
              <p className="text-[#667085]">{evidenceCandidate.label}{evidenceCandidate.pageNumber ? ` · 第 ${evidenceCandidate.pageNumber} 页` : ""}：{evidenceCandidate.reason}</p>
              <blockquote className="mt-2 line-clamp-4 border-l-4 border-[#0f766e] bg-white py-2 pl-3 text-sm leading-6 text-[#344054]">{evidenceCandidate.text}</blockquote>
              <div className="mt-2 flex flex-wrap gap-2">
                <Link href={readerEvidenceHref(paperId, evidenceCandidate.hrefText)} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#0f766e] bg-white px-3 py-1 text-xs font-semibold text-[#0f766e] hover:bg-[#eef8f5]">
                  打开原文核对
                </Link>
                <button type="button" onClick={onNeedsEvidence} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1 text-xs font-semibold text-[#344054] hover:bg-[#f3f5f2]">
                  确认为需补证据
                </button>
              </div>
              <p className="mt-2 text-[#667085]">用法：先打开原文核对语境和页码，再用自己的话写入上方输入框；系统不会把这段候选原文自动当成结论。</p>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 space-y-2">
        <Textarea value={draftValue} onChange={(event) => onChange(event.target.value)} rows={4} placeholder={`确认或补充${label}`} />
        <div className={`grid gap-2 ${optional ? "sm:grid-cols-5" : "sm:grid-cols-4"}`}>
          <Button type="button" variant={canAcceptSuggestion ? "primary" : "secondary"} onClick={onAccept} disabled={!canAcceptSuggestion}>
            {canAcceptSuggestion ? (adopted ? "重新采用" : "采用到草稿") : suggestionTooCloseToEvidence ? "先修改判断" : "无可采用建议"}
          </Button>
          <Button type="button" variant="secondary" onClick={onEdit}>
            修改
          </Button>
          <Button type="button" variant="secondary" onClick={onNeedsEvidence}>
            需补证据
          </Button>
          <Button type="button" variant="ghost" onClick={onIgnore}>
            忽略
          </Button>
          {optional ? (
            <Button type="button" variant="ghost" onClick={onNotApplicable}>
              不适用
            </Button>
          ) : null}
        </div>
      </div>

      {suggestionTooCloseToEvidence ? (
        <p className="mt-2 rounded-md border border-[#f0d698] bg-[#fff8e6] px-3 py-2 text-xs leading-5 text-[#92400e]">
          系统检测到这条“AI 判断”和原文证据过于接近，已暂停一键采用。请先点“修改”把它改成自己的学术判断，或标记“需补证据”。
        </p>
      ) : null}

      {status === "needs_evidence" ? (
        <p className="mt-2 rounded-md border border-[#f0d698] bg-[#fff8e6] px-3 py-2 text-xs leading-5 text-[#92400e]">
          已标记为“需补证据”。保存时不会把这一项写入正式知识网络；建议去阅读页选中原文句子并保存为摘录后再确认。
          <Link href={missingEvidenceHref} className="ml-2 font-semibold text-[#0f766e] underline underline-offset-2">
            现在去补
          </Link>
        </p>
      ) : null}
      {status === "ignored" ? (
        <p className="mt-2 rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
          已忽略这一项。它不会进入文献矩阵、知识网络和证据链，后续可以重新生成或手动填写。
        </p>
      ) : null}
      {status === "not_applicable" ? (
        <p className="mt-2 rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
          已标记为不适用。{notApplicableText(fieldKey, label)}系统不会把空缺内容误写成知识节点。
        </p>
      ) : null}

      {!suggestionValue && source?.sourceText ? (
        <div className="mt-2 rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 font-medium text-[#344054]">
            <span>来源：{source.sourceSection || "待复核"}</span>
            <Link href={readerEvidenceHref(paperId, source.sourceText)} className="font-semibold text-[#0f766e] hover:underline">
              打开原文定位
            </Link>
          </div>
          <p className="line-clamp-3">{source.sourceText}</p>
          {source.reason ? <p className="mt-1 text-[#98a2b3]">{source.reason}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function EvidenceBasedJudgmentCard({
  paperId,
  fieldKey,
  label,
  suggestion,
  chineseAssist,
  source,
  adopted,
}: {
  paperId: string;
  fieldKey: string;
  label: string;
  suggestion: string;
  chineseAssist: string;
  source?: KeyInfoSource;
  adopted: boolean;
}) {
  const writingUse = keyInfoWritingUse(fieldKey);
  const structuredWritingUse = source?.writingUse || writingUse;
  const sourceText = cleanKeyInfoEvidenceForDisplay(fieldKey, source?.sourceText);
  const sourceSection = source?.sourceSection || source?.label || "原文位置待核对";
  const confidence = source?.evidenceConfidence ?? source?.confidence;
  const evidenceHref = readerEvidenceHref(paperId, sourceText || suggestion);
  const mentorGuide = keyInfoMentorGuide(fieldKey, suggestion, source);
  const evidenceTooClose = sourceText ? keyInfoTextTooClose(suggestion, sourceText) : false;
  const backendReview = keyInfoSourceReviewState(source, adopted);
  const qualityCheck = buildJudgmentQualityCheck({
    suggestion,
    chineseAssist: source?.plainExplanation || chineseAssist,
    sourceText,
    writingUse: structuredWritingUse,
    evidenceTooClose,
  });
  const mentorChecklist = buildMentorReviewChecklist({
    fieldKey,
    suggestion,
    sourceText,
    sourceSection,
    writingUse: structuredWritingUse,
    confidence,
    evidenceTooClose,
    adopted,
  });
  return (
    <div className={`mt-2 overflow-hidden rounded-md border ${adopted ? "border-[#bfe8d8] bg-white" : "border-[#f0d698] bg-white"}`}>
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs ${adopted ? "border-[#d7eee7] bg-[#f0fbf6] text-[#0f766e]" : "border-[#f6d58d] bg-[#fffaf0] text-[#92400e]"}`}>
        <div className="font-semibold">{adopted ? "已采用的学术判断" : "AI 学术判断，确认后才会写入"}</div>
        <div className="flex flex-wrap items-center gap-1">
          <Badge tone={adopted ? "green" : "amber"}>{label}</Badge>
          <Badge tone="neutral">{structuredWritingUse}</Badge>
          <Badge tone={backendReview.tone}>{backendReview.label}</Badge>
          {typeof confidence === "number" ? <Badge tone={confidence >= 0.7 ? "green" : confidence >= 0.5 ? "amber" : "red"}>证据 {Math.round(confidence * 100)}%</Badge> : null}
        </div>
      </div>

      <div className="grid gap-3 p-3 lg:grid-cols-2">
        <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2 text-sm leading-6 text-[#344054]">
          <div className="mb-1 text-xs font-semibold text-[#667085]">1. AI 概括出的学术判断</div>
          <p>{suggestion}</p>
          <p className="mt-2 text-xs leading-5 text-[#667085]">
            这部分应该是“读完后的判断”，不是原文摘录。若你觉得它仍像原文句子，请点“修改”或“需补证据”。
          </p>
        </div>
        <div className="rounded-md border border-[#d7eee7] bg-[#f3fbf8] px-3 py-2 text-sm leading-6 text-[#315c59]">
          <div className="mb-1 text-xs font-semibold text-[#0f766e]">2. 中文解释 / 可理解表达</div>
          <p>{source?.plainExplanation || chineseAssist || buildPlainChineseExplanation(fieldKey, suggestion)}</p>
        </div>
        <details className="rounded-md border border-[#d7eee7] bg-[#fbfffd] px-3 py-2 text-xs leading-5 text-[#315c59] lg:col-span-2">
          <summary className="cursor-pointer">
            <span className="font-semibold text-[#0f766e]">查看判断依据</span>
            <span className="ml-2 text-[#667085]">
              {qualityCheck.label} · {qualityCheck.score} 分 · {mentorChecklist.filter((item) => item.tone === "green").length}/{mentorChecklist.length} 项可用
            </span>
          </summary>
          <div className="mt-3 space-y-3">
            <div className="rounded-md border border-[#d7eee7] bg-[#f8fffc] px-3 py-2">
              <div className="mb-1 font-semibold text-[#0f766e]">导师读法</div>
              <p>{mentorGuide}</p>
            </div>
            <div className="rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-[#667085]">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[#344054]">质量检查：这条 AI 判断能不能用？</div>
                <Badge tone={qualityCheck.tone}>{qualityCheck.label} · {qualityCheck.score} 分</Badge>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {qualityCheck.items.map((item) => (
                  <div key={item.label} className={`rounded-md border px-2.5 py-2 ${item.done ? "border-[#d7eee7] bg-[#f3fbf8] text-[#0f766e]" : "border-[#f0d698] bg-[#fff8e6] text-[#92400e]"}`}>
                    <div className="font-semibold">{item.done ? "已满足" : "需处理"} · {item.label}</div>
                    <p className="mt-1 text-[11px] leading-4">{item.text}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-md border border-[#d7eee7] bg-white px-3 py-2">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[#0f766e]">导师式复核清单</div>
                <Badge tone={mentorChecklist.every((item) => item.tone === "green") ? "green" : "amber"}>
                  {mentorChecklist.filter((item) => item.tone === "green").length}/{mentorChecklist.length} 可用
                </Badge>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {mentorChecklist.map((item) => (
                  <div key={item.title} className={`rounded-md border px-2.5 py-2 ${item.tone === "green" ? "border-[#bfe8d8] bg-white" : item.tone === "red" ? "border-[#f3b7b2] bg-[#fff6f5]" : "border-[#f0d698] bg-[#fffaf0]"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#18212f]">{item.title}</span>
                      <Badge tone={item.tone}>{item.status}</Badge>
                    </div>
                    <p className="mt-1 text-[11px] leading-4 text-[#667085]">{item.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </details>
        <div className="rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-xs leading-5 text-[#667085] lg:col-span-2">
          <div className="mb-1 flex flex-wrap items-center gap-2 font-semibold text-[#344054]">
            <span>3. 原文证据</span>
            <Badge tone={sourceText ? "green" : "amber"}>{sourceText ? sourceSection : "缺少可直接定位的原文句"}</Badge>
            <Badge tone="neutral">只用于核对，不等于 AI 答案</Badge>
          </div>
          {sourceText ? (
            <div className="space-y-2">
              {evidenceTooClose ? (
                <div className="rounded-md border border-[#f0d698] bg-[#fff8e6] px-3 py-2 text-[#92400e]">
                  这条判断和原文证据仍然过近。建议先把它当作摘录核对，不要直接写入综述；可以点击“修改”改成自己的学术判断。
                </div>
              ) : null}
              <blockquote className="max-h-32 overflow-y-auto border-l-4 border-[#0f766e] pl-3 text-sm leading-6 text-[#344054]">{sourceText}</blockquote>
              <Link href={evidenceHref} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f766e] hover:bg-[#eef8f5]">
                打开原文定位
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[#92400e]">当前建议还没有稳定原文句支撑。请到阅读页选中原文句保存为摘录，再回来确认。</p>
              <Link href={evidenceHref} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1.5 text-xs font-semibold text-[#344054] hover:bg-[#f3f5f2]">
                去阅读页补证据
              </Link>
            </div>
          )}
          {source?.reason ? <p className="mt-2 text-[#98a2b3]">来源说明：{source.reason}</p> : null}
        </div>
        <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2 text-xs leading-5 text-[#667085] lg:col-span-2">
          <span className="font-semibold text-[#344054]">4. 可写入位置：</span>
          可用于论文的 <span className="font-semibold text-[#0f766e]">{structuredWritingUse}</span>。正式写作前仍需回到原文核对语境、页码和引用格式。
          {source?.nextAction ? <div className="mt-1 rounded-md bg-white px-2 py-1 text-[#344054]">系统下一步：{source.nextAction}</div> : null}
          {adopted ? <div className="mt-1 font-medium text-[#0f766e]">下一步：点击“保存并检查”，正式写入文献详情、知识网络和综述矩阵。</div> : <div className="mt-1">如果判断合理，点“采用到草稿”；如果证据不足，点“需补证据”；如果这篇文章没有该项，点“不适用”。</div>}
        </div>
      </div>
    </div>
  );
}

function keyInfoSourceReviewState(source?: KeyInfoSource, adopted?: boolean) {
  if (adopted) return { tone: "green" as const, label: "已写入草稿" };
  if (source?.reviewStatus === "ready_for_review") return { tone: "green" as const, label: "可复核采用" };
  if (source?.reviewStatus === "needs_human_review") return { tone: "amber" as const, label: "先人工核对" };
  if (source?.reviewStatus === "blocked") return { tone: "red" as const, label: "已拦截" };
  if (source?.suggestion) return { tone: "amber" as const, label: "待确认" };
  return { tone: "neutral" as const, label: "无安全建议" };
}

function keyInfoTextTooClose(suggestion: string, evidenceText: string) {
  const left = normalizeComparisonText(suggestion);
  const right = normalizeComparisonText(evidenceText);
  if (left.length < 24 || right.length < 24) return false;
  if (right.includes(left) || left.includes(right.slice(0, Math.min(70, right.length)))) return true;
  if (left.length >= 36) {
    const head = left.slice(0, 36);
    const tail = left.slice(-36);
    if (right.includes(head) || right.includes(tail)) return true;
  }
  const leftTokens = new Set(left.match(/[\u4e00-\u9fff]{2,}|[a-zA-Z]{4,}/g) ?? []);
  const rightTokens = new Set(right.match(/[\u4e00-\u9fff]{2,}|[a-zA-Z]{4,}/g) ?? []);
  if (leftTokens.size < 5 || rightTokens.size < 5) return false;
  let hits = 0;
  leftTokens.forEach((token) => {
    if (rightTokens.has(token)) hits += 1;
  });
  return hits / leftTokens.size > 0.58;
}

function buildJudgmentQualityCheck({
  suggestion,
  chineseAssist,
  sourceText,
  writingUse,
  evidenceTooClose,
}: {
  suggestion: string;
  chineseAssist: string;
  sourceText: string;
  writingUse: string;
  evidenceTooClose: boolean;
}) {
  const items = [
    {
      label: "AI 概括",
      done: suggestion.trim().length >= 16 && !evidenceTooClose,
      text: evidenceTooClose ? "判断过于接近原文，建议改写成自己的学术判断。" : "不是简单摘原文，而是读完后的概括。",
    },
    {
      label: "中文解释",
      done: chineseAssist.trim().length >= 8,
      text: "用户能快速理解这条判断是什么意思。",
    },
    {
      label: "原文证据",
      done: sourceText.trim().length >= 12,
      text: "能回到 PDF 中核对语境、页码和引用位置。",
    },
    {
      label: "写作位置",
      done: Boolean(writingUse.trim()),
      text: "知道它应该进入综述、理论机制、方法、结论还是讨论。",
    },
  ];
  const score = Math.max(0, Math.round((items.filter((item) => item.done).length / items.length) * 100 - (evidenceTooClose ? 15 : 0)));
  const tone: "green" | "amber" | "red" = score >= 85 ? "green" : score >= 60 ? "amber" : "red";
  const label = score >= 85 ? "可先采用" : score >= 60 ? "先核对再用" : "不建议直接用";
  return { score, tone, label, items };
}

function buildMentorReviewChecklist({
  fieldKey,
  suggestion,
  sourceText,
  sourceSection,
  writingUse,
  confidence,
  evidenceTooClose,
  adopted,
}: {
  fieldKey: string;
  suggestion: string;
  sourceText: string;
  sourceSection: string;
  writingUse: string;
  confidence?: number;
  evidenceTooClose: boolean;
  adopted: boolean;
}) {
  const hasSuggestion = cleanDisplayValue(suggestion).length >= 12;
  const hasEvidence = cleanDisplayValue(sourceText).length >= 12;
  const confidenceLabel = typeof confidence === "number" ? `${Math.round(confidence * 100)}%` : "待判断";
  const usable = hasSuggestion && hasEvidence && !evidenceTooClose && (typeof confidence !== "number" || confidence >= 0.45);
  const question = keyInfoReviewQuestion(fieldKey);
  return [
    {
      title: "它回答什么问题",
      status: hasSuggestion ? "有判断" : "缺判断",
      tone: hasSuggestion ? "green" : "amber",
      text: `${question} 当前答案应是一句概括后的学术判断，而不是复制原文。`,
    },
    {
      title: "证据是否够稳",
      status: hasEvidence ? `证据 ${confidenceLabel}` : "缺原文",
      tone: !hasEvidence ? "amber" : evidenceTooClose ? "red" : usable ? "green" : "amber",
      text: hasEvidence
        ? `证据来自“${sourceSection}”。需要回到原文核对语境、页码和作者真实表述。`
        : "还没有可定位原文句，建议先到阅读页选中证据句，再确认这条判断。",
    },
    {
      title: "写进哪里",
      status: writingUse || "待定",
      tone: writingUse ? "green" : "amber",
      text: writingUse ? `这条更适合进入“${writingUse}”，不要混到其他卡片里造成综述逻辑混乱。` : "还没有写作位置，暂时只作为阅读线索。",
    },
    {
      title: "下一步动作",
      status: adopted ? "待保存" : usable ? "可采用" : "先复核",
      tone: adopted ? "green" : usable ? "green" : "amber",
      text: adopted
        ? "已经放入草稿，下一步点击“保存并检查”，让它进入文献详情、知识网络和综述矩阵。"
        : usable
          ? "可以点“采用到草稿”；若你不同意表述，先点“修改”，不要直接保存有疑问的判断。"
          : "先点“需补证据”或去阅读页定位原文。没有证据的建议不会进入正式矩阵。",
    },
  ] satisfies Array<{ title: string; status: string; tone: "green" | "amber" | "red"; text: string }>;
}

function keyInfoReviewQuestion(fieldKey: string) {
  const map: Record<string, string> = {
    researchTopic: "这篇文章到底研究什么问题？",
    researchObject: "作者研究的是谁或什么对象？",
    researchRegion: "研究发生在哪个区域或样本范围？",
    dataSources: "作者用什么数据或材料支撑判断？",
    researchMethods: "作者如何证明自己的观点？",
    theoreticalBases: "作者借用了什么理论或机制？",
    coreVariables: "作者实际测量了哪些变量或指标？",
    researchHypotheses: "作者预期变量之间是什么关系？",
    mainArguments: "作者最想让读者接受的主张是什么？",
    secondaryArguments: "还有哪些补充机制、条件或讨论点？",
    mainFindings: "最可靠的研究结果是什么？",
    academicContribution: "它相对已有研究新增了什么？",
    researchGaps: "它暴露了哪些尚未解决的问题？",
    futureDirections: "后续研究还能往哪里推进？",
    innovations: "它在哪个方面有方法、视角或资料创新？",
    limitations: "这项研究在哪些地方不能过度外推？",
    quotableStatements: "哪句话可以作为可回溯引用？",
    relevanceToUser: "它与我的研究主题有什么关系？",
  };
  return map[fieldKey] ?? "这条信息解决哪个阅读判断？";
}

function normalizeComparisonText(value: string) {
  return value
    .replace(/^(本文的可靠结论可概括为|作者的核心观点可概括为|可能的学术贡献是|可能的创新点是|需要复核的局限性是|可记录的研究空白是|后续可发展方向是)[:：]?/i, "")
    .replace(/\[[0-9,\s-]+\]/g, "")
    .replace(/[^\u4e00-\u9fffa-zA-Z0-9]+/g, " ")
    .toLowerCase()
    .trim();
}

function readerEvidenceHref(paperId: string, text?: string | null) {
  const query = cleanDisplayValue(text).replace(/\s+/g, " ").slice(0, 260);
  return query ? `/reader?paperId=${paperId}&q=${encodeURIComponent(query)}` : `/reader?paperId=${paperId}`;
}

function keyInfoWritingUse(fieldKey: string) {
  const map: Record<string, string> = {
    researchTopic: "引言 / 研究问题",
    researchObject: "研究对象说明",
    researchRegion: "研究背景 / 样本说明",
    dataSources: "数据来源",
    researchMethods: "方法说明",
    theoreticalBases: "理论机制",
    coreVariables: "变量设计",
    researchHypotheses: "理论假设",
    mainArguments: "文献综述",
    secondaryArguments: "文献综述 / 讨论",
    mainFindings: "研究结论比较",
    academicContribution: "学术创新",
    researchGaps: "研究空白",
    futureDirections: "未来方向",
    innovations: "创新点比较",
    limitations: "研究不足",
    quotableStatements: "可引用语句",
    relevanceToUser: "选题相关性",
  };
  return map[fieldKey] ?? "文献综述素材";
}

function buildPlainChineseExplanation(fieldKey: string, value: string) {
  const writingUse = keyInfoWritingUse(fieldKey);
  return `${writingUse}里可以把它理解为：${value}`;
}

function keyInfoMentorGuide(fieldKey: string, value: string, source?: KeyInfoSource) {
  const evidenceReady = Boolean(cleanDisplayValue(source?.sourceText));
  const evidenceNote = evidenceReady ? "当前有可回到原文的证据句，可以先作为草稿判断。" : "当前还缺可定位原文证据，只能作为阅读提示，不能直接进入正式综述。";
  const map: Record<string, string> = {
    researchTopic: `先问“这篇文章到底研究什么问题”。如果这个主题能覆盖题名、摘要和结论，就可以作为筛选和归档入口。${evidenceNote}`,
    researchObject: `先确认作者研究的是谁或什么对象，例如农户、村庄、企业、地区或政策工具。对象不清会影响后面的比较维度。${evidenceNote}`,
    dataSources: `这里不是随便写“数据”，而是要能回答数据从哪里来、样本是什么、时间范围是什么。纯理论文章可以标记为不适用。${evidenceNote}`,
    researchMethods: `重点看作者如何证明观点：模型、案例、问卷、政策分析或文献综述。方法判断会进入文献矩阵的方法对比。${evidenceNote}`,
    theoreticalBases: `只把明确出现的理论、机制或分析框架写入这里，不把普通背景句强行包装成理论。${evidenceNote}`,
    coreVariables: `只有实证文章或指标体系文章才需要变量。若文章是理论、政策评论或综述，建议标记为不适用。${evidenceNote}`,
    researchHypotheses: `只记录作者明确提出的 H1/H2 或理论预期；没有显式假设时不要编造。${evidenceNote}`,
    mainArguments: `这是读完文章后最应该带走的“作者主张”。它应该是概括后的判断，而不是原文截图式摘句。${evidenceNote}`,
    secondaryArguments: `这里放机制、异质性、补充观点或讨论点，帮助你写综述时形成层次。${evidenceNote}`,
    mainFindings: `这里必须最稳：它要来自结果、结论或摘要中的发现，不能来自背景描述。${evidenceNote}`,
    academicContribution: `贡献要回答“相对已有研究新增了什么”，如果只是感谢、基金或作者介绍，应直接判为无效。${evidenceNote}`,
    researchGaps: `空白要回答“已有研究没解决什么”，最好能从文献综述或局限性部分找到来源。${evidenceNote}`,
    futureDirections: `未来方向只能来自作者展望或多篇文献比较后的可发展问题，不能把系统猜测当成作者观点。${evidenceNote}`,
    innovations: `创新点必须有作者表述或方法/数据/视角的明确变化，感谢和资助信息不能算创新。${evidenceNote}`,
    limitations: `局限性要区分作者自述局限和我们读者推断。没有原文支持时只作为候选，不进入正式矩阵。${evidenceNote}`,
    quotableStatements: `可引用语句必须保留原文，不做 AI 改写；后续写论文时再按引用格式处理。${evidenceNote}`,
    relevanceToUser: `相关性要结合你的研究主题判断。若没有设置个人研究主题，这一项只能先做粗略提示。${evidenceNote}`,
  };
  return map[fieldKey] || `把这个字段当成阅读检查点：先看它是否回答了具体科研问题，再决定是否保存。${evidenceNote}`;
}

const metadataDraftFields: Array<keyof MetadataDraft> = ["title", "authors", "journal", "year", "abstract", "doi", "keywords"];

function countMetadataSuggestions(suggestions: MetadataSuggestionResponse | null) {
  if (!suggestions?.suggestions) return 0;
  return metadataDraftFields.filter((field) => cleanDisplayValue(suggestions.suggestions[field])).length;
}

function countAdoptedMetadataSuggestions(draft: MetadataDraft, suggestions: MetadataSuggestionResponse | null) {
  if (!suggestions?.suggestions) return 0;
  return metadataDraftFields.filter((field) => {
    const suggestion = cleanDisplayValue(suggestions.suggestions[field]);
    return suggestion && cleanDisplayValue(draft[field]) === suggestion;
  }).length;
}

function markMetadataSuggestionsAfterSave(suggestions: MetadataSuggestionResponse | null, savedDraft: MetadataDraft, checks: CheckMessage[]): MetadataSuggestionResponse | null {
  if (!suggestions) return null;
  const fieldDiagnostics = { ...(suggestions.fieldDiagnostics ?? {}) };
  const failedLabels = new Set(checks.filter((item) => item.tone !== "green").map((item) => item.field));
  for (const field of metadataDraftFields) {
    const value = cleanDisplayValue(savedDraft[field]);
    if (!value) continue;
    if (failedLabels.has(metadataFieldLabel(field))) continue;
    const previous = fieldDiagnostics[field];
    fieldDiagnostics[field] = {
      status: "ready",
      label: metadataFieldLabel(field),
      message: `${metadataFieldLabel(field)}已保存到正式文献信息。`,
      nextAction: "如发现错误，直接修改输入框后再次保存。",
      source: previous?.source,
      confidence: previous?.confidence,
      canApply: false,
    };
  }
  return { ...suggestions, fieldDiagnostics };
}

function countKeyInfoSuggestions(pending: PendingKeyInfo | null) {
  if (!pending?.keyInfo) return 0;
  return keyInfoFields.filter(([field]) => isAdoptableKeyInfoSuggestion(field, trustedKeyInfoValue(field, keyInfoSuggestionValue(pending, field)), pending.sources?.[field])).length;
}

function keyInfoSuggestionValue(pending: PendingKeyInfo | null | undefined, field: string) {
  return pending?.sources?.[field]?.suggestion ?? pending?.keyInfo?.[field] ?? "";
}

function isAdoptableKeyInfoSuggestion(field: (typeof keyInfoFields)[number][0], value?: string | null, source?: KeyInfoSource) {
  const suggestion = trustedKeyInfoValue(field, value);
  if (!suggestion) return false;
  if (!source) return true;

  const reviewStatus = source.reviewStatus || "";
  const suggestionType = source.suggestionType || "";
  const diagnosticText = `${source.diagnostic || ""}\n${source.reason || ""}`.replace(/\s+/g, " ");
  if (reviewStatus === "blocked" || suggestionType === "no_safe_suggestion" || suggestionType.includes("blocked")) return false;
  if (/没有生成可采用建议|没有稳定原文来源句|当前没有稳定原文来源句|低置信来源|只定位到低置信|不视为已核验|不会把它视为已核验|来源句没有足够关键词对应|原文证据置信度只有约|正式建议被拦截/.test(diagnosticText)) {
    return false;
  }

  const evidenceConfidence = source.evidenceConfidence ?? source.confidence;
  if (typeof evidenceConfidence === "number" && evidenceConfidence < keyInfoAdoptionEvidenceThreshold(field)) return false;
  const suggestionConfidence = source.suggestionConfidence;
  if (typeof suggestionConfidence === "number" && suggestionConfidence < 0.56 && keyInfoRequiresEvidenceForAdoption(field)) return false;
  return true;
}

function keyInfoRequiresEvidenceForAdoption(field: (typeof keyInfoFields)[number][0]) {
  return !["researchTopic", "researchObject", "researchRegion", "relevanceToUser"].includes(field);
}

function keyInfoAdoptionEvidenceThreshold(field: (typeof keyInfoFields)[number][0]) {
  if (["academicContribution", "researchGaps", "futureDirections", "innovations", "limitations", "researchHypotheses"].includes(field)) return 0.72;
  if (["mainArguments", "mainFindings", "quotableStatements"].includes(field)) return 0.64;
  if (["dataSources", "researchMethods", "theoreticalBases", "coreVariables", "secondaryArguments"].includes(field)) return 0.58;
  return 0.46;
}

function organizeKeyInfoSuggestions(
  paper: Paper,
  pendingInfo: PendingKeyInfo | null | undefined,
  baseDraft: Record<string, string>,
  currentStatus: KeyInfoFieldStatus = {},
) {
  const nextDraft = { ...baseDraft };
  const organizedFields: KeyInfoFieldStatus = {};
  let acceptedCount = 0;
  let needsEvidenceCount = 0;
  let notApplicableCount = 0;

  for (const [field] of keyInfoFields) {
    const rawSuggestion = cleanDisplayValue(fieldSuggestion(field, paper, keyInfoSuggestionValue(pendingInfo, field)));
    const suggestion = isAdoptableKeyInfoSuggestion(field, rawSuggestion, pendingInfo?.sources?.[field]) ? rawSuggestion : "";
    if (suggestion) {
      nextDraft[field] = suggestion;
      organizedFields[field] = "accepted";
      acceptedCount += 1;
    } else if (shouldSkipMissingKeyInfoField(field, paper, pendingInfo?.sources?.[field])) {
      nextDraft[field] = "";
      organizedFields[field] = "not_applicable";
      notApplicableCount += 1;
    } else {
      organizedFields[field] = "needs_evidence";
      needsEvidenceCount += 1;
    }
  }

  const statuses: KeyInfoFieldStatus = { ...currentStatus, ...organizedFields };
  const firstNeedsEvidence = keyInfoFields.find(([field]) => organizedFields[field] === "needs_evidence")?.[0];
  const firstAccepted = keyInfoFields.find(([field]) => organizedFields[field] === "accepted")?.[0];
  return {
    draft: nextDraft,
    statuses,
    acceptedCount,
    needsEvidenceCount,
    notApplicableCount,
    firstActionableField: firstNeedsEvidence ?? firstAccepted,
  };
}

function buildKeyInfoReviewStats(paper: Paper, pendingInfo: PendingKeyInfo | null, draft: Record<string, string>, statuses: KeyInfoFieldStatus) {
  let suggestions = 0;
  let accepted = 0;
  let needsEvidence = 0;
  let notApplicable = 0;
  let ignored = 0;
  let pending = 0;

  for (const [field] of keyInfoFields) {
    const rawSuggestion = cleanDisplayValue(fieldSuggestion(field, paper, keyInfoSuggestionValue(pendingInfo, field)));
    if (isAdoptableKeyInfoSuggestion(field, rawSuggestion, pendingInfo?.sources?.[field])) suggestions += 1;
    const status = statuses[field] ?? "draft";
    if ((status === "accepted" || status === "edited") && cleanDisplayValue(draft[field])) accepted += 1;
    if (status === "needs_evidence") needsEvidence += 1;
    if (status === "not_applicable") notApplicable += 1;
    if (status === "ignored") ignored += 1;
    if (status === "draft") pending += 1;
  }

  return { suggestions, accepted, needsEvidence, notApplicable, ignored, pending };
}

function metadataFieldLabel(field: keyof MetadataDraft) {
  return (
    {
      title: "题名",
      authors: "作者",
      journal: "期刊",
      year: "年份",
      abstract: "摘要",
      doi: "DOI",
      keywords: "关键词",
    }[field] ?? field
  );
}

function keyInfoFieldLabel(fieldKey: string) {
  return keyInfoFields.find(([field]) => field === fieldKey)?.[1] ?? fieldKey;
}

function metadataMissingGuide(field: keyof MetadataDraft, hasValue: boolean, textQuality?: MetadataSuggestionResponse["textQuality"]): MissingGuide {
  if (hasValue) {
    return {
      reason: "这个字段已经有内容，AI 不会覆盖用户已填信息。",
      next: "如需调整，可手动编辑；确认无误后点击“保存检查”。",
    };
  }

  const lowQuality = textQuality && !textQuality.usable;
  const qualityReason = lowQuality
    ? "当前 PDF 文本质量偏低，系统没有找到足够稳定的原文线索。"
    : "系统没有找到稳定来源，避免编造文献信息。";
  const qualityNext = lowQuality ? "先 OCR 或重新提取文本，再重新生成建议。" : "可以重新生成建议；如果仍没有，就需要人工核对原文或数据库记录。";
  const guides: Record<keyof MetadataDraft, MissingGuide> = {
    title: {
      reason: lowQuality ? qualityReason : "没有在 PDF 首页、PDF 元数据或文件名中找到可信题名。",
      next: "优先核对 PDF 首页题名；文件名可靠时可以直接采用文件名。",
    },
    authors: {
      reason: "没有定位到稳定作者行；系统不会根据单位、致谢或正文人名乱推作者。",
      next: "从 PDF 首页作者行、数据库记录或期刊页面复制作者；暂时不确定可以先留空。",
    },
    journal: {
      reason: "没有找到稳定期刊行或开放元数据匹配。",
      next: "从 PDF 首页、页眉页脚、数据库记录或期刊页面补充；找不到时可以暂时留空。",
    },
    year: {
      reason: "没有从卷期、出版页、收稿日期或文件名中识别出可信年份。",
      next: "补充 4 位年份；不确定时先留空，保存检查会继续提醒。",
    },
    abstract: {
      reason: lowQuality ? qualityReason : "没有找到可读摘要段；如果摘要是粘连文本或乱码，系统会拦截坏摘要。",
      next: "先 OCR/重提文本，或从原文摘要段复制；真实 AI 可用时也可生成摘要草稿。",
    },
    doi: {
      reason: "没有匹配到 DOI 规则；部分中文期刊本身没有 DOI。",
      next: "有 DOI 就从数据库或 PDF 复制；没有 DOI 可以留空，系统不会生成虚假 DOI。",
    },
    keywords: {
      reason: "没有找到关键词段，或关键词文本层不稳定。",
      next: "可先生成关键内容，再把主题、方法、理论整理为关键词草稿。",
    },
  };
  return guides[field] ?? { reason: qualityReason, next: qualityNext };
}

function keyInfoMissingGuide(fieldKey: string, label: string, source?: KeyInfoSource): MissingGuide {
  if (source?.diagnostic) {
    return {
      reason: source.diagnostic,
      next: isOptionalKeyInfoField(fieldKey)
        ? "如果原文确实没有这一项，可以点“不适用”或“忽略”；如果需要进入矩阵，请先到阅读页保存对应原文证据。"
        : "建议到 PDF 摘要、方法、结果或结论部分核对；找到依据后再手动补充或重新生成建议。",
    };
  }
  const lowConfidence =
    source && typeof source.confidence === "number" && source.confidence < 0.5
      ? `系统只找到低置信来源（约 ${Math.round(source.confidence * 100)}%）：${source.reason || "来源句不足以支撑该字段。"}`
      : "";
  const guides: Record<string, MissingGuide> = {
    researchTopic: {
      reason: lowConfidence || "题名、摘要和关键词中没有稳定表达研究问题，或 PDF 文本层不可读。",
      next: "先核对题名和摘要；必要时在阅读页选中研究问题句保存为摘录。",
    },
    researchObject: {
      reason: lowConfidence || "没有在摘要、研究设计或样本说明中定位到明确研究对象。",
      next: "从样本说明、研究对象段或摘要中补充；找不到可标记为需补证据。",
    },
    researchRegion: {
      reason: lowConfidence || "没有找到明确地名、样本区域或研究区范围。",
      next: "到摘要、数据来源或研究区概况中确认区域；没有明确区域时可以忽略。",
    },
    dataSources: {
      reason: lowConfidence || "没有在数据来源、样本说明或研究方法段中找到可信数据线索。",
      next: "若是纯理论/综述文章，可写“文献资料/理论文献”；实证文章需回到数据来源段核对。",
    },
    researchMethods: {
      reason: lowConfidence || "没有检测到模型、指标体系、回归、问卷、案例或其他方法线索。",
      next: "到方法部分保存原文句；没有明确方法时可写“规范分析/理论分析”等。",
    },
    theoreticalBases: {
      reason: lowConfidence || "没有找到明确理论名称、机制框架或理论依据。",
      next: "到理论机制、文献综述或分析框架部分核对；没有理论时可标记需补证据。",
    },
    coreVariables: {
      reason: lowConfidence || "没有找到变量、指标体系、模型设定或实证分析线索；理论、综述或政策评论文章可能本来没有核心变量。",
      next: "实证文章请去变量说明或模型设定段补证据；纯理论文章直接点“不适用”。",
    },
    researchHypotheses: {
      reason: lowConfidence || "没有找到 H1/H2、研究假设或清晰理论预期；很多中文论文不写显式假设。",
      next: "有假设就从理论机制段保存原文；没有就标记需补证据或忽略。",
    },
    mainArguments: {
      reason: lowConfidence || "没有定位到作者明确主张，或当前文本只包含背景/引文。",
      next: "优先查看摘要、引言末段和结论开头，保存能代表主张的原文句。",
    },
    secondaryArguments: {
      reason: lowConfidence || "没有找到机制、异质性、分区域、讨论等支撑性观点。",
      next: "到机制分析、讨论或分组结果中摘录；没有就可忽略。",
    },
    mainFindings: {
      reason: lowConfidence || "没有在摘要、结果或结论段中找到可靠发现；系统避免把背景句或乱码当结论。",
      next: "到结果或结论段保存原文发现句，再确认。",
    },
    academicContribution: {
      reason: lowConfidence || "没有找到作者明确说明的贡献或创新。",
      next: "查引言末段、创新点或结论；没有明确贡献时先留空或需补证据。",
    },
    researchGaps: {
      reason: lowConfidence || "没有在文献综述、研究不足或局限性中找到可验证空白。",
      next: "到文献综述和局限性段落摘录原文，再整理成研究空白。",
    },
    futureDirections: {
      reason: lowConfidence || "没有找到未来研究、研究展望或后续方向。",
      next: "查看讨论、局限性和结论末段；没有就可忽略。",
    },
    innovations: {
      reason: lowConfidence || "没有找到明确创新点，系统不应凭题目编造创新。",
      next: "查引言末段、贡献段或结论；确认后再写入。",
    },
    limitations: {
      reason: lowConfidence || "没有找到研究不足、局限性或未来研究提示。",
      next: "查讨论和结论末段；没有就可忽略。",
    },
    quotableStatements: {
      reason: lowConfidence || "没有保存可直接引用的原文句；可引用语句必须来自原文。",
      next: "去阅读页选中原文句保存为摘录，再回到这里确认。",
    },
    relevanceToUser: {
      reason: lowConfidence || "系统不知道你的具体研究主题，无法可靠判断相关性。",
      next: "先填写/设定你的研究主题，再重新生成建议；也可手动写相关性说明。",
    },
  };
  return guides[fieldKey] || {
    reason: lowConfidence || `没有找到足够支撑“${label}”的原文证据。`,
    next: "先去阅读页保存原文摘录，或补充摘要后重新生成建议。",
  };
}

function isOptionalKeyInfoField(fieldKey: string) {
  return ["researchRegion", "dataSources", "theoreticalBases", "coreVariables", "researchHypotheses", "secondaryArguments", "academicContribution", "researchGaps", "futureDirections", "innovations", "limitations"].includes(fieldKey);
}

function shouldSkipMissingKeyInfoField(fieldKey: string, paper: Paper, source?: KeyInfoSource) {
  if (shouldAutoMarkNotApplicable(fieldKey, paper)) return true;
  if (!isOptionalKeyInfoField(fieldKey)) return false;
  if (source && typeof source.confidence === "number" && source.confidence >= 0.58 && cleanDisplayValue(source.sourceText)) return false;
  return true;
}

function notApplicableText(fieldKey: string, label: string) {
  const map: Record<string, string> = {
    dataSources: "本文不是实证研究、没有样本/数据库/访谈来源时，可以保持为空；系统不会编造数据来源。",
    theoreticalBases: "本文没有明确理论名称或分析框架时，可以保持为空；系统不会把普通机制描述强行包装成理论。",
    coreVariables: "本文没有明确变量设定时，可以保持为空；这一项不会进入变量网络和文献矩阵。",
    researchHypotheses: "本文没有显式 H1/H2 或理论预期时，可以保持为空；系统不会强行生成假设。",
    secondaryArguments: "本文没有明确机制、异质性或分论点时，可以保持为空；主观点仍可进入证据链。",
    academicContribution: "本文没有作者自述的学术贡献时，可以保持为空；不要把背景句或方法介绍写成贡献。",
    researchGaps: "单篇文献未必会清楚暴露研究空白；没有稳定证据时先留空，后续由多篇文献比较生成更可靠。",
    futureDirections: "本文没有未来研究展望时，可以保持为空；后续可由多篇文献比较后再生成。",
    innovations: "本文没有明确创新点时，可以保持为空；创新需要作者表述或充分证据支持。",
    limitations: "本文没有局限性表述时，可以保持为空；不要把我们的推测写成作者局限。",
    researchRegion: "本文不是区域研究或没有明确样本区域时，可以保持为空。",
  };
  return map[fieldKey] ?? `本文没有明确“${label}”时，可以保持为空；`;
}

function shouldAutoMarkNotApplicable(fieldKey: string, paper: Paper) {
  if (fieldKey !== "coreVariables") return false;
  if (cleanDisplayValue(paper.coreVariables)) return false;
  return isLikelyNonVariablePaper(paper);
}

function isLikelyNonVariablePaper(paper: Paper) {
  const text = [
    paper.title,
    paper.abstract,
    paper.keywords,
    paper.researchMethod,
    paper.theoreticalBases,
    paper.mainArguments,
    paper.mainFindings,
  ]
    .map((item) => cleanDisplayValue(item))
    .join(" ");
  if (!text) return false;
  const nonVariableSignals = /理论|机制|综述|文献研究|文献综述|政策评论|规范分析|案例分析|路径研究|对策|启示|思考|述评|conceptual|theoretical|review|policy|case study/i.test(text);
  const variableSignals = /变量|指标体系|模型设定|回归|实证|计量|DID|PSM|DEA|SEM|IV|RDD|面板|样本|问卷|调查数据|variable|indicator|regression|empirical|model specification/i.test(text);
  return nonVariableSignals && !variableSignals;
}

const emptyMetadataDraft: MetadataDraft = {
  title: "",
  authors: "",
  journal: "",
  year: "",
  abstract: "",
  doi: "",
  keywords: "",
};

function paperToMetadataDraft(paper: Paper): MetadataDraft {
  return {
    title: cleanDisplayValue(paper.title),
    authors: (paper.authorNames ?? []).join("; "),
    journal: cleanDisplayValue(paper.journal),
    year: paper.year ? String(paper.year) : "",
    abstract: cleanDisplayValue(paper.abstract),
    doi: cleanDisplayValue(paper.doi),
    keywords: cleanDisplayValue(paper.keywords),
  };
}

function checkMetadataDraft(draft: MetadataDraft): CheckMessage[] {
  const messages: CheckMessage[] = [];
  const title = draft.title.trim();
  if (!title) messages.push({ field: "题名", message: "还没有确认题名，文献库和引用会不可靠。", tone: "red" });
  else if (isLikelyBadMetadataTitleForUi(title)) messages.push({ field: "题名", message: "题名看起来像正文句子、机构名或占位文件名，请采用建议或回到 PDF 首页核对。", tone: "red" });
  else messages.push({ field: "题名", message: "已填写。", tone: "green" });

  if (!draft.authors.trim()) messages.push({ field: "作者", message: "作者缺失，引用格式和证据链来源会不完整。", tone: "amber" });
  else messages.push({ field: "作者", message: "已填写。", tone: "green" });

  if (!draft.journal.trim()) messages.push({ field: "期刊", message: "期刊待补充。若 PDF 首页没有识别到，可先手动填写。", tone: "amber" });
  else messages.push({ field: "期刊", message: "已填写。", tone: "green" });

  if (!draft.year.trim()) messages.push({ field: "年份", message: "年份待补充，会影响排序和引用格式。", tone: "amber" });
  else if (!/^\d{4}$/.test(draft.year.trim())) messages.push({ field: "年份", message: "年份建议填写 4 位数字。", tone: "amber" });
  else messages.push({ field: "年份", message: "已填写。", tone: "green" });

  if (!draft.abstract.trim()) messages.push({ field: "摘要", message: "摘要缺失时，AI 总结、矩阵和知识网络会更容易失真。", tone: "amber" });
  else messages.push({ field: "摘要", message: "已填写。", tone: "green" });

  return messages;
}

function isLikelyBadMetadataTitleForUi(title: string) {
  const value = title.trim();
  const compact = value.replace(/\s+/g, "");
  if (!compact) return true;
  if (/^(待识别文献|未命名文献|unknown|untitled|document|paper|sr\s*proof\s*read|proof\s*read)/i.test(value)) return true;
  if (/摘要|关键词|参考文献|作者简介|基金项目|通讯作者|DOI|CNKI|中国知网|Public Disclosure Authorized|all rights reserved/i.test(value)) return true;
  if (/大学|学院|研究院|实验室|中心|University|College|Institute|Department/i.test(value) && value.length < 80) return true;
  if (value.length > 96 && /(本文|本研究|研究表明|结果表明|指出|认为|提出|构建|包括|发现|当前|随着|This paper|We examine|Results show)/i.test(value)) return true;
  if (value.length > 135 && /[，。；;,.]/.test(value)) return true;
  const digits = compact.match(/\d/g)?.length ?? 0;
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  return digits / Math.max(compact.length, 1) > 0.42 && letters < 18;
}

function trustedKeyInfoValue(field: (typeof keyInfoFields)[number][0], value?: string | number | null) {
  const text = cleanDisplayValue(value);
  if (!text) return "";
  if (looksLikeBrokenKeyInfoValue(field, text)) return "";
  return text;
}

function looksLikeBrokenKeyInfoValue(field: (typeof keyInfoFields)[number][0], value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return true;
  if (isLikelyBadMetadataTitleForUi(text) && ["researchTopic", "researchObject", "researchRegion"].includes(field)) return true;
  if (/\(cid:\d+\)|�|锟|閿|鐎|闂|濞|绗|中图分类号|文献标识码|作者简介|基金项目/.test(text)) return true;
  if (looksLikeAcknowledgementOrCitationKeyInfo(text)) return true;
  if (looksLikeFieldSpecificBadKeyInfo(field, text)) return true;
  if (field === "secondaryArguments" && /The mechanism test|green total factor produc\s*tivity|green total factor productivity/i.test(text) && /[A-Za-z]/.test(text)) return true;
  if (looksLikeWeakInterpretiveKeyInfo(field, text)) return true;
  if (/(?:^|[，,。；;])\s*[一二三四五六七八九十]\s*[、.)）]/.test(text)) return true;
  if (/[一二三四五六七八九十]\s*[、.)）][^。；;]{0,40}[一二三四五六七八九十]\s*[、.)）]/.test(text)) return true;
  if (text.length > 180 && /[”"]比例由|达到预期效果|第\s*\d+\s*页/.test(text)) return true;
  if (/农技推[”"]?比例由|比例由\s*\d{4}[^。]{0,80}广服务|达到其应有效果|主要内容涉及人口耕/.test(text)) return true;
  if (/改革[^。]{0,20}有利于乡镇行政管理[^。]{0,60}导致乡镇农技推/.test(text)) return true;
  if (field === "secondaryArguments" && text.length > 260 && /国务院|三权|农业科技见|允许基层|乡镇收入|人事单位从事/.test(text)) return true;

  if (field === "researchHypotheses") return !/(研究假设|假设\s*\d*|H\d|hypothes)/i.test(text);
  if (field === "theoreticalBases") return !/(理论|机制|框架|视角|theory|mechanism|framework|model)/i.test(text);
  if (field === "coreVariables") return !/(变量|指标|因素|要素|解释变量|被解释变量|中介|调节|variable|indicator|factor)/i.test(text);
  if (field === "academicContribution" || field === "innovations") return !hasExplicitInnovationForUi(text);
  if (field === "futureDirections") return !/(未来|后续|进一步|继续|建议|应该|方向|future|further|next|should)/i.test(text);
  if (field === "limitations") return !hasExplicitLimitationForUi(text);
  return false;
}

function looksLikeWeakInterpretiveKeyInfo(field: (typeof keyInfoFields)[number][0], value: string) {
  if (!["researchHypotheses", "academicContribution", "researchGaps", "futureDirections", "innovations", "limitations"].includes(field)) return false;
  const text = value.replace(
    /^(本文的可靠结论可(?:先)?概括为|作者的核心观点可(?:先)?概括为|可作为次要观点或机制线索的是|可记录的研究假设或理论预期是|可能的学术贡献是|可记录的研究空白是|后续可发展方向是|可能的创新点是|需要复核的局限性是|与用户研究主题的关系是)[:：]?\s*/i,
    "",
  ).trim();
  if (!text) return true;
  if (looksLikeFieldSpecificBadKeyInfo(field, text)) return true;
  if (/^(感谢|致谢|鸣谢|作者简介|基金项目|参考文献|References|Acknowledg(e)?ments?\b)/i.test(text)) return true;
  if (/问卷设计|数据收集|补充调查|调查实施|作者贡献|通讯作者|文责作者|项目来源|科学院大学|研究所/.test(text)) return true;
  if (/^[（(]?\d{4}[）)]?[,，、;；)]/.test(text)) return true;
  if (/^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}/.test(text)) return true;
  if (looksLikeInlineCitationNoiseForUi(text)) return true;
  const citationCount = (text.match(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g) || []).length;
  if (citationCount >= 2 && text.length < 260) return true;
  if ((field === "academicContribution" || field === "innovations") && !hasExplicitInnovationForUi(value) && !hasExplicitInnovationForUi(text)) return true;
  if (field === "limitations" && !hasExplicitLimitationForUi(value) && !hasExplicitLimitationForUi(text)) return true;
  if (field === "researchGaps" && !/(研究空白|研究不足|不足|缺乏|缺少|尚未|未能|有待|较少|gap|underexplored|lack|limitation|shortage)/i.test(text)) return true;
  if (field === "futureDirections" && !/(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next)/i.test(text)) return true;
  return false;
}

function looksLikeAcknowledgementOrCitationKeyInfo(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (/^(致谢|感谢|鸣谢|Acknowledg(e)?ments?\b)/i.test(text)) return true;
  if (/^(Part|Section)\s+\d+\s+(describes|presents|introduces|reports|is\b)/i.test(text)) return true;
  if (/^Literature gaps\b|Thus far,\s+the research findings have concentrated/i.test(text)) return true;
  if (/感谢[^。！？]{0,160}(问卷|访谈|数据|收集|帮助|贡献)/.test(text)) return true;
  if (/^(的|与|和|及|、|”|")/.test(text)) return true;
  if (/^[（(]?\d{4}[）)]?[,，、;；)]/.test(text)) return true;
  if (/^[),，。；;、]\s*/.test(text)) return true;
  if (/^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}[）)]?[,，、;；)]/.test(text)) return true;
  if (/《[^》]{4,}》[^。]{0,40}(中国农村经济|农业经济|管理世界|经济研究|第\s*\d+\s*期)/.test(text)) return true;
  if (looksLikeInlineCitationNoiseForUi(text)) return true;
  const citationCount = (text.match(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g) || []).length;
  if (citationCount >= 2 && text.length < 260) return true;
  return /大量研究表明|研究还明显不足|研究还很少/.test(text) && /^[^。！？]{0,30}\d{4}/.test(text);
}

function looksLikeFieldSpecificBadKeyInfo(field: (typeof keyInfoFields)[number][0], value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return true;
  if ((field === "innovations" || field === "academicContribution") && /(感谢|致谢|鸣谢).{0,180}(问卷|访谈|数据|收集|帮助|贡献|协助)/.test(text)) return true;
  if ((field === "innovations" || field === "academicContribution") && /问卷设计|数据收集|补充调查|调查实施|作者贡献|CCAP|气候变化调查/.test(text)) return true;
  if ((field === "innovations" || field === "academicContribution") && looksLikePolicyHistoryInsteadOfContributionForUi(text)) return true;
  if ((field === "innovations" || field === "academicContribution") && looksLikeIncompleteContributionLeadForUi(text)) return true;
  if ((field === "innovations" || field === "academicContribution") && looksLikeContextlessContributionSnippetForUi(text)) return true;
  if ((field === "innovations" || field === "academicContribution") && looksLikeResearchGapInsteadOfContributionForUi(text)) return true;
  if ((field === "innovations" || field === "academicContribution") && looksLikeBrokenContributionSnippetForUi(text)) return true;
  if (field === "limitations" && looksLikeNonLimitationForLimitationFieldForUi(text)) return true;
  if (field === "limitations" && looksLikeLiteratureReviewGapNotOwnLimitationForUi(text)) return true;
  if (field === "limitations" && looksLikeGapOrFutureInsteadOfLimitationForUi(text)) return true;
  return false;
}

function looksLikeLiteratureReviewGapNotOwnLimitationForUi(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (!/(研究不足|研究还|研究仍|缺乏|较少|尚未|学术界|已有研究|相关研究|文献|国内外研究|大量研究|little is known|few studies|lack of research)/i.test(text)) return false;
  if (/(本文|本研究|本篇|本论文|作者|样本|数据|方法|模型|变量|调查|实验|未来研究|后续研究|进一步研究).{0,40}(不足|局限|限制|未能|未纳入|有待|future|limitation)/i.test(text)) return false;
  return /(已有研究|相关研究|学术界|文献|国内外研究|大量研究|前人研究|现有研究|previous studies|literature)/i.test(text);
}

function looksLikeGapOrFutureInsteadOfLimitationForUi(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (!/(有待进一步|仍有待|需要进一步|未来研究|后续研究|进一步研究|进一步深化|进一步厘清|进一步检验|further research|future research)/i.test(text)) return false;
  if (/(本文|本研究|本篇|本论文|作者|样本|数据|方法|模型|变量|测度|识别|调查|实验).{0,60}(不足|局限|限制|未能|未纳入|有待|未来研究|后续研究|进一步研究|future|limitation)/i.test(text)) return false;
  return true;
}

function looksLikeInlineCitationNoiseForUi(text: string) {
  if (/^(Part|Section)\s+\d+\s+(describes|presents|introduces|reports|is\b)|^Literature gaps\b|Thus far,\s+the research findings have concentrated/i.test(text)) return true;
  if (/(Kahneman|Cardenas|BF\s+NESE|Ban,\s*假设|根\s*\d{4}|根\d{4})/i.test(text)) return true;
  if (/[A-Z][A-Za-z-]+,\s*(假设|研究|认为|指出|发现)/.test(text)) return true;
  if (/[；;]\s*[A-Z]{2,}\s+[A-Z]{2,}/.test(text)) return true;
  if (/\d{4}[)）]?[;；]\s*[A-Z]/.test(text)) return true;
  if (/[“”"]种风险|(?:黄球|白球|抽球|农民选择|元\s*\/\s*\d+\s*元)/.test(text)) return true;
  return false;
}

function hasExplicitInnovationForUi(value: string) {
  if (looksLikeAcknowledgementOrCitationKeyInfo(value)) return false;
  if (/感谢|致谢|鸣谢|问卷设计|数据收集|补充调查|调查实施|作者贡献|CCAP|气候变化调查|协助|帮助|Acknowledg/i.test(value)) return false;
  if (looksLikePolicyHistoryInsteadOfContributionForUi(value)) return false;
  if (looksLikeIncompleteContributionLeadForUi(value)) return false;
  if (looksLikeContextlessContributionSnippetForUi(value)) return false;
  if (looksLikeResearchGapInsteadOfContributionForUi(value)) return false;
  if (looksLikeBrokenContributionSnippetForUi(value)) return false;
  return /(本文(的)?(创新|贡献)|本研究(的)?(创新|贡献)|边际贡献|主要贡献|创新点|首次(提出|构建|识别|检验|使用|引入)?|弥补.{0,24}(空白|不足)|拓展.{0,24}(理论|文献|研究|框架|方法)|新视角|新框架|新方法|novelty|contribution of this paper|we contribute|this paper contributes?)/i.test(value);
}

function looksLikePolicyHistoryInsteadOfContributionForUi(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (/^\s*[-–—]?\s*\d+/.test(text) && /(中共中央|国务院|中央|文件|通知|意见|规划|阶段|首次在中央层面|政策|一号文件)/.test(text)) return true;
  if (/(中共中央|国务院|中央|文件|通知|意见|规划|一号文件|政策演化|深化阶段).{0,120}(首次|提出|明确|要求|部署)/.test(text) && !/(本文|本研究|该文|文章|作者|边际贡献|学术贡献|研究贡献)/.test(text)) return true;
  return /首次在中央层面明确|党的十八届三中全会至今|中发〔\d{4}〕/.test(text);
}

function looksLikeIncompleteContributionLeadForUi(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  return (
    /^(相较于已有文献,?)?(基于上述分析,?)?(本文的|本文可能的|本文)?(边际贡献|学术贡献|主要贡献|创新点|创新性).{0,14}(主要)?(体现在|如下|包括|有)(以下)?(两|三|几|\d)?(个|点|方面)?[：:。.]?$/.test(text) ||
    /将在(三个|两个|几|以下).{0,12}(方面)?作出边际贡献[。.]?$/.test(text)
  );
}

function looksLikeContextlessContributionSnippetForUi(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (/^(这些|这一|这在|上述|该举措|上述举措|基于以上分析可以发现)/.test(text)) return true;
  const hasChineseContribution = /(创新|贡献|边际|弥补|拓展|补充|新视角|新框架|新方法|首次)/.test(text);
  if (!hasChineseContribution) return false;
  if (/(本文|本研究|本篇|本论文|该文|文章|作者|边际贡献|学术贡献|研究贡献|创新点|首次提出|首次构建|首次检验|首次识别|一是|二是|三是|第一|第二|第三)/.test(text)) return false;
  return !/(contribution|novel|we contribute|this paper contributes)/i.test(text);
}

function looksLikeResearchGapInsteadOfContributionForUi(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  return /^(综上|已有研究|现有研究|相关研究|学界|学术界|国内外研究)/.test(text) && /(不足|局限|有待|缺乏|较少|拓展空间|研究空白)/.test(text);
}

function looksLikeBrokenContributionSnippetForUi(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (/探创新的过程|国内学术界首次\s*$|首次\s*$/.test(text)) return true;
  if (/^本文将力求回答以下问题/.test(text) && text.length > 160) return true;
  return false;
}

function looksLikeNonLimitationForLimitationFieldForUi(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (/(边际贡献|学术贡献|创新点|贡献主要|作出.*贡献)/.test(text)) return true;
  if (/^[①②③④⑤\s]*(为解决内生性问题|本文将首先|本文针对现有文献不足主要回答|本文限制类区县数据|限制类区县数据|限制性数据机房)/.test(text)) return true;
  if (/当然,?本文的分析还存在一定局限性,?有待于进一步完善和拓展[。.]?$/.test(text)) return true;
  if (/^(二是|一是|首先|其次|再次)?(现有研究|已有研究|学界|学术界|相关研究|国内外研究)/.test(text)) return true;
  if (/综上所述,?(学界|已有研究|现有研究|相关研究).{0,120}(存在以下局限|阶段性成果|部分学者)$/.test(text)) return true;
  if (/(现有文献|已有研究|学界|学术界|相关研究|部分学者).{0,80}(不足|局限|有待|缺乏|回答以下|研究虽)/.test(text) && !/(本文|本研究|本篇|本论文).{0,50}(样本|数据|方法|模型|变量|测度|识别|外推|局限|限制|不足)/.test(text)) return true;
  return false;
}

function hasExplicitLimitationForUi(value: string) {
  if (looksLikeAcknowledgementOrCitationKeyInfo(value)) return false;
  if (/^(本文|本研究|文章|该文|this paper|this study|the study)\s*(旨在|聚焦|探讨|分析|采用|构建|梳理|定义|以|uses?|aims?|examines?|analyzes?)/i.test(value)) return false;
  if (looksLikeGapOrFutureInsteadOfLimitationForUi(value)) return false;
  return /(本文.{0,20}(不足|局限|限制|未能|未纳入)|本研究.{0,20}(不足|局限|限制|未能|未纳入)|研究不足|样本不足|数据不足|方法不足|局限性|局限|研究限制|有待进一步|未来研究|后续研究|进一步研究|limitation|future research|further research)/i.test(value);
}

function buildKeyInfoDraft(paper: Paper, pending: PendingKeyInfo | null): Record<string, string> {
  return Object.fromEntries(
    keyInfoFields.map(([field]) => {
      const officialValue = trustedKeyInfoValue(field, readPaperField(paper, field));
      const rawAiValue = trustedKeyInfoValue(field, keyInfoSuggestionValue(pending, field));
      const aiValue = isAdoptableKeyInfoSuggestion(field, rawAiValue, pending?.sources?.[field]) ? rawAiValue : "";
      if (keyInfoSourceRejectsField(pending, field) && !aiValue) return [field, ""];
      if (shouldPreferPendingKeyInfo(field, officialValue, aiValue, pending)) return [field, aiValue];
      return [field, officialValue || aiValue || ""];
    }),
  );
}

function buildKeyInfoFieldStatus(draft: Record<string, string>, pending?: PendingKeyInfo | null, paper?: Paper | null): KeyInfoFieldStatus {
  return Object.fromEntries(
    keyInfoFields.map(([field]) => {
      const rawOfficialValue = paper ? cleanDisplayValue(readPaperField(paper, field)) : "";
      const officialValue = paper ? trustedKeyInfoValue(field, rawOfficialValue) : "";
      const draftValue = cleanDisplayValue(draft[field]);
      const rawAiValue = trustedKeyInfoValue(field, keyInfoSuggestionValue(pending, field));
      const aiValue = isAdoptableKeyInfoSuggestion(field, rawAiValue, pending?.sources?.[field]) ? rawAiValue : "";
      if (keyInfoSourceRejectsField(pending, field) && !aiValue) return [field, paper && shouldAutoMarkNotApplicable(field, paper) ? ("not_applicable" satisfies KeyInfoFieldState) : ("needs_evidence" satisfies KeyInfoFieldState)];
      if (shouldPreferPendingKeyInfo(field, officialValue, aiValue, pending)) return [field, "draft" satisfies KeyInfoFieldState];
      if (rawOfficialValue && !officialValue) return [field, aiValue ? "draft" : ("needs_evidence" satisfies KeyInfoFieldState)];
      if (!draftValue && paper && shouldAutoMarkNotApplicable(field, paper)) return [field, "not_applicable" satisfies KeyInfoFieldState];
      if (!draftValue) return [field, "draft" satisfies KeyInfoFieldState];
      if (officialValue) return [field, "accepted" satisfies KeyInfoFieldState];
      return [field, aiValue ? "draft" : ("edited" satisfies KeyInfoFieldState)];
    }),
  );
}

function keyInfoSourceRejectsField(pending: PendingKeyInfo | null | undefined, field: (typeof keyInfoFields)[number][0]) {
  const source = pending?.sources?.[field];
  if (!source) return false;
  const suggestion = trustedKeyInfoValue(field, source.suggestion);
  const confidence = source.evidenceConfidence ?? source.confidence ?? 0;
  if (suggestion && !isAdoptableKeyInfoSuggestion(field, suggestion, source)) return true;
  return !suggestion && Boolean(source.diagnostic || confidence < 0.46);
}

function shouldPreferPendingKeyInfo(
  field: (typeof keyInfoFields)[number][0],
  officialValue: string,
  aiValue: string,
  pending: PendingKeyInfo | null | undefined,
) {
  if (!aiValue) return false;
  if (!officialValue) return true;
  if (cleanDisplayValue(officialValue) === cleanDisplayValue(aiValue)) return false;

  const source = pending?.sources?.[field];
  if (!isAdoptableKeyInfoSuggestion(field, aiValue, source)) return false;
  const evidenceConfidence = source?.evidenceConfidence ?? source?.confidence ?? 0;
  const suggestionConfidence = source?.suggestionConfidence ?? 0;
  if (evidenceConfidence >= 0.72 || suggestionConfidence >= 0.72) return true;

  if (field === "researchMethods" && /面板数据|panel data/i.test(officialValue) && /风险游戏|问卷|调查|实地|field survey|risk game/i.test(aiValue)) return true;
  if (field === "coreVariables" && aiValue.split(/[；;、,，]/).length > officialValue.split(/[；;、,，]/).length && evidenceConfidence >= 0.58) return true;
  if ((field === "mainFindings" || field === "mainArguments") && /^本文的可靠结论|^作者的核心观点/.test(aiValue) && evidenceConfidence >= 0.58) return true;
  return false;
}

function buildKeyInfoSavePayload(draft: Record<string, string>, statuses: KeyInfoFieldStatus): Record<string, string> {
  return Object.fromEntries(
    keyInfoFields.map(([field]) => {
      const status = statuses[field];
      if (status === "ignored" || status === "needs_evidence" || status === "not_applicable") return [field, ""];
      return [field, cleanDisplayValue(draft[field])];
    }),
  );
}

function checkKeyInfoDraft(draft: Record<string, string>, statuses: KeyInfoFieldStatus = {}): CheckMessage[] {
  const required: Array<[string, string]> = [
    ["researchTopic", "研究主题"],
    ["researchMethods", "研究方法"],
    ["mainArguments", "主要观点"],
    ["mainFindings", "主要结论"],
  ];
  const recommended: Array<[string, string]> = [
    ["theoreticalBases", "理论基础"],
    ["academicContribution", "学术贡献"],
    ["researchGaps", "研究空白"],
    ["futureDirections", "发展方向"],
  ];
  const requiredFields = new Set(required.map(([field]) => field));
  const messages: CheckMessage[] = required.map(([field, label]) => {
    const status = statuses[field];
    if (status === "ignored") return { field: label, message: "已忽略，暂不进入矩阵、知识网络和证据链。", tone: "amber" as const };
    if (status === "needs_evidence") return { field: label, message: "已标记为需补证据，先去阅读页保存原文摘录后再确认。", tone: "amber" as const };
    if (status === "not_applicable") return { field: label, message: "已标记为不适用，不进入矩阵、知识网络和证据链。", tone: "green" as const };
    const value = cleanDisplayValue(draft[field]);
    if (!value) return { field: label, message: "还没有确认，建议先读摘要或结论后补充。", tone: "amber" as const };
    if (/^(未识别|待识别|待确认|待人工确认|需要人工|不确定|暂无|unknown|null|文本质量不足)([:：]|$)/i.test(value)) return { field: label, message: "内容仍像占位提示，建议改成可用于综述的判断句。", tone: "amber" as const };
    const typedField = field as (typeof keyInfoFields)[number][0];
    if (looksLikeBrokenKeyInfoValue(typedField, value)) return { field: label, message: qualityGateMessageForField(typedField), tone: "red" as const };
    return { field: label, message: "已确认。", tone: "green" as const };
  });

  const recommendedMessages: CheckMessage[] = recommended.map(([field, label]) => {
    const status = statuses[field];
    if (status === "ignored") return { field: label, message: "已忽略。不会进入正式矩阵；需要时可稍后补证据。", tone: "amber" as const };
    if (status === "needs_evidence") return { field: label, message: "已标记为需补证据。系统不会硬编；建议从摘要、文献综述、结论或讨论段找原文支撑。", tone: "amber" as const };
    if (status === "not_applicable") return { field: label, message: "已标记为不适用。该项会从本篇正式整理清单中排除。", tone: "green" as const };
    const value = cleanDisplayValue(draft[field]);
    if (!value) return { field: label, message: "暂缺但不阻塞保存。没有足够证据时，保留为空比生成错误判断更可靠。", tone: "amber" as const };
    const typedField = field as (typeof keyInfoFields)[number][0];
    if (looksLikeBrokenKeyInfoValue(typedField, value)) return { field: label, message: qualityGateMessageForField(typedField), tone: "red" as const };
    return { field: label, message: "已确认，可进入综述素材或知识网络。", tone: "green" as const };
  });

  const optionalMessages: CheckMessage[] = [];
  for (const [field, label] of keyInfoFields) {
    if (requiredFields.has(field) || recommended.some(([recommendedField]) => recommendedField === field)) continue;
    const status = statuses[field];
    if (status === "ignored" || status === "needs_evidence" || status === "not_applicable") continue;
    const value = cleanDisplayValue(draft[field]);
    if (!value) continue;
    if (!looksLikeBrokenKeyInfoValue(field, value)) continue;
    optionalMessages.push({ field: label, message: qualityGateMessageForField(field), tone: "red" });
  }

  return [...messages, ...recommendedMessages, ...optionalMessages];
}

function qualityGateMessageForField(field: (typeof keyInfoFields)[number][0]) {
  if (field === "academicContribution" || field === "innovations") return "没有明确创新/贡献线索，或内容像致谢、数据收集、普通背景句，不能保存为创新点。";
  if (field === "limitations") return "没有作者自述局限或研究边界线索，不能把研究空白/一般问题保存为本篇局限。";
  if (field === "researchHypotheses") return "没有显式假设或理论预期，不应强行写成研究假设。";
  if (field === "theoreticalBases") return "没有具体理论、机制或分析框架，不能只保存“理论基础”这类空标签。";
  if (field === "coreVariables") return "没有具体变量、指标或模型设定；理论文章请标记为不适用。";
  return "内容像原文碎片、引文、元数据或低质量文本，请先修改成可读的学术判断。";
}

function keyInfoDraftToPatch(draft: Record<string, string>) {
  return {
    researchTopic: draft.researchTopic,
    researchObject: draft.researchObject,
    researchRegion: draft.researchRegion,
    dataSources: draft.dataSources,
    researchMethod: draft.researchMethods,
    theoreticalBases: draft.theoreticalBases,
    coreVariables: draft.coreVariables,
    researchHypotheses: draft.researchHypotheses,
    mainArguments: draft.mainArguments,
    secondaryArguments: draft.secondaryArguments,
    mainFindings: draft.mainFindings,
    academicContribution: draft.academicContribution,
    researchGaps: draft.researchGaps,
    futureDirections: draft.futureDirections,
    innovations: draft.innovations,
    limitations: draft.limitations,
    quotableStatements: draft.quotableStatements,
    relevanceToUser: draft.relevanceToUser,
  };
}

function keyInfoStatusMeta(status: KeyInfoFieldState): { label: string; tone: "neutral" | "green" | "amber" | "red" | "violet" } {
  const meta: Record<KeyInfoFieldState, { label: string; tone: "neutral" | "green" | "amber" | "red" | "violet" }> = {
    draft: { label: "待判断", tone: "neutral" },
    accepted: { label: "已采用", tone: "green" },
    edited: { label: "已修改", tone: "violet" },
    ignored: { label: "已忽略", tone: "neutral" },
    needs_evidence: { label: "需补证据", tone: "amber" },
    not_applicable: { label: "不适用", tone: "neutral" },
  };
  return meta[status] ?? meta.draft;
}

function parsePendingKeyInfo(paper?: Paper | null): PendingKeyInfo | null {
  const extractions = paper?.keyInfoExtractions ?? [];
  const extraction =
    extractions.find((item) => item.status === "pending" && hasStructuredKeyInfoResult(item.resultJson)) ??
    extractions.find((item) => item.status === "confirmed" && hasStructuredKeyInfoResult(item.resultJson)) ??
    extractions.find((item) => !["superseded", "rejected"].includes(item.status) && hasStructuredKeyInfoResult(item.resultJson));
  if (!extraction?.resultJson) return null;
  try {
    const parsed = JSON.parse(extraction.resultJson) as Record<string, unknown> & {
      sources?: Record<string, KeyInfoSource>;
      sourcePolicy?: string;
    };
    if (!parsed.sources || !parsed.sourcePolicy) return null;
    const keyInfo = Object.fromEntries(
      Object.entries(parsed)
        .filter(([key, value]) => !["sources", "sourcePolicy"].includes(key) && typeof value === "string")
        .map(([key, value]) => [key, value as string]),
    );
    return { extractionId: extraction.id, keyInfo, sources: parsed.sources, sourcePolicy: parsed.sourcePolicy };
  } catch {
    return null;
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

function normalizePendingKeyInfo(extractionId: string, raw: unknown): PendingKeyInfo {
  const parsed = (raw || {}) as Record<string, unknown> & {
    sources?: Record<string, KeyInfoSource>;
    sourcePolicy?: string;
  };
  const keyInfo = Object.fromEntries(
    Object.entries(parsed)
      .filter(([key, value]) => !["sources", "sourcePolicy"].includes(key) && typeof value === "string")
      .map(([key, value]) => [key, value as string]),
  );
  return { extractionId, keyInfo, sources: parsed.sources, sourcePolicy: parsed.sourcePolicy };
}

function confidenceToneClass(confidence?: number, hasSuggestion = false) {
  if (!hasSuggestion) return "bg-[#eef1ed] text-[#667085]";
  if (typeof confidence !== "number") return "bg-[#fff2cc] text-[#92400e]";
  if (confidence >= 0.72) return "bg-[#dff2ed] text-[#0f766e]";
  if (confidence >= 0.52) return "bg-[#fff2cc] text-[#92400e]";
  return "bg-[#fee4e2] text-[#b42318]";
}

function evidenceToneClass(confidence?: number) {
  if (typeof confidence !== "number") return "bg-[#eef1ed] text-[#667085]";
  if (confidence >= 0.72) return "bg-[#dff2ed] text-[#0f766e]";
  if (confidence >= 0.52) return "bg-[#fff2cc] text-[#92400e]";
  return "bg-[#eef1ed] text-[#667085]";
}

function suggestionConfidenceLabel(confidence?: number, hasSuggestion = false) {
  if (!hasSuggestion) return "AI 未给建议";
  if (typeof confidence !== "number") return "AI 建议待核";
  if (confidence >= 0.72) return `AI 建议高 · ${Math.round(confidence * 100)}%`;
  if (confidence >= 0.52) return `AI 建议中 · ${Math.round(confidence * 100)}%`;
  return `AI 建议待核 · ${Math.round(confidence * 100)}%`;
}

function evidenceConfidenceLabel(confidence?: number, sourceText?: string | null) {
  const hasSourceText = Boolean(cleanDisplayValue(sourceText));
  if (typeof confidence !== "number") return hasSourceText ? "原文待核" : "原文未定位";
  if (confidence >= 0.72) return `原文已定位 · ${Math.round(confidence * 100)}%`;
  if (confidence >= 0.52) return `原文需核对 · ${Math.round(confidence * 100)}%`;
  return "原文未稳定定位";
}

function cleanDisplayValue(value?: string | number | null) {
  const text = normalizeReadableSpacing(String(value || ""));
  if (!text) return "";
  if (/^(未识别|待识别|待确认|待人工确认|文本质量不足|无|unknown|null)([:：]|$)/i.test(text)) return "";
  if (/未可靠识别|未在摘要、结果或结论段落中找到明确发现|请人工确认|未稳定识别/i.test(text)) return "";
  return text;
}

function buildChineseAssist(value?: string | null) {
  const text = cleanDisplayValue(value).replace(/^["“”']+|["“”']+$/g, "").trim();
  if (!shouldShowChineseAssist(text)) return "";
  const normalized = text.replace(/\s+/g, " ").trim();
  const lower = normalized.toLowerCase();

  const sentencePatterns: Array<[RegExp, string]> = [
    [/concludes?\s+the\s+paper\s+and\s+outlines?\s+potential\s+directions?\s+for\s+future\s+research/i, "本文在结论部分收束全文，并提出未来研究方向。"],
    [/finally,?\s+section\s+["“]?\s*conclusions?\s*["”]?\s+concludes?\s+the\s+paper\s+and\s+outlines?\s+potential\s+directions?/i, "最后，结论部分总结全文，并提出后续可继续推进的研究方向。"],
    [/section\s+["“]?\s*literature review\s*["”]?\s+surveys?\s+related\s+literature.*gaps?\s+in\s+existing/i, "文献综述部分梳理相关研究，并强调现有研究中的不足或空白。"],
    [/the\s+proposed\s+method\s+reduced\s+position\s+and\s+attitude\s+deviations?\s+to\s+below\s+([0-9.]+)\s*m\s+and\s+([0-9.]+)\s*deg/i, "所提出的方法把位置偏差和姿态偏差分别控制在 $1 米和 $2 度以下。"],
    [/under\s+simultaneous\s+actuator\s+faults?\s+and\s+wind\s+disturbances?/i, "这一结果是在执行器故障和风扰同时存在的情形下得到的。"],
    [/addressing\s+these\s+threats\s+requires\s+a\s+comprehensive\s+control\s+strategy/i, "应对这些威胁需要一套综合控制策略。"],
    [/integrates?\s+fault[-\s]?tolerant\s+mechanisms?\s+with\s+interference\s+mitigation/i, "该策略需要把容错机制与干扰抑制结合起来。"],
    [/these\s+contributions\s+collectively\s+underscore\s+that\s+the\s+integration\s+of\s+disturbance[-\s]?observer[-\s]?based\s+and\s+adaptive\s+methods\s+is\s+broader\s+than\s+previously\s+stated/i, "这些贡献共同表明，扰动观测器方法与自适应方法的整合范围比既有研究表述更广。"],
    [/these\s+contributions\s+collectively\s+underscore\s+that/i, "这些贡献共同说明："],
    [/broader\s+than\s+previously\s+stated/i, "相关方法的适用范围比已有研究表述得更宽。"],
    [/motivate\s+a\s+more\s+unified\s+treatment\s+of\s+fault\s+detection/i, "这推动了对故障检测进行更加统一的处理。"],
  ];

  const matches = sentencePatterns
    .filter(([pattern]) => pattern.test(normalized))
    .map(([pattern, translation]) => {
      const matched = normalized.match(pattern)?.[0] || normalized;
      return matched.replace(pattern, translation);
    })
    .map((item) => polishChineseAssist(item))
    .filter((item) => /[\u4e00-\u9fff]/.test(item));

  if (matches.length) return Array.from(new Set(matches)).slice(0, 2).join(" ");

  const termBased = translateEnglishTerms(normalized);
  if (termBased) return termBased;

  if (lower.includes("future research")) return "这段英文主要是在说明未来研究方向，建议回到结论或讨论部分核对具体可发展的问题。";
  if (lower.includes("literature review")) return "这段英文主要是在说明文献综述部分的作用，重点关注已有研究、研究空白和可延展方向。";
  if (lower.includes("method") || lower.includes("model") || lower.includes("control")) return "这段英文主要是在描述研究方法或模型效果，建议核对其数据、实验条件和评价指标。";
  return "这是一段英文原文线索，建议在阅读页保存原文证据后，用翻译功能核对更精确的中文表述。";
}

function shouldShowChineseAssist(text: string) {
  if (!text) return false;
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  const cjk = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  return letters >= 12 && letters > cjk * 1.5;
}

function translateEnglishTerms(text: string) {
  const glossary: Array<[RegExp, string]> = [
    [/fault[-\s]?tolerant mechanisms?/gi, "容错机制"],
    [/interference mitigation/gi, "干扰抑制"],
    [/disturbance[-\s]?observer[-\s]?based/gi, "基于扰动观测器的"],
    [/adaptive methods?/gi, "自适应方法"],
    [/fault detection/gi, "故障检测"],
    [/actuator faults?/gi, "执行器故障"],
    [/wind disturbances?/gi, "风扰"],
    [/position and attitude deviations?/gi, "位置和姿态偏差"],
    [/counter[-\s]?drone research/gi, "反无人机研究"],
    [/future research/gi, "未来研究"],
    [/literature review/gi, "文献综述"],
    [/proposed method/gi, "所提出的方法"],
    [/control strategy/gi, "控制策略"],
  ];
  let translated = text;
  for (const [pattern, replacement] of glossary) translated = translated.replace(pattern, replacement);
  if (translated === text) return "";
  return `可先理解为：${polishChineseAssist(translated)}`;
}

function polishChineseAssist(text: string) {
  return text
    .replace(/\s+/g, " ")
    .replace(/\s+([，。；：、])/g, "$1")
    .replace(/([，。；：、])\s+/g, "$1")
    .replace(/respectively/gi, "分别")
    .replace(/under simultaneous/gi, "在同时存在")
    .replace(/\band\b/gi, "和")
    .replace(/\bwith\b/gi, "与")
    .replace(/\s+/g, " ")
    .trim();
}

function keyInfoEvidenceCandidate(fieldKey: string, paper: Paper, source?: KeyInfoSource): FieldEvidenceCandidate | null {
  const sourceText = cleanKeyInfoEvidenceForDisplay(fieldKey, source?.sourceText);
  if (sourceText) {
    return {
      label: source?.sourceSection || source?.label || "AI 定位的原文线索",
      text: trimReadableSuggestion(sourceText, 360),
      hrefText: sourceText,
      reason: source?.reason || "系统只把它作为可核对线索，还没有把它转成可直接采用的学术判断。",
    };
  }

  const excerpt = bestExcerptCandidateForField(fieldKey, paper.excerpts ?? []);
  if (excerpt) {
    return {
      label: excerpt.sourceSection || excerpt.writingUse || "已有摘录",
      text: trimReadableSuggestion(excerpt.content, 360),
      hrefText: excerpt.content,
      pageNumber: excerpt.pageNumber,
      reason: "已有摘录中出现了与这个字段相关的原文，可以先回到原文核对语境，再整理成自己的判断。",
    };
  }

  const abstract = cleanDisplayValue(paper.abstract);
  if (abstract && canUseAbstractAsEvidenceHint(fieldKey)) {
    return {
      label: "摘要候选线索",
      text: trimReadableSuggestion(abstract, 360),
      hrefText: abstract,
      reason: "摘要可以帮助定位问题、方法和结论，但不能替代精读原文；请打开阅读页核对具体句子。",
    };
  }

  return null;
}

function bestExcerptCandidateForField(fieldKey: string, excerpts: Excerpt[]) {
  return excerpts
    .map((excerpt) => ({ excerpt, score: scoreExcerptForField(fieldKey, excerpt) }))
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score || new Date(right.excerpt.createdAt).getTime() - new Date(left.excerpt.createdAt).getTime())[0]?.excerpt;
}

function scoreExcerptForField(fieldKey: string, excerpt: Excerpt) {
  const content = cleanKeyInfoEvidenceForDisplay(fieldKey, excerpt.content);
  if (!isUsableCandidateEvidenceText(fieldKey, content)) return 0;
  const context = `${content} ${excerpt.comment || ""} ${excerpt.tagText || ""} ${excerpt.writingUse || ""} ${excerpt.sourceSection || ""}`.toLowerCase();
  let score = excerpt.isKeySentence ? 2 : 1;
  if (excerpt.pageNumber) score += 1;
  if (content.length >= 36 && content.length <= 320) score += 1;
  for (const keyword of fieldEvidenceKeywords(fieldKey)) {
    if (context.includes(keyword.toLowerCase())) score += 2;
  }
  if (/(结果表明|研究发现|结论|贡献|局限|不足|未来|机制|理论|方法|模型|变量|假设|show|find|result|contribution|limitation|method|theory)/i.test(context)) score += 1;
  return score;
}

function fieldEvidenceKeywords(fieldKey: string) {
  const map: Record<string, string[]> = {
    researchTopic: ["研究", "问题", "主题", "目的", "影响", "关系", "investigate", "explore"],
    researchObject: ["样本", "对象", "农户", "农民", "企业", "地区", "participants", "sample"],
    researchRegion: ["地区", "区域", "省", "市", "县", "中国", "region", "province"],
    dataSources: ["数据", "样本", "问卷", "调查", "年鉴", "数据库", "dataset", "survey", "sample"],
    researchMethods: ["方法", "模型", "回归", "DID", "PSM", "DEA", "案例", "model", "method", "regression"],
    theoreticalBases: ["理论", "机制", "框架", "路径", "theory", "mechanism", "framework"],
    coreVariables: ["变量", "指标", "解释变量", "被解释变量", "variable", "indicator"],
    researchHypotheses: ["假设", "预期", "H1", "H2", "hypothesis"],
    mainArguments: ["认为", "指出", "主张", "说明", "表明", "argument", "argue", "suggest"],
    secondaryArguments: ["机制", "异质性", "进一步", "讨论", "条件", "heterogeneity", "mechanism"],
    mainFindings: ["结果", "发现", "结论", "表明", "显著", "result", "finding", "show"],
    academicContribution: ["贡献", "创新", "拓展", "补充", "contribution", "novel"],
    researchGaps: ["不足", "缺乏", "空白", "尚未", "gap", "lack"],
    futureDirections: ["未来", "后续", "进一步", "展望", "future"],
    innovations: ["创新", "贡献", "首次", "拓展", "novel", "contribution"],
    limitations: ["局限", "不足", "限制", "不能", "limitation", "constraint"],
    quotableStatements: ["引用", "指出", "表明", "认为", "quote"],
    relevanceToUser: ["相关", "启示", "借鉴", "reference"],
  };
  return map[fieldKey] ?? [];
}

function canUseAbstractAsEvidenceHint(fieldKey: string) {
  return ["researchTopic", "researchObject", "researchMethods", "mainArguments", "mainFindings", "academicContribution", "researchGaps", "futureDirections", "relevanceToUser"].includes(fieldKey);
}

function isUsableCandidateEvidenceText(fieldKey: string, text: string) {
  if (!text || text.length < 18) return false;
  if (looksLikeBrokenKeyInfoValue(fieldKey as (typeof keyInfoFields)[number][0], text)) return false;
  if (isDetailNoiseLine(text)) return false;
  if (/^\d+(\s+\d+){4,}$/.test(text)) return false;
  if ((text.match(/[0-9]/g)?.length ?? 0) > text.length * 0.35) return false;
  return true;
}

function fieldSuggestion(key: (typeof keyInfoFields)[number][0], paper: Paper, aiValue?: string | null) {
  const aiSuggestion = trustedKeyInfoValue(key, aiValue);
  if (aiSuggestion) return refineKeyInfoSuggestionForDisplay(key, aiSuggestion);

  const abstract = cleanDisplayValue(paper.abstract);
  const title = cleanDisplayValue(paper.title);
  const method = cleanDisplayValue(paper.researchMethod);
  if (key === "coreVariables" && shouldAutoMarkNotApplicable(key, paper)) return "";
  if (key === "dataSources" && /文献|案例|资料|访谈|调查|问卷|统计|年鉴|数据/i.test(`${method} ${abstract}`)) {
    if (/案例/.test(method)) return "案例材料与文献资料（根据研究方法推断，需回到原文确认）。";
    if (/文献/.test(method)) return "文献资料（根据研究方法推断，需回到原文确认）。";
  }
  if (key === "coreVariables" && /农业职业经理人|经营质量/.test(`${title}${abstract}`)) {
    return "农业职业经理人制度；农业经营质量（建议变量，需人工确认）。";
  }
  if (key === "researchHypotheses") return "";
  if (key === "secondaryArguments") return "";
  if (key === "academicContribution") {
    const innovation = trustedKeyInfoValue("innovations", paper.innovations);
    return innovation ? refineKeyInfoSuggestionForDisplay(key, innovation) : "";
  }
  if (key === "researchGaps") {
    const limitationAsGap = trustedKeyInfoValue("researchGaps", paper.limitations);
    return limitationAsGap ? refineKeyInfoSuggestionForDisplay(key, limitationAsGap) : "";
  }
  if (key === "futureDirections") return "";
  if (key === "innovations") return "";
  return "";
}

function refineKeyInfoSuggestionForDisplay(key: string, value: string) {
  const text = cleanEvidenceLikeText(value);
  if (!text) return "";
  if (!looksLikeRawEvidenceSuggestion(text)) return text;

  if (key === "mainFindings" || key === "mainArguments") {
    if (/改革提高了农民接受政府部门农业技术推广服务的比例|提高了农民接受政府部门农业技术推广服务/.test(text)) {
      return "新一轮农业技术推广体系改革提升了农民接受政府部门农技服务的比例，并在缓解农技队伍知识老化、人才断层和年龄结构问题方面产生了一定效果。";
    }
    if (/行政化减弱反而加强|激励机制缺失|人事制度改革未能/.test(text)) {
      return "改革并未削弱农技推广行政化，激励机制缺失和人事制度改革不到位仍限制农技人员专注推广服务。";
    }
  }

  if (key === "secondaryArguments" && /行政化减弱反而加强|激励机制缺失|人事制度改革未能/.test(text)) {
    return "改革效果具有双重性：服务供给有所改善，但行政化增强、激励不足和人事制度改革不充分仍构成重要约束。";
  }

  if (key === "researchGaps") {
    if (/学术界缺乏|2004 年以来|2004年以来/.test(text)) return "已有研究对农技推广体系改革长期效果的持续追踪仍不足，需要补充跨时期经验证据。";
    if (/问题|不足|缺乏|failed|lack/i.test(text)) return trimReadableSuggestion(text, 120);
  }

  if (key === "futureDirections" && /应改革现行的人事制度|稳定.*推广队伍|去行政化|公共服务系统/.test(text)) {
    return "后续研究可围绕农技推广人事制度、去行政化改革和县级公共服务体系重建展开。";
  }

  if (key === "limitations" && /行政化减弱反而加强|激励机制缺失|人事制度改革未能/.test(text)) {
    return "文章提示改革仍存在行政化增强、激励机制缺失和人事制度改革不到位等局限。";
  }

  if (isInterpretiveKeyInfoFieldForUi(key)) return "";
  return trimReadableSuggestion(text, 160);
}

function looksLikeRawEvidenceSuggestion(text: string) {
  if (text.length > 150) return true;
  if (/http:\/\/|www\.|REFORM>|Total No\.|Sop ex|RERB|URGE|gmon|film|het a1/i.test(text)) return true;
  if (/；|;/.test(text) && text.length > 90) return true;
  return false;
}

function isInterpretiveKeyInfoFieldForUi(key: string) {
  return [
    "researchHypotheses",
    "mainArguments",
    "secondaryArguments",
    "mainFindings",
    "academicContribution",
    "researchGaps",
    "futureDirections",
    "innovations",
    "limitations",
    "relevanceToUser",
  ].includes(key);
}

function cleanEvidenceLikeText(value?: string | null) {
  let text = normalizeReadableSpacing(String(value || ""))
    .replace(/(?:https?:\/\/)?(?:www\.)?reform\.net\.cn\s*/gi, "")
    .replace(/\b(?:RERB|RERWD|HERR|URGE|BCR\s+Tos|Sop\s+ex|het\s*a1|pues|gmon|film)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  for (let index = 0; index < 4; index += 1) {
    const previous = text;
    text = text
      .replace(/^(?:改\s*\d+|改革\s*REFORM|REFORM>|EFORM>|Total\s+No\.?\s*\d+|No\.?\s*\d+)[>\s:：|,，.-]*/i, "")
      .replace(/^(?:二全\s*a[、,，]?\s*)?(?:Sop\s+ex)?(?=农业技术推广体系|农民|农业|农村|我国|中国)/i, "")
      .trim();
    if (text === previous) break;
  }
  return text;
}

function cleanKeyInfoEvidenceForDisplay(fieldKey: string, value?: string | null) {
  const text = cleanEvidenceLikeText(value);
  if (!text) return "";
  const field = fieldKey as (typeof keyInfoFields)[number][0];
  if (looksLikeBrokenKeyInfoValue(field, text)) return "";
  return text;
}

function trimReadableSuggestion(value: string, max = 160) {
  const text = cleanEvidenceLikeText(value);
  if (text.length <= max) return text;
  const sentence = text
    .split(/(?<=[。！？!?；;])\s*/)
    .map((item) => item.trim())
    .find((item) => item.length >= 12 && item.length <= max);
  return sentence || `${text.slice(0, max - 1)}…`;
}

function CompactList<T extends { id: string; createdAt: string }>({
  items,
  empty,
  render,
}: {
  items: T[];
  empty: string;
  render: (item: T) => string;
}) {
  if (!items.length) return <div className="border-t border-[#e4e7e2] px-4 py-3 text-sm text-[#667085]">{empty}</div>;
  return (
    <div className="divide-y divide-[#e4e7e2]">
      {items.slice(0, 5).map((item) => (
        <div key={item.id} className="px-4 py-3 text-sm leading-6 text-[#344054]">
          <div className="line-clamp-3">{render(item)}</div>
          <div className="mt-1 text-xs text-[#98a2b3]">{new Date(item.createdAt).toLocaleString()}</div>
        </div>
      ))}
    </div>
  );
}

function readPaperField(paper: Paper, key: (typeof keyInfoFields)[number][0]) {
  if (key === "researchMethods") return paper.researchMethod;
  return paper[key as keyof Paper] as string | null | undefined;
}

function isDetailPageMarker(text: string) {
  return /^第\s*\d+\s*页$/.test(text.trim());
}

function formatPaperDetailTextBlocks(paper?: Paper | null) {
  const pageTexts = (paper?.pageTexts ?? [])
    .filter((page) => page.content?.trim())
    .sort((left, right) => left.pageNumber - right.pageNumber);

  if (pageTexts.length) {
    const blocks: string[] = [];
    let hasReadablePage = false;

    for (const page of pageTexts) {
      const pageBlocks = formatTextBlocks(page.content);
      if (!pageBlocks.length) continue;
      const usefulLength = pageBlocks.reduce((sum, block) => sum + block.length, 0);
      if (hasReadablePage && usefulLength >= 80) blocks.push(`第 ${page.pageNumber} 页`);
      blocks.push(...pageBlocks);
      hasReadablePage = true;
    }

    if (blocks.length) return blocks;
  }

  return formatTextBlocks(paper?.extractedText || paper?.pdfText);
}

function normalizePaperDetailReadableRaw(paper?: Paper | null) {
  const pageTexts = (paper?.pageTexts ?? [])
    .filter((page) => page.content?.trim())
    .sort((left, right) => left.pageNumber - right.pageNumber);

  if (pageTexts.length) {
    return pageTexts
      .map((page) => {
        const content = normalizeReadableRaw(page.content);
        if (!content || content.length < 20) return "";
        return `第 ${page.pageNumber} 页\n${content}`;
      })
      .filter(Boolean)
      .join("\n\n")
      .trim();
  }

  return normalizeReadableRaw(paper?.extractedText || paper?.pdfText);
}

function formatTextBlocks(text?: string | null) {
  if (!text) return [];
  const normalized = text
    .replace(/\r/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[〈<]\s*([一二三四五六七八九十]+)\s*[)）]/g, "\n$1、")
    .replace(/[（(]\s*[—一]\s*[)）]\s*/g, "\n一、")
    .replace(
      /(研究目的与方法|农业职业经理人的定义与职责|提高农业生产效率|优化农产品质量安全|促进产业融合发展|结论与建议|结论)(?=[\u4e00-\u9fff])/g,
      "$1\n",
    )
    .replace(/([。！？；;])\s*(?=(摘要|关键词|关键字|Abstract|Keywords?|Key words?|引言|结论|参考文献|References))/gi, "$1\n")
    .replace(/\s+(?=(摘要|关键词|关键字|Abstract|Keywords?|Key words?)\s*[:：])/gi, "\n");

  const lines = normalized
    .split(/\n+/)
    .map((block) => normalizeReadableSpacing(block))
    .filter((block) => block.length > 12)
    .filter((block) => !isDetailNoiseLine(block));

  return coalesceDetailLines(lines).flatMap((block) => splitReadableTextBlock(block));
}

function splitReadableTextBlock(block: string) {
  if (block.length <= 460) return [block];
  const sentences = (block.match(/[^。！？!?；;]+[。！？!?；;]?/g) || [block])
    .map((item) => item.trim())
    .filter((item) => item.length > 8);
  if (sentences.length <= 1) return hardSplitText(block, 420);

  const output: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    const next = current ? appendReadableSentence(current, sentence) : sentence;
    if (next.length > 520 && current) {
      output.push(current);
      current = sentence;
    } else {
      current = next;
    }
  }
  if (current) output.push(current);
  return output.flatMap((item) => (item.length > 620 ? hardSplitText(item, 420) : [item]));
}

function hardSplitText(text: string, size: number) {
  const blocks: string[] = [];
  for (let index = 0; index < text.length; index += size) blocks.push(text.slice(index, index + size));
  return blocks;
}

function coalesceDetailLines(lines: string[]) {
  const output: string[] = [];
  let current = "";
  const flush = () => {
    if (current.trim()) output.push(current.trim());
    current = "";
  };

  for (const line of lines) {
    if (isDetailBoundaryLine(line)) {
      flush();
      output.push(line);
      continue;
    }
    if (!current) {
      current = line;
      continue;
    }
    const shouldJoin = current.length < 1200 && !isDetailBoundaryLine(line) && shouldJoinDetailLine(current, line);
    if (shouldJoin) current = joinReadableLine(current, line);
    else {
      flush();
      current = line;
    }
  }
  flush();
  return output;
}

function shouldJoinDetailLine(left: string, right: string) {
  if (!left || !right) return false;
  if (isDetailBoundaryLine(left)) return false;
  if (/^(图|表)\s*\d+|^Figure\s+\d+|^Table\s+\d+/i.test(right)) return false;
  if (/^(摘要|Abstract|关键词|关键字|Keywords?|Key words?)\s*[:：]?/i.test(right)) return false;
  if (/^[，,、；;）)\]】]|^[a-z]/.test(right)) return true;
  if (/[。！？!?；;]$/.test(left)) return false;
  if (/[：:]$/.test(left)) return true;
  if (/[，,、]$/.test(left)) return true;
  if (/[-–—]$/.test(left)) return true;
  if (/[A-Za-z]$/.test(left) && /^[a-z]/.test(right)) return true;
  if (/[A-Za-z0-9)\]]$/.test(left) && /^[A-Za-z0-9(\[]/.test(right) && left.length < 420) return true;
  if (/[\u4e00-\u9fff]$/.test(left) && /^[\u4e00-\u9fff]/.test(right)) {
    return left.length < 1200 && !/^(本文|本研究|首先|其次|再次|最后|一方面|另一方面|结果表明|研究发现|综上|结论|总之|需要指出|值得注意)/.test(right);
  }
  return false;
}

function normalizeReadableSpacing(text: string) {
  let value = text
    .replace(/\s+/g, " ")
    .replace(/-\s+(?=[a-z])/gi, "")
    .replace(/([.!?])(?=[A-Z])/g, "$1 ")
    .replace(/([A-Za-z]),(?=[A-Za-z])/g, "$1, ")
    .replace(/([A-Za-z]);(?=[A-Za-z])/g, "$1; ")
    .replace(/([\u4e00-\u9fff])\s+([，。！？；、：])/g, "$1$2")
    .replace(/([，。！？；、：])\s+([\u4e00-\u9fff])/g, "$1$2")
    .replace(/([（(])\s+/g, "$1")
    .replace(/\s+([）)])/g, "$1")
    .trim();
  for (let index = 0; index < 4; index += 1) {
    value = value.replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, "$1$2");
  }
  return repairBrokenEnglishWords(value);
}

function joinReadableLine(left: string, right: string) {
  if (/[A-Za-z0-9)]$/.test(left) && /^[A-Za-z0-9(]/.test(right)) return repairBrokenEnglishWords(`${left} ${right}`);
  return `${left}${right}`;
}

function appendReadableSentence(left: string, right: string) {
  if (/[A-Za-z0-9)\]]$/.test(left) && /^[A-Za-z0-9([]/.test(right)) return repairBrokenEnglishWords(`${left} ${right}`.replace(/\s+/g, " "));
  return `${left}${right}`;
}

function isDetailBoundaryLine(line: string) {
  return (
    /^(摘要|Abstract|关键词|关键字|Keywords?|Key words?)\s*[:：]?/i.test(line) ||
    /^(\d+(?:\.\d+)*|[一二三四五六七八九十]+)[、.．]\s*\S+/.test(line) ||
    /^(研究目的与方法|农业职业经理人的定义与职责|提高农业生产效率|优化农产品质量安全|促进产业融合发展|结论与建议|结论)$/.test(line)
  );
}

function isDetailNoiseLine(line: string) {
  return (
    /^第?\s*\d+\s*页?$/.test(line) ||
    /^\d+(\s+\d+){6,}$/.test(line) ||
    /中国知网|cnki\.net|httpswww\.cnki/i.test(line) ||
    /^©|all rights reserved|^DOI\s*:|Public Disclosure Authorized/i.test(line) ||
    /The World Bank Research Observer,\s*vol\./i.test(line)
  );
}

function normalizeReadableRaw(text?: string | null) {
  if (!text) return "";
  return text
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => normalizeReadableSpacing(line))
    .filter((line) => line && !isDetailNoiseLine(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function repairBrokenEnglishWords(text: string) {
  let value = text;
  const replacements: Array<[RegExp, string]> = [
    [/\bpolicym\s+akers\b/gi, "policymakers"],
    [/\bagricultu\s+ral\b/gi, "agricultural"],
    [/\bin\s+centives\b/gi, "incentives"],
    [/\bdifferen\s+ces\b/gi, "differences"],
    [/\bextens\s+ion\b/gi, "extension"],
    [/\baffectin\s+g\b/gi, "affecting"],
    [/\banalys\s+is\b/gi, "analysis"],
    [/\bmodalit\s+ies\b/gi, "modalities"],
    [/\bm\s+odalities\b/gi, "modalities"],
    [/\bgai\s+ns\b/gi, "gains"],
    [/\bla\s+rgely\b/gi, "largely"],
    [/\bcou\s+ntries\b/gi, "countries"],
    [/\binclud\s+e\b/gi, "include"],
    [/\benabl\s+ing\b/gi, "enabling"],
    [/\bdeve\s+lopment\b/gi, "development"],
    [/\bca\s+pital\b/gi, "capital"],
    [/\bTh\s+at\b/g, "That"],
    [/\bpu\s+blic\b/gi, "public"],
    [/\bapproa\s+ches\b/gi, "approaches"],
    [/\bexte\s+nsion\b/gi, "extension"],
    [/\bincome\s+s\b/gi, "incomes"],
    [/\bde\s+veloping\b/gi, "developing"],
    [/\bextensio\s+n\b/gi, "extension"],
    [/\ban\s+d\b/gi, "and"],
    [/\bagroecologi\s+cal\b/gi, "agroecological"],
    [/\btechnolo\s+gy\b/gi, "technology"],
    [/\bleve\s+l\b/gi, "level"],
    [/\binfo\s+rmation\b/gi, "information"],
    [/\bneces\s+sarily\b/gi, "necessarily"],
    [/\beffi\s+cient\b/gi, "efficient"],
    [/\bprod\s+uctive\b/gi, "productive"],
    [/\bag\s+ricultural\b/gi, "agricultural"],
    [/\bmechanis\s+ms\b/gi, "mechanisms"],
    [/\bclarif\s+y\b/gi, "clarify"],
    [/\bpossibilit\s+ies\b/gi, "possibilities"],
    [/\bdecentraliz\s+ed\b/gi, "decentralized"],
    [/\bpubli\s+cly\b/gi, "publicly"],
    [/\bpr\s+ofessional\b/gi, "professional"],
    [/\bsuperv\s+isors\b/gi, "supervisors"],
    [/\bsuperv\s+ision\b/gi, "supervision"],
    [/\bsuperv\s+isor\b/gi, "supervisor"],
    [/\bservice[-\s]+orient\s+ed\b/gi, "service-oriented"],
    [/\bco\s+operatives\b/gi, "cooperatives"],
    [/\bcooper\s+atives\b/gi, "cooperatives"],
    [/\bdecentral\s+ized\b/gi, "decentralized"],
    [/\bprovi\s+sion\b/gi, "provision"],
    [/\bpublicly\s+fund\s+ed\b/gi, "publicly funded"],
    [/\beducat\s+ing\b/gi, "educating"],
    [/\bextension\s+m\s+odalities\b/gi, "extension modalities"],
    [/\bdigitiza\s*[‐‑‒–—⁃-]\s*tion\b/gi, "digitization"],
    [/\bactual\s+effect\s+iveness\b/gi, "actual effectiveness"],
    [/([A-Za-z])’\s+s\b/g, "$1’s"],
    [/([A-Za-z])'\s+s\b/g, "$1's"],
  ];
  for (const [pattern, replacement] of replacements) value = value.replace(pattern, replacement);
  return value.replace(/\b([A-Za-z]{1,12})\s+([A-Za-z]{1,10})\b/g, (match, left: string, right: string) => {
    const merged = `${left}${right}`;
    return readableEnglishJoinWords.has(merged.toLowerCase()) ? merged : match;
  });
}

const readableEnglishJoinWords = new Set(
  [
    "policymakers",
    "agricultural",
    "incentives",
    "differences",
    "extension",
    "services",
    "affecting",
    "modalities",
    "analysis",
    "gains",
    "largely",
    "countries",
    "include",
    "including",
    "enabling",
    "development",
    "capital",
    "that",
    "public",
    "approaches",
    "income",
    "incomes",
    "developing",
    "and",
    "agroecological",
    "technology",
    "level",
    "information",
    "necessarily",
    "efficient",
    "productive",
    "mechanisms",
    "availability",
    "profitability",
    "circumstances",
    "dissemination",
    "disequilibrium",
    "performance",
    "attributes",
    "organization",
    "organizational",
    "professional",
    "cooperatives",
    "decentralized",
    "provision",
    "education",
    "educating",
    "modalities",
    "effectiveness",
    "possibilities",
    "policymaking",
  ].map((word) => word.toLowerCase()),
);

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    processed: "已解析",
    to_read: "待读",
    reading: "阅读中",
    read: "已读",
    important: "重点阅读",
  };
  return labels[status] || status;
}
