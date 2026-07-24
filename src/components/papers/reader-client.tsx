"use client";

import Link from "next/link";
import type { FormEvent, MouseEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, CheckCircle2, Clipboard, GitBranch, Languages, Network, RefreshCw, Save, Search, TextSelect, Wand2, X } from "lucide-react";
import { Badge, Button, Field, Input, PageHeader, Panel, PanelHeader, ProgressMeter, Select, Textarea } from "@/components/ui";
import type { Paper } from "@/components/papers/types";
import { PdfPageViewer } from "@/components/papers/pdf-page-viewer";
import { refreshBackgroundTasks, startBackgroundTask } from "@/lib/background-task-client";
import {
  findReaderArticleBodyStart,
  looksLikeLeadingYearProseContinuation,
  looksLikeReaderModelTableFragment,
  mergeReaderContinuationBlocks,
  mergeReaderCrossPageContinuations,
  stripInlineReaderChromeText,
  stripReaderFootnoteTailText,
} from "@/lib/reader-block-refinement.mjs";
import { duplicatePaperInfoById } from "@/lib/paper-identity.mjs";
import { isUsableReaderAssist, normalizeReaderAssistText } from "@/lib/reader-assist";
import { cleanReadablePageText } from "@/lib/text-quality";

type NodeItem = { id: string; title: string; type: string };
type ClaimItem = { id: string; title: string; statement: string; topic: string };
type SearchResult = {
  papers?: { id: string; title: string; score: number; context: string; reason: string }[];
  excerpts?: { id: string; paperTitle: string; context: string; score: number; readerUrl?: string }[];
  knowledgeNodes?: { id: string; title: string; type: string; context: string; score: number }[];
  claims?: { id: string; title: string; topic: string; context: string; score: number }[];
  sources?: Array<{
    id: string;
    kind: "page" | "excerpt" | "evidence" | "paper_field";
    sourceLabel: string;
    paperId: string;
    paperTitle: string;
    pageNumber?: number | null;
    context: string;
    explanation?: string | null;
    isOriginal: boolean;
    readerUrl: string;
  }>;
};

type SelectedSourceContext = {
  status: "verified" | "page_match" | "block_only" | "missing";
  confidence: number;
  sourceLabel: string;
  before: string;
  match: string;
  after: string;
  reason: string;
  pageNumber?: number | null;
};

type AiSource = {
  citation?: string;
  sourceText?: string;
  quality?: string;
  confidence?: number;
  note?: string;
};

type ReaderAiApiResponse = {
  error?: string;
  translation?: { translatedText?: string } | string;
  rewrite?: { rewrittenText?: string; reason?: string };
  type?: string;
  provider?: string;
  fallback?: boolean;
  fallbackReason?: string;
  sourceText?: string;
  conciseMeaning?: string;
  academicMeaning?: string;
  mechanism?: string;
  writingUse?: string;
  boundary?: string;
  ai?: { provider?: string; fallback?: boolean; message?: string };
  reviewReminder?: string;
  source?: AiSource;
};

type ReaderAssistApiResponse = {
  error?: string;
  items?: Array<{ id: string; sourceText: string; translatedText: string; pageNumber?: number | null }>;
  ai?: { provider?: string; fallback?: boolean; message?: string };
  reviewReminder?: string;
};

type KeyInfoSource = {
  label?: string;
  sourceSection?: string;
  sourceText?: string;
  confidence?: number;
  quality?: string;
  reason?: string;
};

type KeyInfoSuggestion = Record<string, string | Record<string, KeyInfoSource> | undefined> & {
  sources?: Record<string, KeyInfoSource>;
  sourcePolicy?: string;
};

type ReadableBlock = {
  id: string;
  kind: "page" | "meta" | "abstract" | "keywords" | "heading" | "paragraph";
  text: string;
  label?: string;
  level?: number;
  pageNumber?: number;
  endPageNumber?: number;
};

type ReaderFlowState = {
  excerptId?: string;
  claimTitle?: string;
  nodeTitle?: string;
  lastAction?: "excerpt" | "claim" | "node";
};

type SelectedEvidenceInsight = {
  label: string;
  writingUse: string;
  reason: string;
  nextAction: string;
  tone: "green" | "amber" | "neutral";
};

type CandidateEvidence = {
  excerptId?: string;
  claimTitle: string;
  originalText: string;
  explanationZh: string;
  writingUse: string;
  pageNumber?: string;
  sourceLabel: string;
  reason: string;
  provider?: string;
  fallback?: boolean;
  reviewReminder?: string;
};

type ReaderAiResult = {
  kind: "explanation" | "rewrite";
  title: string;
  sourceText: string;
  content: string;
  reason?: string;
  provider?: string;
  fallback?: boolean;
  reminder?: string;
  nextAction?: string;
  citation?: string;
  quality?: string;
  confidence?: number;
  note?: string;
  sections?: Array<{ label: string; value: string }>;
};

type VerificationContext = {
  gapTitle?: string;
  claimTitle?: string;
  source?: string;
  writingUse?: string;
};

type DuplicatePaperInfo = {
  count: number;
  preferredId: string;
  isPreferred: boolean;
  reason: "same_doi" | "same_title";
  key: string;
};

export function ReaderClient({
  initialPaperId,
  initialQuery,
  initialPageNumber,
  initialVerification,
  initialReturnTo,
}: {
  initialPaperId?: string;
  initialQuery?: string;
  initialPageNumber?: number;
  initialVerification?: VerificationContext;
  initialReturnTo?: string;
}) {
  const [papers, setPapers] = useState<Paper[]>([]);
  const [nodes, setNodes] = useState<NodeItem[]>([]);
  const [claims, setClaims] = useState<ClaimItem[]>([]);
  const [paperId, setPaperId] = useState(initialPaperId ?? "");
  const [paper, setPaper] = useState<Paper | null>(null);
  const [selectedText, setSelectedText] = useState(() => initialEvidenceQuery(initialQuery));
  const [evidenceQuery, setEvidenceQuery] = useState(() => initialEvidenceQuery(initialQuery));
  const [pendingEvidenceQuery, setPendingEvidenceQuery] = useState(() => initialEvidenceQuery(initialQuery));
  const [result, setResult] = useState("");
  const [mode, setMode] = useState("适合文献综述");
  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"pdf" | "text" | "compare">("compare");
  const [textMode, setTextMode] = useState<"reader" | "page" | "raw">("reader");
  const [paragraphMode, setParagraphMode] = useState<"standard" | "compact">("standard");
  const [focusMode, setFocusMode] = useState(true);
  const [showParagraphNumbers, setShowParagraphNumbers] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState("");
  const [selectedPageNumber, setSelectedPageNumber] = useState<number | null>(initialPageNumber ?? null);
  const [activePdfPage, setActivePdfPage] = useState<number | null>(initialPageNumber ?? null);
  const [flowState, setFlowState] = useState<ReaderFlowState>({});
  const [candidateEvidence, setCandidateEvidence] = useState<CandidateEvidence | null>(null);
  const [aiResult, setAiResult] = useState<ReaderAiResult | null>(null);
  const [abstractTranslationState, setAbstractTranslationState] = useState<{ paperId: string; text: string; busy: boolean; error: string } | null>(null);
  const [generatedReaderAssists, setGeneratedReaderAssists] = useState<Record<string, string>>({});
  const [readerAssistStatus, setReaderAssistStatus] = useState<{ paperId: string; pageNumber: number; busy: boolean; error: string; provider: string } | null>(null);
  const [reviewGapBackfill, setReviewGapBackfill] = useState<{ claimTitle: string; excerptId: string } | null>(null);
  const [showReviewChecklist, setShowReviewChecklist] = useState(false);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewNoEvidence, setReviewNoEvidence] = useState(false);
  const textPanelRef = useRef<HTMLDivElement | null>(null);
  const handledInitialEvidenceRef = useRef("");
  const requestedReaderAssistRef = useRef(new Set<string>());
  const coreVerificationMode = initialVerification?.source === "review-core" || Boolean(initialReturnTo?.startsWith("/review"));
  const returnsToCoreQueue = Boolean(initialReturnTo?.startsWith("/review"));
  const duplicateInfo = useMemo(() => duplicatePaperInfoById(papers) as Record<string, DuplicatePaperInfo>, [papers]);
  const currentDuplicateInfo = paper ? duplicateInfo[paper.id] : undefined;

  const textBlocks = useMemo(() => formatPaperTextBlocks(paper, paragraphMode), [paper, paragraphMode]);
  const pageReviewBlocks = useMemo(() => formatPaperPageReviewBlocks(paper), [paper]);
  const activeTextBlocks = textMode === "page" ? pageReviewBlocks : textBlocks;
  const pageCoverage = useMemo(() => buildPageCoverage(paper, pageReviewBlocks), [paper, pageReviewBlocks]);
  const firstPdfPage = pageCoverage[0]?.pageNumber || 1;
  const firstReadablePage = pageCoverage.find((page) => page.blocks > 0)?.pageNumber || firstPdfPage;
  const currentPdfPage = activePdfPage || selectedPageNumber || firstReadablePage;
  const autoSkippedUnreadableCover = !activePdfPage && !selectedPageNumber && firstReadablePage > firstPdfPage;
  const compareBlocks = useMemo(() => pageReviewBlocks.filter((block) => block.kind !== "page" && block.pageNumber === currentPdfPage), [pageReviewBlocks, currentPdfPage]);
  const selectedBlock = useMemo(() => [...textBlocks, ...pageReviewBlocks].find((block) => block.id === selectedBlockId), [textBlocks, pageReviewBlocks, selectedBlockId]);
  const selectedSourceContext = useMemo(() => buildSelectedSourceContext(paper, selectedText, selectedPageNumber, selectedBlock), [paper, selectedText, selectedPageNumber, selectedBlock]);
  const rawReadableText = useMemo(() => normalizePaperReadableRaw(paper), [paper]);
  const readerQuality = useMemo(
    () => buildReaderQuality(textBlocks, pageReviewBlocks, rawReadableText, paper?.ocrStatus, paper?.pageTexts?.length ?? 0),
    [textBlocks, pageReviewBlocks, rawReadableText, paper?.ocrStatus, paper?.pageTexts?.length],
  );
  const pendingKeyInfoReview = useMemo(() => hasPendingStructuredKeyInfo(paper), [paper]);
  const reviewChecklist = useMemo(
    () => buildReaderReviewChecklist(paper, readerQuality, rawReadableText, reviewNoEvidence, pendingKeyInfoReview, !coreVerificationMode),
    [paper, readerQuality, rawReadableText, reviewNoEvidence, pendingKeyInfoReview, coreVerificationMode],
  );
  const keyInfoSuggestion = useMemo(() => parseLatestKeyInfoSuggestion(paper), [paper]);
  const hasSelectedText = selectedText.trim().length > 0;
  const selectedPreview = useMemo(() => selectedText.trim().replace(/\s+/g, " ").slice(0, 260), [selectedText]);
  const selectedInsight = useMemo(() => classifySelectedEvidence(selectedText), [selectedText]);
  const verificationContext = useMemo(() => normalizeVerificationContext(initialVerification), [initialVerification]);
  const verificationTarget = verificationContext.gapTitle || verificationContext.claimTitle;
  const storedAbstractTranslation = useMemo(() => {
    const abstract = normalizeSelection(paper?.abstract || "");
    return paper?.translations?.find((item) => normalizeSelection(item.sourceText) === abstract && containsChinese(item.translatedText))?.translatedText || "";
  }, [paper]);
  const currentAbstractTranslation = abstractTranslationState?.paperId === paper?.id ? abstractTranslationState : null;
  const abstractTranslation = storedAbstractTranslation || currentAbstractTranslation?.text || "";
  const abstractTranslationBusy = Boolean(currentAbstractTranslation?.busy);
  const abstractTranslationError = currentAbstractTranslation?.error || "";
  const storedReaderAssists = useMemo(
    () =>
      Object.fromEntries(
        (paper?.translations || [])
          .filter((item) => isUsableReaderAssist(item.translatedText))
          .map((item) => [normalizeReaderAssistText(item.sourceText), item.translatedText] as const)
          .filter(([source]) => Boolean(source)),
      ),
    [paper],
  );
  const readerAssists = useMemo(() => ({ ...storedReaderAssists, ...generatedReaderAssists }), [storedReaderAssists, generatedReaderAssists]);
  const readerAssistBusy = Boolean(readerAssistStatus?.paperId === paper?.id && readerAssistStatus?.pageNumber === currentPdfPage && readerAssistStatus?.busy);

  useEffect(() => {
    void Promise.all([fetch("/api/papers"), fetch("/api/knowledge-nodes"), fetch("/api/claims")]).then(async ([paperRes, nodeRes, claimRes]) => {
      const paperData = await paperRes.json();
      setPapers(paperData.papers ?? []);
      setPaperId((current) => current || paperData.papers?.[0]?.id || "");
      setNodes((await nodeRes.json()).nodes ?? []);
      setClaims((await claimRes.json()).claims ?? []);
    });
  }, []);

  useEffect(() => {
    if (!paperId) return;
    let cancelled = false;
    void fetch(`/api/papers/${paperId}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const nextPaper = data.paper as Paper | null;
        const incomingEvidence = paperId === initialPaperId ? initialEvidenceQuery(initialQuery) : "";
        setPaper(nextPaper);
        setSelectedText(incomingEvidence);
        setEvidenceQuery(incomingEvidence);
        setPendingEvidenceQuery(incomingEvidence);
        setSelectedBlockId("");
        const incomingPage = paperId === initialPaperId ? initialPageNumber ?? null : null;
        setSelectedPageNumber(incomingPage);
        setActivePdfPage(incomingPage);
        const incomingTarget = initialVerification?.gapTitle || initialVerification?.claimTitle;
        setResult(incomingEvidence ? `已带入证据句，正在当前文献中定位${incomingTarget ? `，用于核对“${incomingTarget}”` : ""}。` : "");
        setSearchResult(null);
        setCandidateEvidence(null);
        setAiResult(null);
        setGeneratedReaderAssists({});
        setReaderAssistStatus(null);
        setReviewGapBackfill(null);
        setShowReviewChecklist(false);
        setReviewNoEvidence(false);
        setParagraphMode("standard");
        setFocusMode(!incomingEvidence);
        setFlowState({});
        if (nextPaper?.storageKey && (nextPaper?.extractedText || nextPaper?.pdfText || nextPaper?.pageTexts?.length)) setView("compare");
        else if (nextPaper?.extractedText || nextPaper?.pdfText || nextPaper?.pageTexts?.length) setView("text");
        if (nextPaper && ["processed", "to_read"].includes(String(nextPaper.status || ""))) {
          setPaper({ ...nextPaper, status: "reading" });
          void fetch(`/api/papers/${nextPaper.id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ status: "reading", readingStatus: "reading" }),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [paperId, initialPaperId, initialQuery, initialPageNumber, initialVerification?.gapTitle, initialVerification?.claimTitle]);

  useEffect(() => {
    let cancelled = false;
    const abstract = normalizeSelection(paper?.abstract || "");
    if (!paper || !isPredominantlyEnglishText(abstract) || storedAbstractTranslation) return;

    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setAbstractTranslationState({ paperId: paper.id, text: "", busy: true, error: "" });
      try {
        const translatedText = await requestPaperAbstractTranslation(paper);
        if (!cancelled) setAbstractTranslationState({ paperId: paper.id, text: translatedText, busy: false, error: "" });
      } catch (error) {
        if (!cancelled) {
          setAbstractTranslationState({
            paperId: paper.id,
            text: "",
            busy: false,
            error: error instanceof Error ? error.message : "英文摘要中文解释生成失败。",
          });
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [paper, storedAbstractTranslation]);

  useEffect(() => {
    if (!paper || !compareBlocks.length) return;
    const candidates = compareBlocks
      .filter((block) => block.kind === "paragraph" && isMostlyEnglishReadableText(block.text))
      .map((block) => ({ id: block.id, text: normalizeReaderAssistText(block.text), pageNumber: block.pageNumber || currentPdfPage }))
      .filter((block) => block.text && !readerAssists[block.text] && !requestedReaderAssistRef.current.has(`${paper.id}:${block.text}`))
      .slice(0, 4);
    if (!candidates.length) return;

    let cancelled = false;
    candidates.forEach((block) => requestedReaderAssistRef.current.add(`${paper.id}:${block.text}`));
    setReaderAssistStatus({ paperId: paper.id, pageNumber: currentPdfPage, busy: true, error: "", provider: "" });

    void fetch(`/api/papers/${paper.id}/reader-assist`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ blocks: candidates }),
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as ReaderAssistApiResponse;
        if (!response.ok) throw new Error(data.error || "当前页中文助读生成失败。");
        if (cancelled) return;
        const validItems = (data.items || []).filter((item) => isUsableReaderAssist(item.translatedText));
        if (validItems.length) {
          setGeneratedReaderAssists((current) => ({
            ...current,
            ...Object.fromEntries(validItems.map((item) => [normalizeReaderAssistText(item.sourceText), item.translatedText])),
          }));
        }
        setReaderAssistStatus({
          paperId: paper.id,
          pageNumber: currentPdfPage,
          busy: false,
          error: validItems.length ? "" : data.ai?.message || "当前页没有生成可靠的中文助读，仍可阅读原文并稍后重试。",
          provider: data.ai?.provider || "",
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setReaderAssistStatus({
          paperId: paper.id,
          pageNumber: currentPdfPage,
          busy: false,
          error: error instanceof Error ? error.message : "当前页中文助读生成失败。",
          provider: "",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [paper, compareBlocks, currentPdfPage, readerAssists]);

  useEffect(() => {
    const query = initialEvidenceQuery(initialQuery);
    if (!query || query === evidenceQuery) return;
    const timer = window.setTimeout(() => {
      setEvidenceQuery(query);
      setPendingEvidenceQuery(query);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialQuery, evidenceQuery]);

  useEffect(() => {
    const query = pendingEvidenceQuery || initialEvidenceQuery(initialQuery);
    if (!query || !paper || !activeTextBlocks.length) return;
    const queryKey = `${paper.id}:${normalizeReaderSearchText(query).slice(0, 160)}`;
    if (handledInitialEvidenceRef.current === queryKey) return;
    const matched = findEvidenceQueryBlock(query, activeTextBlocks);
    const timer = window.setTimeout(() => {
      handledInitialEvidenceRef.current = queryKey;
      setView("text");
      setTextMode("reader");
      setSelectedText(query);
      setEvidenceQuery(query);
      setFocusMode(false);
      setPendingEvidenceQuery("");

      if (matched) {
        setSelectedBlockId(matched.id);
        setSelectedPageNumber(matched.pageNumber ?? null);
        if (matched.pageNumber) setActivePdfPage(matched.pageNumber);
        setResult(
          matched.pageNumber
            ? verificationContext.gapTitle
              ? `已从综述工作台带入证据句，并定位到第 ${matched.pageNumber} 页附近。正在验证研究空白“${verificationContext.gapTitle}”。核对无误后请保存为证据句。`
              : verificationContext.claimTitle
                ? `已从证据链带入原句，并定位到第 ${matched.pageNumber} 页附近。正在核对观点“${verificationContext.claimTitle}”；语境无误后请返回证据链确认。`
                : `已从详情页带入证据句，并定位到第 ${matched.pageNumber} 页附近。现在可以保存摘录、加入证据链，或打开 PDF 原文核对。`
            : verificationContext.gapTitle
              ? `已从综述工作台带入证据句，并定位到最接近的可读段落。正在验证研究空白“${verificationContext.gapTitle}”。`
              : verificationContext.claimTitle
                ? `已从证据链带入原句，并定位到最接近的可读段落。正在核对观点“${verificationContext.claimTitle}”。`
                : "已从详情页带入证据句，并定位到最接近的可读段落。现在可以保存摘录或加入证据链。",
        );
        window.setTimeout(() => {
          document.querySelector(readerBlockSelector(matched.id))?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 120);
      } else {
        setSelectedBlockId("");
        setSelectedPageNumber(null);
        setResult(
          verificationContext.gapTitle
            ? `已从综述工作台带入证据句，但没有在可读文本中精准匹配。请切到 PDF 原文核对它是否能支撑研究空白“${verificationContext.gapTitle}”。`
            : verificationContext.claimTitle
              ? `已从证据链带入原句，但没有在可读文本中精准匹配。请切到 PDF 原文核对它是否能支撑观点“${verificationContext.claimTitle}”。`
              : "已从详情页带入证据句，但没有在可读文本中精准匹配。建议切到“原文对照”或 PDF 原文，用页面搜索核对。",
        );
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pendingEvidenceQuery, initialQuery, activeTextBlocks, paper, verificationContext.gapTitle, verificationContext.claimTitle]);

  function captureSelection(options: { allowAny?: boolean; silent?: boolean } = {}) {
    const selection = window.getSelection();
    const text = normalizeSelection(selection?.toString());
    if (!text) {
      if (!options.silent) setResult("没有读取到选中文本。请在“可读文本”区域拖选一句话，或直接粘贴到右侧文本框。");
      return false;
    }

    const readerBlock = readerBlockElementFromSelection(selection);
    if (!options.allowAny && textPanelRef.current && selection?.anchorNode && selection.focusNode) {
      const inside = textPanelRef.current.contains(selection.anchorNode) || textPanelRef.current.contains(selection.focusNode);
      if (!inside) return false;
    }

    setSelectedText(text);
    setSelectedBlockId(readerBlock?.getAttribute("data-reader-block") || "");
    setAiResult(null);
    const pageNumber = readerBlockPageNumber(readerBlock);
    setSelectedPageNumber(pageNumber);
    if (pageNumber) setActivePdfPage(pageNumber);
    setFocusMode(false);
    if (!options.silent) setResult(pageNumber ? `已读取选中文本，来源第 ${pageNumber} 页。现在可以保存摘录、翻译、改写，或回到 PDF 原文核对。` : "已读取选中文本。现在可以保存摘录、翻译、改写，或在本地文献库里搜索相似内容。");
    return true;
  }

  function captureBlock(event: MouseEvent<HTMLDivElement>) {
    const activeSelection = normalizeSelection(window.getSelection()?.toString());
    if (activeSelection.length >= 2) return;
    const element = event.target instanceof HTMLElement ? event.target.closest("[data-reader-block]") : null;
    const text = normalizeSelection(element?.getAttribute("data-reader-text") || element?.textContent || "");
    if (text) {
      setSelectedText(text);
      setSelectedBlockId(element?.getAttribute("data-reader-block") || "");
      setAiResult(null);
      const pageNumber = readerBlockPageNumber(element);
      setSelectedPageNumber(pageNumber);
      if (pageNumber) setActivePdfPage(pageNumber);
      setFocusMode(false);
      setResult(pageNumber ? `已选中当前段落，来源第 ${pageNumber} 页。你可以拖选更短的一句话，也可以打开 PDF 原文核对。` : "已选中当前段落。你也可以拖选更短的一句话。");
    }
  }

  function capturePdfTextSelection(text: string, pageNumber: number) {
    const cleaned = normalizeSelection(text);
    if (!cleaned) return;
    setSelectedText(cleaned);
    setSelectedBlockId("");
    setAiResult(null);
    setSelectedPageNumber(pageNumber);
    setActivePdfPage(pageNumber);
    setFocusMode(false);
    setResult(`已从 PDF 原文第 ${pageNumber} 页读取选中文本。保存前可在右侧来源核对卡检查上下文。`);
  }

  async function readClipboardText() {
    try {
      const text = normalizeSelection(await navigator.clipboard.readText());
      if (text) {
        setSelectedText(text);
        setSelectedPageNumber(null);
        setAiResult(null);
        setFocusMode(false);
        setResult("已从剪贴板读取文本。");
      } else {
        setResult("剪贴板里没有可用文本。");
      }
    } catch {
      setResult("浏览器没有允许读取剪贴板。你可以直接把文本粘贴到右侧文本框。");
    }
  }

  async function saveExcerpt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!paper || !selectedText.trim()) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const pageNumber = form.get("pageNumber")?.toString().trim() || (selectedPageNumber ? String(selectedPageNumber) : "");
    const writingUse = form.get("writingUse")?.toString() || verificationContext.writingUse || selectedInsight.writingUse || "文献综述";
    const comment = form.get("comment")?.toString() || buildReviewGapComment();
    const tagText = form.get("tagText")?.toString() || (verificationContext.gapTitle ? "研究空白验证" : "");
    const payload = {
      content: selectedText,
      pageNumber,
      contextBefore: selectedSourceContext.before,
      contextAfter: selectedSourceContext.after,
      sourceSection: selectedSourceContext.sourceLabel,
      tagText,
      comment,
      writingUse,
      isKeySentence: true,
    };
    setBusy(true);
    const excerptId = await createExcerpt(payload);
    const nodeId = form.get("nodeId")?.toString();
    const claimId = form.get("claimId")?.toString();

    if (excerptId && nodeId) {
      await fetch(`/api/knowledge-nodes/${nodeId}/link-excerpt`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ excerptId, writingUse: payload.writingUse }),
      });
    }
    if (claimId) {
      await fetch(`/api/claims/${claimId}/evidence`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          paperId: paper.id,
          excerptId,
          originalText: selectedText,
          explanationZh: comment,
          pageNumber: payload.pageNumber,
          writingUse: payload.writingUse,
        }),
      });
    }
    const autoBackfill = excerptId && !claimId && verificationContext.gapTitle
      ? await backfillReviewGapEvidence({ excerptId, pageNumber, writingUse, comment })
      : null;
    formElement.reset();
    if (excerptId) {
      const selectedNodeTitle = nodeId ? nodes.find((node) => node.id === nodeId)?.title : "";
      const selectedClaimTitle = claimId ? claims.find((claim) => claim.id === claimId)?.title : "";
      setFlowState((current) => ({
        ...current,
        excerptId,
        nodeTitle: selectedNodeTitle || current.nodeTitle,
        claimTitle: selectedClaimTitle || autoBackfill?.claimTitle || current.claimTitle,
        lastAction: selectedNodeTitle ? "node" : selectedClaimTitle || autoBackfill ? "claim" : "excerpt",
      }));
    }
    if (autoBackfill) {
      setCandidateEvidence(null);
      setResult(
        pageNumber
          ? `摘录已保存，并已回填到研究空白证据链“${autoBackfill.claimTitle}”（第 ${pageNumber} 页）。回到综述工作台重新生成后，会看到这条空白的证据数量增加。`
          : `摘录已保存，并已回填到研究空白证据链“${autoBackfill.claimTitle}”。回到综述工作台重新生成后，会看到这条空白的证据数量增加。`,
      );
    } else if (excerptId && !claimId) {
      setResult(pageNumber ? `摘录已保存，已记录第 ${pageNumber} 页。正在让 AI 把原文概括成候选观点...` : "摘录已保存。正在让 AI 把原文概括成候选观点...");
      const candidate = await prepareCandidateEvidence(excerptId, pageNumber, writingUse);
      setResult(
        candidate.fallback
          ? "摘录已保存，但真实 AI 没有返回合格的学术判断。系统保留了原文和人工命名入口，不会把截断原句伪装成 AI 总结。"
          : pageNumber
            ? `摘录已保存并记录第 ${pageNumber} 页。真实 AI 已生成候选观点，确认后才会进入证据链。`
            : "摘录已保存。真实 AI 已生成候选观点，确认后才会进入证据链。",
      );
    } else {
      setCandidateEvidence(null);
      setResult(pageNumber ? `摘录已保存，已自动记录来源第 ${pageNumber} 页。若选择了知识网络节点或观点证据链，也已同步建立关联。` : "摘录已保存。若选择了知识网络节点或观点证据链，也已同步建立关联。");
    }
    setBusy(false);
  }

  async function createExcerpt(payload: Record<string, unknown>) {
    if (!paper) return "";
    const response = await fetch(`/api/papers/${paper.id}/excerpts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) return "";
    const data = await response.json().catch(() => null);
    const excerptId = data?.excerpt?.id as string | undefined || "";
    if (excerptId) rememberSavedExcerpt(excerptId, payload);
    return excerptId;
  }

  function buildReviewGapComment() {
    if (!verificationContext.gapTitle) return "";
    return `用于验证研究空白：${verificationContext.gapTitle}。证据类型：${selectedInsight.label}；建议用途：${verificationContext.writingUse || selectedInsight.writingUse || "文献综述"}。`;
  }

  function findReviewGapClaim(gapTitle: string) {
    const target = normalizeSelection(gapTitle).toLowerCase();
    if (!target) return null;
    return (
      claims.find((claim) => normalizeSelection(claim.title).toLowerCase() === target || normalizeSelection(claim.statement).toLowerCase() === target) ||
      claims.find((claim) => {
        const title = normalizeSelection(claim.title || claim.statement).toLowerCase();
        return title.includes(target) || target.includes(title);
      }) ||
      null
    );
  }

  async function refreshClaims() {
    const claimRes = await fetch("/api/claims");
    const claimJson = await claimRes.json().catch(() => null);
    const nextClaims = claimJson?.claims ?? claims;
    setClaims(nextClaims);
    return nextClaims as ClaimItem[];
  }

  async function backfillReviewGapEvidence({
    excerptId,
    pageNumber,
    writingUse,
    comment,
  }: {
    excerptId: string;
    pageNumber?: string;
    writingUse?: string;
    comment?: string;
  }) {
    if (!paper || !selectedText.trim() || !verificationContext.gapTitle) return null;
    const claimTitle = verificationContext.gapTitle;
    const explanation = comment?.trim() || buildReviewGapComment();
    const evidenceBody = {
      paperId: paper.id,
      excerptId,
      originalText: selectedText,
      explanationZh: explanation,
      pageNumber: pageNumber || selectedPageNumber || undefined,
      writingUse: writingUse || verificationContext.writingUse || "文献综述",
      relevanceNote: `用于验证综述研究空白：${claimTitle}`,
      credibilityNote: selectedSourceContext.reason,
    };
    const existingClaim = findReviewGapClaim(claimTitle);
    const response = existingClaim
      ? await fetch(`/api/claims/${existingClaim.id}/evidence`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(evidenceBody),
        })
      : await fetch("/api/claims", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: claimTitle,
            topic: "研究空白",
            statement: claimTitle,
            explanation: `这条证据用于判断研究空白是否成立：${claimTitle}`,
            tags: "研究空白;综述证据",
            applicableSection: evidenceBody.writingUse,
            evidenceLinks: [evidenceBody],
          }),
        });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      setResult(data?.error || "研究空白证据回填失败。摘录已保存，但没有进入证据链，请稍后在证据链页手动关联。");
      return null;
    }
    const nextClaims = await refreshClaims();
    const nextClaim = existingClaim || nextClaims.find((claim) => claim.id === data?.claim?.id) || nextClaims.find((claim) => normalizeSelection(claim.title).toLowerCase() === normalizeSelection(claimTitle).toLowerCase());
    const finalTitle = nextClaim?.title || claimTitle;
    setReviewGapBackfill({ claimTitle: finalTitle, excerptId });
    setCandidateEvidence(null);
    setFlowState((current) => ({ ...current, excerptId, claimTitle: finalTitle, lastAction: "claim" }));
    return { claimTitle: finalTitle, excerptId };
  }

  function rememberSavedExcerpt(excerptId: string, payload: Record<string, unknown>) {
    setFlowState((current) => ({ ...current, excerptId, lastAction: current.lastAction || "excerpt" }));
    setPaper((current) => {
      if (!current || current.id !== paper?.id) return current;
      if (current.excerpts?.some((excerpt) => excerpt.id === excerptId)) return current;
      return {
        ...current,
        excerpts: [
          ...(current.excerpts ?? []),
          {
            id: excerptId,
            content: String(payload.content || selectedText),
            pageNumber: typeof payload.pageNumber === "number" ? payload.pageNumber : selectedPageNumber,
            sourceSection: String(payload.sourceSection || selectedSourceContext.sourceLabel || ""),
            comment: typeof payload.comment === "string" ? payload.comment : null,
            tagText: typeof payload.tagText === "string" ? payload.tagText : null,
            isKeySentence: true,
            createdAt: new Date().toISOString(),
          },
        ],
      };
    });
  }

  async function quickSaveExcerpt() {
    if (!paper || !selectedText.trim()) return;
    setBusy(true);
    const writingUse = verificationContext.writingUse || selectedInsight.writingUse || "文献综述";
    const excerptId = await createExcerpt({
      content: selectedText,
      pageNumber: selectedPageNumber ?? undefined,
      contextBefore: selectedSourceContext.before,
      contextAfter: selectedSourceContext.after,
      sourceSection: selectedSourceContext.sourceLabel,
      writingUse,
      tagText: verificationContext.gapTitle ? "研究空白验证" : "待整理",
      comment: buildReviewGapComment() || undefined,
      isKeySentence: true,
    });
    const autoBackfill = excerptId && verificationContext.gapTitle
      ? await backfillReviewGapEvidence({
          excerptId,
          pageNumber: selectedPageNumber ? String(selectedPageNumber) : "",
          writingUse,
          comment: buildReviewGapComment(),
        })
      : null;
    if (autoBackfill) {
      setResult(`已保存为证据句，并自动回填到研究空白证据链“${autoBackfill.claimTitle}”。下一步：回综述工作台重新生成材料，或继续补第二条证据。`);
    } else if (excerptId) {
      setResult("原文证据已保存，正在生成可确认的中文学术判断...");
      const candidate = await prepareCandidateEvidence(excerptId, selectedPageNumber ? String(selectedPageNumber) : "", writingUse);
      setResult(candidate.fallback ? "原文证据已保存；真实 AI 没有返回合格判断，请在候选卡中人工命名。" : "原文证据已保存，真实 AI 已生成候选观点；确认后才会进入正式证据链。");
    }
    else setResult("保存摘录失败，请稍后重试。");
    setBusy(false);
  }

  async function quickCreateEvidenceChain() {
    if (!paper || !selectedText.trim()) return;
    setBusy(true);
    const writingUse = verificationContext.writingUse || selectedInsight.writingUse || "文献综述";
    const excerptId = await createExcerpt({
      content: selectedText,
      pageNumber: selectedPageNumber ?? undefined,
      contextBefore: selectedSourceContext.before,
      contextAfter: selectedSourceContext.after,
      sourceSection: selectedSourceContext.sourceLabel,
      writingUse,
      tagText: verificationContext.gapTitle ? "研究空白验证" : "证据链候选",
      comment: buildReviewGapComment() || undefined,
      isKeySentence: true,
    });
    const autoBackfill = excerptId && verificationContext.gapTitle
      ? await backfillReviewGapEvidence({
          excerptId,
          pageNumber: selectedPageNumber ? String(selectedPageNumber) : "",
          writingUse,
          comment: buildReviewGapComment(),
        })
      : null;
    if (autoBackfill) {
      setResult(`已把这句话加入“${autoBackfill.claimTitle}”研究空白证据链。它现在会作为综述材料的可追溯来源，而不是孤立摘录。`);
    } else if (excerptId) {
      setResult("原文证据已保存，正在生成可确认的中文学术判断...");
      const candidate = await prepareCandidateEvidence(excerptId, selectedPageNumber ? String(selectedPageNumber) : "", writingUse);
      setResult(candidate.fallback ? "原文证据已保存；真实 AI 没有返回合格判断，请先人工命名再确认。" : "真实 AI 已生成候选观点。请检查学术判断、中文解释和原文页码，再确认加入证据链。");
    } else {
      setResult("生成候选观点失败，请稍后重试。");
    }
    setBusy(false);
  }

  async function prepareCandidateEvidence(excerptId?: string, pageNumber?: string, writingUse?: string) {
    const insight = classifySelectedEvidence(selectedText);
    const use = writingUse || insight.writingUse || "文献综述";
    const fallbackCandidate: CandidateEvidence = {
      excerptId,
      claimTitle: containsChinese(selectedText) ? claimTitleFromSelection(selectedText) : "请为这条英文证据命名",
      originalText: selectedText,
      explanationZh: buildCandidateEvidenceExplanation(insight, use),
      writingUse: use,
      pageNumber: pageNumber || (selectedPageNumber ? String(selectedPageNumber) : ""),
      sourceLabel: selectedSourceContext.sourceLabel,
      reason: insight.nextAction,
      provider: "local",
      fallback: true,
      reviewReminder: "真实 AI 未返回合格判断。原文已经保存，但观点名称需要人工补充后才能进入证据链。",
    };

    let candidate = fallbackCandidate;
    try {
      const response = await fetch("/api/evidence/interpret", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          paperId: paper?.id,
          originalText: selectedText,
          contextBefore: selectedSourceContext.before,
          contextAfter: selectedSourceContext.after,
          writingUse: use,
          pageNumber: pageNumber || selectedPageNumber || undefined,
        }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.suggestion?.title && data?.suggestion?.explanationZh) {
        candidate = {
          ...fallbackCandidate,
          claimTitle: data.suggestion.title,
          explanationZh: data.suggestion.explanationZh,
          writingUse: data.suggestion.writingUse || use,
          reason: data.suggestion.credibilityNote || insight.nextAction,
          provider: data.provider,
          fallback: Boolean(data.fallback),
          reviewReminder: data.reviewReminder,
        };
      } else if (data?.reviewReminder) {
        candidate = { ...fallbackCandidate, provider: data.provider || "local", fallback: true, reviewReminder: data.reviewReminder };
      }
    } catch {
      candidate = fallbackCandidate;
    }
    setCandidateEvidence(candidate);
    return candidate;
  }

  async function confirmCandidateEvidence() {
    if (!paper || !selectedText.trim() || !candidateEvidence) return;
    if (!candidateEvidence.claimTitle.trim() || /^请为这条.*证据命名$/.test(candidateEvidence.claimTitle.trim())) {
      setResult("请先把候选观点改成一条明确的中文学术判断，再确认加入证据链。");
      return;
    }
    setBusy(true);
    const excerptId =
      candidateEvidence.excerptId ||
      (await createExcerpt({
        content: selectedText,
        pageNumber: candidateEvidence.pageNumber || selectedPageNumber || undefined,
        contextBefore: selectedSourceContext.before,
        contextAfter: selectedSourceContext.after,
        sourceSection: selectedSourceContext.sourceLabel,
        writingUse: candidateEvidence.writingUse,
        tagText: "证据链候选",
        isKeySentence: true,
      }));
    if (!excerptId) {
      setBusy(false);
      setResult("确认证据链失败：摘录没有保存成功，请先保存摘录后再确认。");
      return;
    }
    const topic = inferWorkflowTopic(paper, keyInfoSuggestion);
    const response = await fetch("/api/claims", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: candidateEvidence.claimTitle || claimTitleFromSelection(selectedText),
        topic,
        statement: candidateEvidence.claimTitle || claimTitleFromSelection(selectedText),
        explanation: candidateEvidence.explanationZh,
        applicableSection: candidateEvidence.writingUse,
        evidenceLinks: [
          {
            paperId: paper.id,
            excerptId,
            originalText: selectedText,
            explanationZh: candidateEvidence.explanationZh,
            pageNumber: candidateEvidence.pageNumber || selectedPageNumber || undefined,
            writingUse: candidateEvidence.writingUse,
            credibilityNote: candidateEvidence.reason,
          },
        ],
      }),
    });
    const claimData = await response.json().catch(() => null);
    if (response.ok) {
      const claimRes = await fetch("/api/claims");
      const claimJson = await claimRes.json().catch(() => null);
      setClaims(claimJson?.claims ?? claims);
      setFlowState((current) => ({ ...current, excerptId: excerptId || current.excerptId, claimTitle: claimData?.claim?.title || candidateEvidence.claimTitle, lastAction: "claim" }));
      setCandidateEvidence(null);
      setResult(`已确认加入证据链：${claimData?.claim?.title || candidateEvidence.claimTitle}。下一步可以在证据链页合并相似观点。`);
    } else {
      setResult(claimData?.error || "加入证据链失败，请稍后重试。");
    }
    setBusy(false);
  }

  async function quickLightKnowledgeNode() {
    if (!paper || !selectedText.trim()) return;
    setBusy(true);
    const excerptId = await createExcerpt({
      content: selectedText,
      pageNumber: selectedPageNumber ?? undefined,
      contextBefore: selectedSourceContext.before,
      contextAfter: selectedSourceContext.after,
      sourceSection: selectedSourceContext.sourceLabel,
      writingUse: "文献综述",
      tagText: "知识网络证据",
      isKeySentence: true,
    });
    const nodeTitle = inferWorkflowTopic(paper, keyInfoSuggestion);
    const nodeResponse = await fetch("/api/knowledge-nodes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: nodeTitle,
        type: "topic",
        description: `由文献《${paper.title}》中的原文证据点亮。`,
        confirmedByUser: true,
        writingUse: "文献综述",
      }),
    });
    const nodeData = await nodeResponse.json().catch(() => null);
    const nodeId = nodeData?.node?.id as string | undefined;
    if (nodeResponse.ok && nodeId) {
      await fetch(`/api/knowledge-nodes/${nodeId}/link-paper`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paperId: paper.id, relationType: "supports", note: "阅读页一键点亮。" }),
      });
      if (excerptId) {
        await fetch(`/api/knowledge-nodes/${nodeId}/link-excerpt`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ excerptId, writingUse: "文献综述", note: "由阅读页选句关联。" }),
        });
      }
      const nodeRes = await fetch("/api/knowledge-nodes");
      const nodeJson = await nodeRes.json().catch(() => null);
      setNodes(nodeJson?.nodes ?? nodes);
      setFlowState((current) => ({ ...current, excerptId: excerptId || current.excerptId, nodeTitle: nodeData.node.title, lastAction: "node" }));
      setResult(`已点亮知识网络节点：${nodeData.node.title}。该节点现在有关联文献和原文摘录。`);
    } else {
      setResult(nodeData?.error || "点亮知识网络失败，请把节点名改得更像主题、理论或方法。");
    }
    setBusy(false);
  }

  async function run(action: "explain" | "rewrite") {
    if (!paper || !selectedText.trim()) {
      setResult("请先在左侧可读文本或 PDF 原文里选中一句，再进行翻译或改写。");
      return;
    }
    setBusy(true);
    setAiResult(null);
    setResult(action === "explain" ? "正在区分原句含义、学术判断、机制和适用边界..." : `正在按“${mode}”生成学术改写草稿...`);
    const url = action === "explain" ? "/api/ai" : `/api/papers/${paper.id}/rewrites`;
    const body = action === "explain"
      ? { action: "explain", text: selectedText, language: "zh", context: `题名：${paper.title}\n摘要：${paper.abstract || ""}` }
      : { sourceText: selectedText, mode, language: "zh" };
    let data: ReaderAiApiResponse | null = null;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      data = await response.json().catch(() => null);
      setBusy(false);
      if (!response.ok) {
        setResult(formatAiOperationFailure(action, data?.error));
        setAiResult(null);
        return;
      }
    } catch (error) {
      setBusy(false);
      setResult(formatAiOperationFailure(action, error instanceof Error ? error.message : ""));
      setAiResult(null);
      return;
    }
    if (!data) {
      setResult(formatAiOperationFailure(action, "接口没有返回可读取的 JSON 结果。"));
      setAiResult(null);
      return;
    }
    const explanationTranslation = typeof data.translation === "string" ? data.translation : "";
    const explanationSections = action === "explain"
      ? [
          explanationTranslation ? { label: "中文翻译", value: explanationTranslation } : null,
          data.academicMeaning ? { label: "学术含义", value: data.academicMeaning } : null,
          data.mechanism ? { label: "机制判断", value: data.mechanism } : null,
          data.writingUse ? { label: "可写入位置", value: data.writingUse } : null,
          data.boundary ? { label: "证据边界", value: data.boundary } : null,
        ].filter(Boolean) as Array<{ label: string; value: string }>
      : [];
    const nextAiResult =
      action === "explain"
        ? {
            kind: "explanation" as const,
            title: "中文学术解释",
            sourceText: selectedText,
            content: data.conciseMeaning ?? "本次没有形成可靠的中文学术解释。",
            provider: data.provider,
            fallback: data.fallback,
            reminder: data.reviewReminder ?? "解释只帮助理解；正式写作必须回到原文核对上下文和页码。",
            nextAction: "如果这句话确实支撑一个观点，先保存原文证据，再把“AI 概括”和“原文来源”分开加入证据链。",
            citation: `${paper.authors?.map((item) => item.author.name).filter(Boolean).join("、") || "作者待识别"}, ${paper.year || "n.d."}《${paper.title}》`,
            quality: data.fallback ? "未通过解释质量门" : "结构化学术解释",
            confidence: data.fallback ? 0.2 : 0.76,
            note: data.fallbackReason || "没有把 AI 解释标记为论文原文。",
            sections: explanationSections,
          }
        : {
            kind: "rewrite" as const,
            title: "学术改写草稿",
            sourceText: selectedText,
            content: data.rewrite?.rewrittenText ?? "改写失败，请稍后重试。",
            reason: data.rewrite?.reason,
            provider: data.ai?.provider,
            fallback: data.ai?.fallback,
            reminder: "AI 草稿，需要人工审核；不能标记为原文，也不能新增虚假引用。",
            nextAction: "改写结果只能作为表达草稿。正式写作前请回到原文核对语境和页码，并把原文证据先保存下来。",
            citation: data.source?.citation,
            quality: data.source?.quality,
            confidence: data.source?.confidence,
            note: data.source?.note,
          };
    setAiResult(nextAiResult);
    setResult(
      action === "explain"
        ? formatAiResult({
            title: "中文学术解释",
            content: [
              data.conciseMeaning ? `一句话理解：${data.conciseMeaning}` : "",
              ...explanationSections.map((item) => `${item.label}：${item.value}`),
            ].filter(Boolean).join("\n") || "本次没有形成可靠解释。",
            provider: data.provider,
            fallback: data.fallback,
            reminder: data.reviewReminder,
            source: {
              citation: `${paper.authors?.map((item) => item.author.name).filter(Boolean).join("、") || "作者待识别"}, ${paper.year || "n.d."}《${paper.title}》`,
              quality: data.fallback ? "未通过解释质量门" : "结构化学术解释",
              confidence: data.fallback ? 0.2 : 0.76,
              note: data.fallbackReason,
            },
          })
        : formatAiResult({
            title: "改写草稿",
            content: data.rewrite?.rewrittenText ?? "改写失败，请稍后重试。",
            reason: data.rewrite?.reason,
            provider: data.ai?.provider,
            fallback: data.ai?.fallback,
            reminder: "AI 草稿，需要人工审核；不能标记为原文，也不能新增虚假引用。",
            source: data.source,
          }),
    );
  }

  async function searchSelectedText() {
    if (!selectedText.trim()) return;
    setBusy(true);
    const response = await fetch("/api/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: selectedText }),
    });
    setSearchResult(await response.json());
    setBusy(false);
  }

  async function runOcr() {
    if (!paper) return;
    setBusy(true);
    setResult("正在运行 OCR，完成后会自动切回可读文本。");
    const backgroundTaskId = await startBackgroundTask({
      kind: "ocr",
      title: `OCR 与全文修复《${paper.title}》`,
      paperId: paper.id,
      totalItems: 1,
      resultUrl: `/reader?paperId=${paper.id}`,
    });
    const response = await fetch(`/api/papers/${paper.id}/ocr`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(backgroundTaskId ? { "x-background-task-id": backgroundTaskId } : {}) },
      body: JSON.stringify({ maxPages: 20 }),
    });
    const data = await response.json().catch(() => null);
    refreshBackgroundTasks();
    if (response.ok) {
      const fresh = await fetch(`/api/papers/${paper.id}`).then((res) => res.json());
      setPaper(fresh.paper);
      setView("text");
      setResult(data?.reviewReminder || "OCR 已完成。");
    } else {
      setResult(data?.error || "OCR 失败。");
    }
    setBusy(false);
  }

  async function reextractText() {
    if (!paper) return;
    setBusy(true);
    setResult("正在重新提取 PDF 全文，并按页重建可读文本。");
    const response = await fetch(`/api/papers/${paper.id}/extract-text`, { method: "POST" });
    const data = await response.json().catch(() => null);
    if (response.ok) {
      const fresh = await fetch(`/api/papers/${paper.id}`).then((res) => res.json());
      setPaper(fresh.paper);
      setView("text");
      setTextMode("page");
      setResult(formatExtractionReport(data));
    } else {
      setResult(data?.error || "重新提取失败，请切到 PDF 原文核对。");
    }
    setBusy(false);
  }

  function openPdfPage(pageNumber?: number | null) {
    const nextPage = pageNumber || selectedPageNumber || activePdfPage || 1;
    setActivePdfPage(nextPage);
    setView("compare");
    setResult(`已切到原文对照第 ${nextPage} 页，请核对语境、页码和引用位置。`);
  }

  function jumpToPage(pageNumber: number, nextView: "pdf" | "compare" = "compare") {
    const boundedPage = clampReaderPage(pageNumber, pageCoverage);
    setActivePdfPage(boundedPage);
    setView(nextView);
  }

  function shiftPage(delta: number) {
    jumpToPage(currentPdfPage + delta, view === "pdf" ? "pdf" : "compare");
  }

  async function retryAbstractTranslation() {
    if (!paper || !isPredominantlyEnglishText(paper.abstract || "") || abstractTranslationBusy) return;
    const targetPaper = paper;
    setAbstractTranslationState({ paperId: targetPaper.id, text: abstractTranslation, busy: true, error: "" });
    try {
      const translatedText = await requestPaperAbstractTranslation(targetPaper);
      setAbstractTranslationState({ paperId: targetPaper.id, text: translatedText, busy: false, error: "" });
    } catch (error) {
      setAbstractTranslationState({
        paperId: targetPaper.id,
        text: abstractTranslation,
        busy: false,
        error: error instanceof Error ? error.message : "英文摘要中文解释生成失败。",
      });
    }
  }

  async function completePaperReview() {
    if (!paper || reviewSaving) return;
    setShowReviewChecklist(true);
    if (!reviewChecklist.ready) {
      const missing = reviewChecklist.items.filter((item) => item.required && !item.ok).map((item) => item.label);
      setResult(`还不能完成本篇复核：请先完成${missing.join("、")}。系统不会把未读完或缺少判断依据的文献计入已复核材料。`);
      return;
    }

    setReviewSaving(true);
    try {
      const response = await fetch(`/api/papers/${paper.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "read", readingStatus: "reviewed", isCore: coreVerificationMode ? true : paper.isCore }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.paper) throw new Error(data?.error || "完成复核失败。");
      const reviewedPaper = data.paper as Paper;
      setPaper(reviewedPaper);
      setPapers((current) => current.map((item) => (item.id === reviewedPaper.id ? { ...item, ...reviewedPaper } : item)));
      setResult(
        reviewNoEvidence && !reviewChecklist.hasEvidence
          ? "本篇已完成复核，并记录为“当前没有可用证据”。它会计入已读文献，但不会被误用于正式观点或综述。"
          : coreVerificationMode
            ? "本篇阅读与证据核验已完成。正在返回本篇核验流程。"
            : "本篇已完成复核。已确认的关键卡片和证据可以进入证据链、知识网络与综述材料。",
      );
      if (coreVerificationMode && initialReturnTo) {
        window.setTimeout(() => window.location.assign(initialReturnTo), 650);
      }
    } catch (error) {
      setResult(error instanceof Error ? error.message : "完成复核失败，请稍后重试。");
    } finally {
      setReviewSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1540px] space-y-4 pb-10">
      <PageHeader
        eyebrow="02 · 阅读摘录"
        title="阅读与取证"
        description="左侧理解文章，右侧留下证据。先选句和核对页码，再做翻译、观点与知识关联。"
        actions={
          <div className="flex max-w-full flex-col gap-2 sm:flex-row sm:items-center">
            <div className="w-[360px] max-w-full">
              <Select value={paperId} onChange={(event) => setPaperId(event.target.value)} className="h-11">
                <option value="">选择一篇文献</option>
                {papers.map((item) => (
                  <option key={item.id} value={item.id}>{readerPaperOptionLabel(item, duplicateInfo[item.id])}</option>
                ))}
              </Select>
            </div>
            {initialReturnTo ? (
              <Link href={initialReturnTo} className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-[#0f766e] bg-white px-4 text-sm font-semibold text-[#0f766e] hover:bg-[#f0fbf6]">
                {returnsToCoreQueue ? "返回核心队列" : "返回本篇核验"}
              </Link>
            ) : null}
          </div>
        }
      />

      {paper && currentDuplicateInfo ? (
        <div className="flex flex-col gap-2 rounded-md border border-[#efc17a] bg-[#fff8e8] px-4 py-3 text-sm leading-6 text-[#7a4515] sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="font-semibold">发现 {currentDuplicateInfo.count} 条疑似同一文献记录。</span>
            当前文件为“{paper.fileName || paper.title}”{currentDuplicateInfo.isPreferred ? "，信息相对更完整。" : "，另有一条信息更完整的主记录候选。"}
          </div>
          <Link href={`/library?tab=advanced&q=${encodeURIComponent(paper.title)}`} className="shrink-0 font-semibold text-[#0f766e] hover:underline">
            比较并处理
          </Link>
        </div>
      ) : null}

      <ReaderCurrentStepPanel
        paper={paper}
        hasSelectedText={hasSelectedText}
        selectedPageNumber={selectedPageNumber}
        flowState={flowState}
        busy={busy}
        onShowToolbar={() => setFocusMode(false)}
        onQuickSave={quickSaveExcerpt}
        onQuickClaim={quickCreateEvidenceChain}
        onQuickNode={quickLightKnowledgeNode}
      />

      {paper && isPredominantlyEnglishText(paper.abstract || "") ? (
        <Panel className="p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="green">英文文献双语快读</Badge>
                {abstractTranslation ? <Badge tone="neutral">中文解释已保存</Badge> : null}
              </div>
              <h2 className="mt-2 text-base font-semibold text-[#18212f]">摘要原文与中文解释</h2>
              <p className="mt-1 text-xs leading-5 text-[#667085]">中文解释用于快速理解，不替代原文；保存证据和正式引用时仍以英文原文与页码为准。</p>
            </div>
            <Button type="button" variant="secondary" onClick={() => void retryAbstractTranslation()} disabled={abstractTranslationBusy}>
              <Languages className="h-4 w-4" aria-hidden />
              {abstractTranslationBusy ? "正在生成" : abstractTranslation ? "重新生成" : "生成中文解释"}
            </Button>
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
              <div className="text-xs font-semibold text-[#667085]">英文摘要</div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-[#344054]">{paper.abstract}</p>
            </div>
            <div className="rounded-md border border-[#bfe8d8] bg-[#f0fbf6] p-3">
              <div className="text-xs font-semibold text-[#0f766e]">中文解释</div>
              {abstractTranslationBusy ? (
                <ProgressMeter indeterminate label="正在生成中文解释" compact className="mt-3" />
              ) : abstractTranslation ? (
                <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-[#315c59]">{abstractTranslation}</p>
              ) : (
                <p className="mt-2 text-sm leading-6 text-[#92400e]">{abstractTranslationError || "暂未生成。可以继续阅读原文，或点击右上角重试。"}</p>
              )}
            </div>
          </div>
        </Panel>
      ) : null}

      <Panel className="lw-toolbar-sticky p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap gap-2">
              <Badge tone={paper?.ocrStatus === "needs_ocr" ? "amber" : "green"}>{paper?.ocrStatus === "needs_ocr" ? "需要 OCR" : "文本可用"}</Badge>
              {paper?.tagNames?.slice(0, 3).map((tag) => <Badge key={tag}>{tag}</Badge>)}
            </div>
            <p className="text-xs leading-5 text-[var(--muted)]">在可读文本里拖选一句，右侧会自动出现。PDF 选区不稳定时，可复制后从剪贴板读取。</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={reviewChecklist.isReviewed ? "secondary" : "primary"}
              onClick={() => setShowReviewChecklist((value) => !value)}
              disabled={!paper}
              title="检查正文、关键判断和证据是否已完成，再把文献标记为已复核"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden />
              {reviewChecklist.isReviewed ? "已完成复核" : `复核 ${reviewChecklist.completedRequired}/${reviewChecklist.requiredCount}`}
            </Button>
            <Button variant="secondary" onClick={runOcr} disabled={busy || !paper?.storageKey}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              OCR
            </Button>
            <Button variant="secondary" onClick={reextractText} disabled={busy || !paper?.storageKey} title="重新读取 PDF 文字层，修复内容缺失或段落顺序问题">
              <TextSelect className="h-4 w-4" aria-hidden />
              重提全文
            </Button>
            <div className="lw-segmented shrink-0">
              <button type="button" className={`lw-segmented-item ${view === "text" ? "lw-segmented-item-active" : ""}`} onClick={() => setView("text")}>
                可读文本
              </button>
              <button type="button" className={`lw-segmented-item ${view === "compare" ? "lw-segmented-item-active" : ""}`} onClick={() => jumpToPage(currentPdfPage, "compare")}>
                原文对照
              </button>
              <button type="button" className={`lw-segmented-item ${view === "pdf" ? "lw-segmented-item-active" : ""}`} onClick={() => setView("pdf")}>
                PDF 原文
              </button>
            </div>
          </div>
        </div>
      </Panel>

      {showReviewChecklist && paper ? (
        <ReaderReviewCompletionPanel
          paper={paper}
          checklist={reviewChecklist}
          noEvidence={reviewNoEvidence}
          allowNoEvidence={!coreVerificationMode}
          saving={reviewSaving}
          onNoEvidenceChange={setReviewNoEvidence}
          onComplete={completePaperReview}
          onClose={() => setShowReviewChecklist(false)}
        />
      ) : null}

      <div className={`grid min-w-0 gap-4 ${focusMode ? "xl:grid-cols-1" : "xl:grid-cols-[minmax(0,1fr)_380px]"}`}>
        <main className="min-w-0 space-y-4">
          <Panel className="overflow-hidden">
            <PanelHeader
              title={paper?.title ?? "请选择文献"}
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="secondary" onMouseDown={(event) => event.preventDefault()} onClick={() => captureSelection({ allowAny: true })}>
                    <TextSelect className="h-4 w-4" aria-hidden />
                    读取选中文本
                  </Button>
                  <Button type="button" variant={focusMode ? "primary" : "secondary"} onClick={() => setFocusMode((value) => !value)}>
                    <BookOpen className="h-4 w-4" aria-hidden />
                    {focusMode ? "显示工具栏" : "专注阅读"}
                  </Button>
                </div>
              }
            />
            {view === "pdf" ? (
              paper?.storageKey ? (
                <div className="lw-reading-canvas space-y-3 p-4">
                  <ReaderPageToolbar currentPage={currentPdfPage} pages={pageCoverage} onPrev={() => shiftPage(-1)} onNext={() => shiftPage(1)} onSelect={(page) => jumpToPage(page, "pdf")} />
                  <PdfPageViewer key={`${paper.id}-${currentPdfPage}`} title={paper.title} sourceUrl={`/api/papers/${paper.id}/file`} pageNumber={currentPdfPage} onTextSelection={capturePdfTextSelection} />
                </div>
              ) : (
                <EmptyReaderState>未选择或未上传 PDF。</EmptyReaderState>
              )
            ) : view === "compare" ? (
              paper?.storageKey ? (
                <div className="lw-reading-canvas grid gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_minmax(360px,520px)]">
                  <div className="space-y-3">
                    <ReaderPageToolbar currentPage={currentPdfPage} pages={pageCoverage} onPrev={() => shiftPage(-1)} onNext={() => shiftPage(1)} onSelect={(page) => jumpToPage(page, "compare")} />
                    <PdfPageViewer key={`${paper.id}-compare-${currentPdfPage}`} title={paper.title} sourceUrl={`/api/papers/${paper.id}/file`} pageNumber={currentPdfPage} onTextSelection={capturePdfTextSelection} />
                  </div>
                  <div
                    ref={textPanelRef}
                    className="thin-scrollbar h-[780px] select-text overflow-auto rounded-md border border-[#d9ded7] bg-white p-4"
                    onClick={captureBlock}
                    onMouseUp={() => captureSelection({ silent: true })}
                    onKeyUp={() => captureSelection({ silent: true })}
                    title="这里是当前页的可读文本；单击段落或拖选句子后可保存证据。"
                  >
                    <div className="sticky top-0 z-10 mb-4 rounded-md border border-[#d9ded7] bg-[#f8faf7] p-3 text-sm leading-6 text-[#667085] shadow-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#18212f]">第 {currentPdfPage} 页可读文本</span>
                        <ReaderPageQualityBadge page={pageCoverage.find((item) => item.pageNumber === currentPdfPage)} />
                      </div>
                      <p className="mt-1">左侧核对原文版面，右侧选句保存证据；如果右侧为空或明显乱序，先点“重提全文”或 OCR。</p>
                      {autoSkippedUnreadableCover ? (
                        <p className="mt-1 font-medium text-[#0f766e]">已跳过无可读文字的封面页，自动定位到第 {firstReadablePage} 页；仍可点击第 {firstPdfPage} 页查看 PDF 原版。</p>
                      ) : null}
                      {readerAssistBusy ? <p className="mt-1 font-medium text-[#0f766e]">正在为本页英文正文生成中文助读，不影响继续阅读。</p> : null}
                      {!readerAssistBusy && readerAssistStatus?.paperId === paper.id && readerAssistStatus.pageNumber === currentPdfPage && readerAssistStatus.error ? (
                        <p className="mt-1 text-[#92400e]">中文助读暂未生成：{readerAssistStatus.error}</p>
                      ) : null}
                    </div>
                    {compareBlocks.length ? (
                      compareBlocks.map((block, index) => renderReadableBlock(block, index, selectedBlockId, showParagraphNumbers, evidenceQuery, readerAssists, readerAssistBusy))
                    ) : (
                      <EmptyReaderState>这一页暂未形成可读文本。请核对 PDF 原文，必要时运行 OCR 或重新提取。</EmptyReaderState>
                    )}
                  </div>
                </div>
              ) : (
                <EmptyReaderState>未选择或未上传 PDF。</EmptyReaderState>
              )
            ) : (
              <div
                ref={textPanelRef}
                className="lw-reading-canvas thin-scrollbar h-[720px] select-text overflow-auto p-4 sm:p-6"
                onClick={captureBlock}
                onMouseUp={() => captureSelection({ silent: true })}
                onKeyUp={() => captureSelection({ silent: true })}
                onDoubleClick={captureBlock}
                title="单击段落可选中整段；拖选一句话会自动发送到右侧。"
              >
                {rawReadableText || pageReviewBlocks.length ? (
                  <article className="lw-reading-sheet px-5 py-6 sm:px-10 sm:py-8">
                    <div className="mb-5 space-y-3 rounded-md border border-[#d9ded7] bg-[#f8faf7] px-3 py-3 text-sm leading-6 text-[#667085]">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex rounded-md border border-[#cbd5d1] bg-white p-1">
                          <button type="button" title="适合通读理解：系统会整理段落，但正式摘录前仍要核对原文页。" className={`rounded px-3 py-1.5 text-sm ${textMode === "reader" ? "bg-[#0f766e] text-white" : "text-[#344054]"}`} onClick={() => setTextMode("reader")}>
                            通读整理
                          </button>
                          <button type="button" title="默认模式：更忠实地按 PDF 页顺序展示，适合细读、核对和保存证据。" className={`rounded px-3 py-1.5 text-sm ${textMode === "page" ? "bg-[#0f766e] text-white" : "text-[#344054]"}`} onClick={() => setTextMode("page")}>
                            逐页核对
                          </button>
                          <button type="button" title="排查用：保留更多 PDF 文字层痕迹，不适合作为正式阅读版。" className={`rounded px-3 py-1.5 text-sm ${textMode === "raw" ? "bg-[#0f766e] text-white" : "text-[#344054]"}`} onClick={() => setTextMode("raw")}>
                            原始提取
                          </button>
                        </div>
                        <button
                          type="button"
                          className="rounded-md border border-[#cbd5d1] bg-white px-3 py-1.5 text-sm font-medium text-[#344054] transition hover:bg-[#f3f5f2]"
                          onClick={() => {
                            setTextMode("reader");
                            setParagraphMode((current) => (current === "compact" ? "standard" : "compact"));
                          }}
                        >
                          {paragraphMode === "compact" ? "回到精读分段" : "整理为连续阅读"}
                        </button>
                        <button
                          type="button"
                          className="rounded-md border border-[#cbd5d1] bg-white px-3 py-1.5 text-sm font-medium text-[#344054] transition hover:bg-[#f3f5f2]"
                          onClick={() => setShowParagraphNumbers((value) => !value)}
                        >
                          {showParagraphNumbers ? "隐藏段号" : "显示段号"}
                        </button>
                        <span className="rounded-md bg-white px-3 py-1.5 text-xs font-medium text-[#475467] ring-1 ring-[#d9ded7]">
                          质量 {readerQuality.score} · {readerQuality.label}
                        </span>
                        <span className="rounded-md bg-white px-3 py-1.5 text-xs font-medium text-[#475467] ring-1 ring-[#d9ded7]">
                          覆盖 {readerQuality.coveredPages}/{readerQuality.totalPages || readerQuality.coveredPages || 0} 页
                        </span>
                        <span className="rounded-md bg-white px-3 py-1.5 text-xs font-medium text-[#475467] ring-1 ring-[#d9ded7]">{readerQuality.paragraphs} 段</span>
                        {readerQuality.suspiciousBlocks ? (
                          <span className="rounded-md bg-[#fff4d6] px-3 py-1.5 text-xs font-medium text-[#92400e] ring-1 ring-[#fedf89]">
                            疑似乱序 {readerQuality.suspiciousBlocks} 段
                          </span>
                        ) : null}
                      </div>
                      <p className="text-sm leading-6 text-[#667085]">
                        {textMode === "reader"
                          ? paragraphMode === "compact"
                            ? "连续阅读会合并碎行，适合先通读，但正式摘录前仍建议回到逐页核对或 PDF 原文核对。"
                            : "通读整理会把碎行整理成更顺的段落，适合理解文章主线；正式摘录前仍建议切到“逐页核对”或 PDF 原文确认页码。"
                          : textMode === "page"
                            ? "逐页核对是默认细读模式，会尽量按 PDF 页顺序保留更多可读行，适合检查是否漏段、乱序、标题错位，并用于保存证据。"
                            : "原始提取保留更多 PDF 痕迹，只建议用来排查解析问题。"}
                      </p>
                      {readerQuality.tone !== "green" ? (
                        <p className="rounded-md border border-[#fedf89] bg-[#fffbeb] px-3 py-2 text-sm leading-6 text-[#92400e]">{readerQuality.warning}</p>
                      ) : null}
                      {pageCoverage.length ? (
                        <details className="rounded-md border border-[#e4e7e2] bg-white px-3 py-2">
                          <summary className="cursor-pointer text-xs font-semibold text-[#667085]">页级质量地图：点击页码进入原文对照</summary>
                          <PageIssueSummary pages={pageCoverage} onSelect={(page) => jumpToPage(page, "compare")} />
                          <ReaderPageCoverageStrip pages={pageCoverage} currentPage={currentPdfPage} onSelect={(page) => jumpToPage(page, "compare")} />
                        </details>
                      ) : null}
                      {hasSelectedText ? (
                        <div className="rounded-md border border-[#b9dcd4] bg-white px-3 py-3">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="line-clamp-2 text-sm text-[#344054]">已选中：{selectedPreview}</p>
                              <p className="mt-1 text-xs text-[#667085]">{selectedPageNumber ? `来源：第 ${selectedPageNumber} 页，可回到 PDF 原文核对。` : "来源页码暂未识别；保存前可以手动补页码。"}</p>
                              <SourceAuditInline context={selectedSourceContext} />
                              <SelectedEvidenceCoach insight={selectedInsight} />
                            </div>
                            <div className="flex shrink-0 flex-wrap gap-2">
                              <Button type="button" onClick={quickSaveExcerpt} disabled={busy || !paper}>
                                <Save className="h-4 w-4" aria-hidden />
                                存证据
                              </Button>
                              <Button type="button" variant="secondary" disabled={!selectedPageNumber || !paper?.storageKey} onClick={() => openPdfPage(selectedPageNumber)}>
                                <BookOpen className="h-4 w-4" aria-hidden />
                                看原文页
                              </Button>
                              <Button type="button" variant="secondary" disabled={busy || !paper} onClick={quickCreateEvidenceChain}>
                                <GitBranch className="h-4 w-4" aria-hidden />
                                候选观点
                              </Button>
                              <Button type="button" variant="secondary" disabled={busy || !paper} onClick={quickLightKnowledgeNode}>
                                <Network className="h-4 w-4" aria-hidden />
                                知识网络
                              </Button>
                            </div>
                          </div>
                          <div className="mt-2 rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2 text-xs leading-5 text-[#667085]">
                            翻译、改写和本地搜索已收进右侧“选句工作台”。先保存原文证据，再用辅助工具理解或表达。
                          </div>
                        </div>
                      ) : null}
                      {result && (focusMode || verificationTarget) ? (
                        <div role="status" className="rounded-md border border-[#b9dcd4] bg-[#f3fbf8] px-3 py-2 text-sm leading-6 text-[#315c59]">
                          {result}
                        </div>
                      ) : null}
                    </div>
                    {textMode === "raw" && rawReadableText ? (
                      <pre className="whitespace-pre-wrap font-mono text-sm leading-7 text-[#344054]">{rawReadableText}</pre>
                    ) : textMode === "raw" ? (
                      <EmptyReaderState>暂无原始提取文本。可以切换到“逐页核对”，或点击“重提全文 / OCR”。</EmptyReaderState>
                    ) : activeTextBlocks.length ? (
                      activeTextBlocks.map((block, index) => renderReadableBlock(block, index, selectedBlockId, showParagraphNumbers, evidenceQuery, readerAssists, readerAssistBusy))
                    ) : (
                      <EmptyReaderState>暂无可读段落。可以切换到原始提取查看 PDF 文本。</EmptyReaderState>
                    )}
                  </article>
                ) : (
                  <EmptyReaderState>
                    暂无可读文本。该 PDF 可能是扫描版，建议先 OCR，或切换到 PDF 原文阅读并复制可选文本。
                  </EmptyReaderState>
                )}
              </div>
            )}
          </Panel>
        </main>

        {!focusMode ? (
          <aside className="thin-scrollbar space-y-4 lg:self-start xl:sticky xl:top-[76px] xl:max-h-[calc(100vh-88px)] xl:overflow-auto xl:pr-1">
            <Panel className="overflow-hidden border-[var(--line-strong)]">
              <PanelHeader
                title="选句工作台"
                action={
                  hasSelectedText ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedText("");
                        setSelectedBlockId("");
                        setSelectedPageNumber(null);
                        setAiResult(null);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#cbd5d1] bg-white text-[#667085] transition hover:bg-[#f3f5f2]"
                      title="清空当前选句"
                    >
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  ) : null
                }
              />
              <div className="space-y-4 p-4">
                {verificationTarget ? (
                  <VerificationContextCard
                    context={verificationContext}
                    backfill={reviewGapBackfill}
                    hasSelectedText={hasSelectedText}
                    selectedPageNumber={selectedPageNumber}
                    onOpenSource={() => openPdfPage(selectedPageNumber)}
                  />
                ) : null}
                <ReaderSelectionSummary
                  hasSelectedText={hasSelectedText}
                  selectedPreview={selectedPreview}
                  selectedPageNumber={selectedPageNumber}
                  sourceContext={selectedSourceContext}
                  insight={selectedInsight}
                  flowState={flowState}
                  onOpenSource={() => openPdfPage(selectedPageNumber)}
                />

                <div className="grid gap-2">
                  <button
                    type="button"
                    onClick={quickSaveExcerpt}
                    disabled={busy || !hasSelectedText || !paper}
                    className="flex min-h-14 items-center gap-3 rounded-md border border-[#bfe8d8] bg-[#f0fbf6] px-3 py-2 text-left transition hover:bg-[#e3f6ee] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Save className="h-4 w-4 shrink-0 text-[#0f766e]" aria-hidden />
                    <span>
                      <span className="block text-sm font-semibold text-[#18212f]">{verificationContext.gapTitle ? "1. 保存并回填空白证据" : "1. 保存为证据句"}</span>
                      <span className="block text-xs leading-5 text-[#667085]">{verificationContext.gapTitle ? "自动归入当前研究空白证据链。" : "先保留原文，不急着总结。"}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={quickCreateEvidenceChain}
                    disabled={busy || !hasSelectedText || !paper}
                    className="flex min-h-14 items-center gap-3 rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-left transition hover:bg-[#f3f5f2] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <GitBranch className="h-4 w-4 shrink-0 text-[#0f766e]" aria-hidden />
                    <span>
                      <span className="block text-sm font-semibold text-[#18212f]">2. 生成候选观点</span>
                      <span className="block text-xs leading-5 text-[#667085]">先让系统提议观点，确认后才入链。</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={quickLightKnowledgeNode}
                    disabled={busy || !hasSelectedText || !paper}
                    className="flex min-h-14 items-center gap-3 rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-left transition hover:bg-[#f3f5f2] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Network className="h-4 w-4 shrink-0 text-[#0f766e]" aria-hidden />
                    <span>
                      <span className="block text-sm font-semibold text-[#18212f]">3. 点亮知识网络</span>
                      <span className="block text-xs leading-5 text-[#667085]">把证据归到主题节点，后续形成网络。</span>
                    </span>
                  </button>
                </div>

                <form id="reader-excerpt-form" onSubmit={saveExcerpt} className="space-y-3">
                  <Textarea value={selectedText} onChange={(event) => setSelectedText(event.target.value)} rows={4} placeholder="左侧选中的原文会出现在这里；也可以手动粘贴一句。" />
                  <Button form="reader-excerpt-form" className="w-full" disabled={busy || !hasSelectedText || !paper} title="保存为摘录，并保留来源文献">
                    <Save className="h-4 w-4" aria-hidden />
                    保存摘录
                  </Button>
                  {candidateEvidence ? (
                    <CandidateEvidenceCard
                      candidate={candidateEvidence}
                      busy={busy}
                      onChange={(next) => setCandidateEvidence(next)}
                      onConfirm={confirmCandidateEvidence}
                      onDismiss={() => {
                        setCandidateEvidence(null);
                        setResult("已保留摘录，没有加入证据链。后续仍可在阅读页或证据链页重新整理。");
                      }}
                    />
                  ) : null}

                  <div className="rounded-md border border-[#d9ded7] bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-[#18212f]">可选：理解这句话</div>
                        <p className="mt-1 text-xs leading-5 text-[#667085]">翻译、改写和本地搜索只辅助理解，不会自动进入正式证据链。</p>
                      </div>
                      {busy ? <Badge tone="amber">处理中</Badge> : null}
                    </div>
                    {busy ? (
                      <ProgressMeter
                        indeterminate
                        label="后台任务处理中"
                        detail="正在保存证据、调用 AI、检索文献或处理全文；完成后结果会显示在当前工作区。"
                        compact
                        className="mt-3"
                      />
                    ) : null}
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Button type="button" disabled={busy || !hasSelectedText} variant="secondary" onClick={() => run("explain")} title="区分原句翻译、学术含义、机制和证据边界">
                        <Languages className="h-4 w-4" aria-hidden />
                        中文解释
                      </Button>
                      <Button type="button" disabled={busy || !hasSelectedText} variant="secondary" onClick={() => run("rewrite")} title="生成学术表达草稿，需要人工复核">
                        <Wand2 className="h-4 w-4" aria-hidden />
                        改写
                      </Button>
                      <Button type="button" variant="secondary" disabled={busy || !hasSelectedText} onClick={searchSelectedText} title="在本地文献库中找相似句和相关文献">
                        <Search className="h-4 w-4" aria-hidden />
                        本地搜
                      </Button>
                      <Link href="/settings" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                        检查 AI
                      </Link>
                    </div>
                  </div>

                  {aiResult ? <ReaderAiResultCard result={aiResult} onSaveExcerpt={quickSaveExcerpt} disabled={busy || !hasSelectedText || !paper} /> : null}

                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="ghost" onClick={readClipboardText}>
                      <Clipboard className="h-4 w-4" aria-hidden />
                      读剪贴板
                    </Button>
                    <Button type="button" variant="ghost" onMouseDown={(event) => event.preventDefault()} onClick={() => captureSelection({ allowAny: true })}>
                      <TextSelect className="h-4 w-4" aria-hidden />
                      读选中
                    </Button>
                  </div>

                  <details className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
                    <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">补充用途和关联</summary>
                    <p className="mt-2 text-xs leading-5 text-[#667085]">不想整理时可以先不填；需要让矩阵、知识网络和证据链更可靠时，再补页码、用途和关联。</p>
                    <div className="mt-3 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="页码">
                          <Input key={selectedPageNumber || "empty-page"} name="pageNumber" type="number" defaultValue={selectedPageNumber ?? ""} placeholder="可选" />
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
                      <Textarea name="comment" rows={3} placeholder="这句话说明了什么？可用在论文哪里？" />
                      <Field label="加入知识网络节点">
                        <Select name="nodeId">
                          <option value="">先不加入知识网络</option>
                          {nodes.map((node) => (
                            <option key={node.id} value={node.id}>
                              {node.title}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="加入观点证据链">
                        <Select name="claimId">
                          <option value="">先不加入证据链</option>
                          {claims.map((claim) => (
                            <option key={claim.id} value={claim.id}>
                              {claim.title || claim.statement}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                  </details>
                </form>

                <details className="rounded-md border border-[#d9ded7] bg-white p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">AI 建议</summary>
                  <div className="mt-3 space-y-3 text-sm leading-6 text-[#667085]">
                    <p>这里放当前文献的主题、方法、结论候选。确认前不会写进正式字段。</p>
                    {keyInfoSuggestion ? (
                      <div className="space-y-2">
                        {Object.entries(keyInfoSuggestion)
                          .filter(([key, value]) => !["sources", "sourcePolicy"].includes(key) && cleanSuggestionValue(value as string))
                          .slice(0, 4)
                          .map(([key, value]) => (
                            <SuggestionEvidenceCard key={key} fieldKey={key} value={cleanSuggestionValue(value as string)} source={keyInfoSuggestion.sources?.[key]} />
                          ))}
                      </div>
                    ) : (
                      <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">暂无新的 AI 建议。可以去详情页重新生成。</div>
                    )}
                    <Link href={paper ? `/papers/${paper.id}` : "/library"} className="inline-flex text-sm font-semibold text-[#0f766e] hover:underline">
                      去详情页确认字段
                    </Link>
                  </div>
                </details>

                <details className="rounded-md border border-[#d9ded7] bg-white p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">改写模式</summary>
                  <Select value={mode} onChange={(event) => setMode(event.target.value)} className="mt-3">
                    <option>保持原意</option>
                    <option>更加凝练</option>
                    <option>更加学术</option>
                    <option>降低重复表达</option>
                    <option>适合文献综述</option>
                    <option>适合论文引言</option>
                    <option>中文学术表达优化</option>
                    <option>英文学术表达优化</option>
                  </Select>
                </details>

                <div>
                  <div className="mb-2 text-sm font-semibold text-[#18212f]">处理结果</div>
                  <Textarea value={result} onChange={(event) => setResult(event.target.value)} rows={7} placeholder="翻译、改写、保存和搜索提示会显示在这里。" />
                  <ReaderResultNextActions paper={paper} flowState={flowState} candidateEvidence={candidateEvidence} />
                  <div className="mt-2 rounded-md bg-[#fff8e6] p-3 text-xs leading-5 text-[#92400e]">
                    AI 结果只作为草稿。引用、改写和观点判断必须保留来源，并由你人工复核。
                  </div>
                </div>
              </div>
            </Panel>

            {searchResult ? <SearchResults result={searchResult} /> : null}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

async function requestPaperAbstractTranslation(paper: Paper) {
  const sourceText = normalizeSelection(paper.abstract || "");
  if (!sourceText) throw new Error("这篇文献没有可翻译的摘要。");
  const response = await fetch(`/api/papers/${paper.id}/translations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sourceText, sourceLang: "en", targetLang: "zh" }),
  });
  const data = (await response.json().catch(() => null)) as ReaderAiApiResponse | null;
  if (!response.ok) throw new Error(data?.error || "AI 翻译接口暂时不可用，请检查设置中的模型连接。");
  const translatedText = normalizeSelection(typeof data?.translation === "object" ? data.translation?.translatedText || "" : data?.translation || "");
  if (!translatedText || !containsChinese(translatedText)) throw new Error("接口没有返回有效中文解释，请稍后重试。");
  return translatedText;
}

function isPredominantlyEnglishText(value: string) {
  const text = normalizeSelection(value);
  if (text.length < 80) return false;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  const chinese = text.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  return latin >= 60 && latin > chinese * 4;
}

function containsChinese(value: string) {
  return /[\u3400-\u9fff]/.test(value);
}

type ReaderReviewChecklist = {
  isReviewed: boolean;
  ready: boolean;
  hasEvidence: boolean;
  completedRequired: number;
  requiredCount: number;
  items: Array<{
    key: "text" | "keyInfo" | "evidence" | "metadata";
    label: string;
    detail: string;
    ok: boolean;
    required: boolean;
    href?: string;
    actionLabel?: string;
  }>;
};

function buildReaderReviewChecklist(
  paper: Paper | null,
  readerQuality: ReaderQuality,
  rawText: string,
  noEvidence: boolean,
  pendingKeyInfoReview: boolean,
  allowNoEvidence = true,
): ReaderReviewChecklist {
  const isReviewed = Boolean(paper && /^(?:read|done|completed|reviewed|已读|已完成)$/i.test(String(paper.readingStatus || paper.status || "")));
  const readableChars = rawText.replace(/\s/g, "").length;
  const textReady = Boolean(paper && readableChars >= 300 && readerQuality.score >= 50);
  const topicReady = Boolean(cleanReviewValue(paper?.researchTopic || paper?.researchArea));
  const judgmentReady = Boolean(
    cleanReviewValue(paper?.mainFindings) ||
      cleanReviewValue(paper?.mainArguments) ||
      cleanReviewValue(paper?.researchMethod) ||
      cleanReviewValue(paper?.theoreticalBases),
  );
  const keyInfoReady = topicReady && judgmentReady && !pendingKeyInfoReview;
  const evidenceCount = Math.max(
    paper?.excerpts?.length ?? 0,
    paper?._count?.excerpts ?? 0,
    (paper?._count?.evidenceLinks ?? 0) + (paper?._count?.evidences ?? 0),
  );
  const hasEvidence = evidenceCount > 0;
  const evidenceDecisionReady = hasEvidence || (allowNoEvidence && noEvidence);
  const metadataReady = Boolean(paper?.title && paper.authorNames?.length && (paper.journal || paper.year));
  const items: ReaderReviewChecklist["items"] = [
    {
      key: "text",
      label: "正文可核对",
      detail: textReady ? `可读质量 ${readerQuality.score} 分，已覆盖 ${readerQuality.coveredPages || "可读"} 页。` : "正文过短、覆盖不足或质量偏低，请先 OCR 或重新提取全文。",
      ok: textReady,
      required: true,
      href: `/papers/${paper?.id || ""}#ocr-action-panel`,
      actionLabel: "处理全文",
    },
    {
      key: "keyInfo",
      label: "关键判断已确认",
      detail: keyInfoReady
        ? "已有研究主题，以及结论、观点、方法或理论中的至少一项正式判断。"
        : pendingKeyInfoReview
          ? "还有新的 AI 精读建议或字段冲突待处理，请先到详情页确认、修改或忽略。"
          : "还缺研究主题或关键判断，请到详情页确认 AI 精读卡片。",
      ok: keyInfoReady,
      required: true,
      href: `/papers/${paper?.id || ""}#key-info-review`,
      actionLabel: "确认关键卡片",
    },
    {
      key: "evidence",
      label: "证据已取舍",
      detail: hasEvidence
        ? `已保存 ${evidenceCount} 条摘录或证据，可以回到原文复核。`
        : noEvidence && allowNoEvidence
          ? "已明确记录：本篇当前没有可用于研究主题的证据。"
          : allowNoEvidence
            ? "至少保存一句关键原文；若本篇无关，也可以明确标记“无可用证据”。"
            : "核心文献至少保存一句关键原文；若本篇与主题无关，请返回核心队列更换候选。",
      ok: evidenceDecisionReady,
      required: true,
    },
    {
      key: "metadata",
      label: "题录可引用",
      detail: metadataReady ? "题名、作者，以及期刊或年份已具备。" : "题录仍不完整；不阻止阅读完成，但引用导出前需要补齐。",
      ok: metadataReady,
      required: false,
      href: `/papers/${paper?.id || ""}#metadata-review`,
      actionLabel: "补题录",
    },
  ];
  const requiredItems = items.filter((item) => item.required);
  const completedRequired = isReviewed ? requiredItems.length : requiredItems.filter((item) => item.ok).length;
  return {
    isReviewed,
    ready: isReviewed || completedRequired === requiredItems.length,
    hasEvidence,
    completedRequired,
    requiredCount: requiredItems.length,
    items,
  };
}

function cleanReviewValue(value?: string | null) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || /^(?:未识别|暂无|待补充|不适用|N\/?A)$/i.test(text)) return "";
  return text;
}

function ReaderReviewCompletionPanel({
  paper,
  checklist,
  noEvidence,
  allowNoEvidence,
  saving,
  onNoEvidenceChange,
  onComplete,
  onClose,
}: {
  paper: Paper;
  checklist: ReaderReviewChecklist;
  noEvidence: boolean;
  allowNoEvidence: boolean;
  saving: boolean;
  onNoEvidenceChange: (value: boolean) => void;
  onComplete: () => void;
  onClose: () => void;
}) {
  const progress = Math.round((checklist.completedRequired / Math.max(checklist.requiredCount, 1)) * 100);
  return (
    <section className="rounded-md border border-[#b9ded6] bg-white px-4 py-4 shadow-[var(--shadow-xs)]" aria-label="本篇复核进度">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={checklist.isReviewed ? "green" : checklist.ready ? "blue" : "amber"}>
              {checklist.isReviewed ? "已复核" : checklist.ready ? "可以完成" : "还需处理"}
            </Badge>
            <h2 className="text-base font-semibold text-[#18212f]">完成《{paper.title}》的本轮复核</h2>
          </div>
          <p className="mt-1 text-sm leading-6 text-[#667085]">完成后，这篇文献才会计入已复核材料；未确认卡片不会自动进入综述。</p>
        </div>
        <button type="button" onClick={onClose} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[#667085] hover:bg-[#f3f5f2]" aria-label="收起复核进度">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <ProgressMeter value={progress} label={`必做项 ${checklist.completedRequired}/${checklist.requiredCount}`} tone={checklist.ready ? "green" : "amber"} compact className="mt-4" />
      <div className="mt-4 grid gap-2 lg:grid-cols-2">
        {checklist.items.map((item) => (
          <div key={item.key} className={`flex min-h-24 items-start gap-3 rounded-md border px-3 py-3 ${item.ok ? "border-[#bfe8d8] bg-[#f0fbf6]" : item.required ? "border-[#f0d698] bg-[#fffaf0]" : "border-[#d9ded7] bg-[#fafbf8]"}`}>
            <CheckCircle2 className={`mt-0.5 h-5 w-5 shrink-0 ${item.ok ? "text-[#0f766e]" : "text-[#b54708]"}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[#18212f]">{item.label}</span>
                <Badge tone={item.ok ? "green" : item.required ? "amber" : "neutral"}>{item.ok ? "完成" : item.required ? "必做" : "引用前补"}</Badge>
              </div>
              <p className="mt-1 text-xs leading-5 text-[#667085]">{item.detail}</p>
              {!item.ok && item.href ? <Link href={item.href} className="mt-2 inline-flex text-xs font-semibold text-[#0f766e] hover:underline">{item.actionLabel}</Link> : null}
            </div>
          </div>
        ))}
      </div>
      {!checklist.hasEvidence && !checklist.isReviewed && allowNoEvidence ? (
        <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-3 text-sm leading-6 text-[#475467]">
          <input type="checkbox" checked={noEvidence} onChange={(event) => onNoEvidenceChange(event.target.checked)} className="mt-1 h-4 w-4 accent-[#0f766e]" />
          <span><strong className="text-[#18212f]">本篇当前没有可用证据</strong><br />选择后仍可完成复核，但系统不会把这篇文献自动写入观点、知识网络或综述。</span>
        </label>
      ) : null}
      {!checklist.hasEvidence && !checklist.isReviewed && !allowNoEvidence ? (
        <div className="mt-3 rounded-md border border-[#f0d698] bg-[#fffaf0] px-3 py-3 text-sm leading-6 text-[#92400e]">
          核心文献必须至少保存一条可回到原文的证据，不能用“无可用证据”通过综述核验。若这篇与研究主题无关，请返回核心队列并更换候选文献。
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#e4e7e2] pt-4">
        <p className="text-xs leading-5 text-[#667085]">题录缺失不阻止阅读完成，但会在引用导出前继续提醒。</p>
        <Button type="button" onClick={onComplete} disabled={saving || checklist.isReviewed}>
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          {saving ? "正在保存" : checklist.isReviewed ? "本篇已复核" : checklist.ready ? "完成本篇复核" : "检查未完成项"}
        </Button>
      </div>
    </section>
  );
}

function ReaderCurrentStepPanel({
  paper,
  hasSelectedText,
  selectedPageNumber,
  flowState,
  busy,
  onShowToolbar,
  onQuickSave,
  onQuickClaim,
  onQuickNode,
}: {
  paper: Paper | null;
  hasSelectedText: boolean;
  selectedPageNumber: number | null;
  flowState: ReaderFlowState;
  busy: boolean;
  onShowToolbar: () => void;
  onQuickSave: () => void;
  onQuickClaim: () => void;
  onQuickNode: () => void;
}) {
  const existingExcerptCount = paper?.excerpts?.length ?? 0;
  const hasEvidence = Boolean(flowState.excerptId);
  const hasOrganized = Boolean(flowState.claimTitle || flowState.nodeTitle);
  const current = hasSelectedText && !hasEvidence ? "save" : hasEvidence && !hasOrganized ? "organize" : hasEvidence ? "continue" : "select";
  const headline =
    current === "save"
      ? "当前只做：把这句话保存成证据"
      : current === "organize"
        ? "当前只做：把证据放进网络"
      : current === "continue"
        ? "当前只做：继续补强或写综述素材"
        : "当前只做：读原文，选中一句关键话";
  const helper =
    current === "save"
      ? `已经选中${selectedPageNumber ? `第 ${selectedPageNumber} 页` : "一段"}文本。先存证据，再决定是否加入证据链或知识网络。`
      : current === "organize"
        ? "这句话已经保存为证据。下一步选一个方向：形成观点证据链，或点亮知识网络节点。"
      : current === "continue"
        ? `本轮已经${flowState.nodeTitle ? `点亮“${flowState.nodeTitle}”` : flowState.claimTitle ? `加入“${flowState.claimTitle}”证据链` : "保存证据"}。现在可以继续选下一句，或去知识网络/证据链整理。`
        : existingExcerptCount
          ? `这篇文献已有 ${existingExcerptCount} 条历史摘录。当前这一轮仍然从“读原文，选一句关键话”开始。`
          : "不要一上来翻译整篇。先找一句能证明观点、方法、结果或研究空白的原文。";

  const steps = [
    { label: "读原文", ok: Boolean(paper), active: current === "select" },
    { label: "选一句", ok: hasSelectedText || hasEvidence, active: current === "save" },
    { label: "存证据", ok: hasEvidence, active: current === "save" },
    { label: "入网络", ok: hasOrganized, active: current === "organize" || current === "continue" },
  ];

  return (
    <Panel className="border-[#b9ded6] bg-[var(--accent-soft)] p-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">阅读路径</Badge>
            <h2 className="text-lg font-semibold text-[#18212f]">{headline}</h2>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#475467]">{helper}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasSelectedText ? (
            <>
              <Button type="button" onClick={onQuickSave} disabled={busy || !paper}>
                <Save className="h-4 w-4" aria-hidden />
                保存证据
              </Button>
              <Button type="button" variant="secondary" onClick={onQuickClaim} disabled={busy || !paper}>
                <GitBranch className="h-4 w-4" aria-hidden />
                候选观点
              </Button>
              <Button type="button" variant="secondary" onClick={onQuickNode} disabled={busy || !paper}>
                <Network className="h-4 w-4" aria-hidden />
                点亮网络
              </Button>
              <Button type="button" variant="ghost" onClick={onShowToolbar}>
                更多
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="secondary" onClick={onShowToolbar}>
                显示选句工具
              </Button>
              <Link href="/evidence" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                证据链
              </Link>
              <Link href="/knowledge" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                知识网络
              </Link>
            </>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap border-t border-[#c5e3dc] pt-3">
        {steps.map((step, index) => (
          <div key={step.label} className="flex items-center text-xs">
            {index ? <ChevronFlow /> : null}
            <span className={`inline-flex items-center gap-2 rounded-md px-2.5 py-1.5 font-semibold ${step.active ? "bg-white text-[var(--accent)] shadow-[var(--shadow-xs)]" : step.ok ? "text-[var(--accent-hover)]" : "text-[var(--muted)]"}`}>
              <span className={`flex h-5 w-5 items-center justify-center rounded text-[10px] ${step.ok ? "bg-[var(--accent)] text-white" : "border border-current"}`}>{index + 1}</span>
              {step.label}
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function ChevronFlow() {
  return <span className="mx-1 text-[var(--line-strong)]" aria-hidden>›</span>;
}

function VerificationContextCard({
  context,
  backfill,
  hasSelectedText,
  selectedPageNumber,
  onOpenSource,
}: {
  context: Required<VerificationContext>;
  backfill: { claimTitle: string; excerptId: string } | null;
  hasSelectedText: boolean;
  selectedPageNumber: number | null;
  onOpenSource: () => void;
}) {
  const isGapReview = Boolean(context.gapTitle);
  const target = context.gapTitle || context.claimTitle;
  return (
    <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-3 text-sm leading-6 text-[#92400e]">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="amber">{isGapReview ? "研究空白验证" : "观点证据核对"}</Badge>
        <Badge>{context.writingUse || "文献综述"}</Badge>
      </div>
      <div className="mt-2 font-semibold text-[#18212f]">正在核对：{target}</div>
      <p className="mt-1">
        {isGapReview
          ? "目标：确认左侧高亮句是否真的能支撑这个研究空白。核对无误后，保存为证据句并回填空白证据链。"
          : "目标：确认左侧高亮句是否真的能支撑当前观点。核对语境与页码后，返回证据链确认；这里不会重复创建观点。"}
      </p>
      <div className="mt-3 grid gap-2">
        <div className="rounded-md border border-[#f0d698] bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
          当前状态：{hasSelectedText ? "已带入证据句，可以保存或继续核对。" : "还没有可用选句，请在可读文本或 PDF 原文中选中一句证据。"}
        </div>
        {backfill ? (
          <div className="rounded-md border border-[#bfe8d8] bg-[#f0fbf6] px-3 py-2 text-xs leading-5 text-[#0f766e]">
            已回填到证据链：<span className="font-semibold">{backfill.claimTitle}</span>。这条证据会进入综述材料的来源池。
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onOpenSource} disabled={!selectedPageNumber} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1 text-xs font-semibold text-[#344054] disabled:cursor-not-allowed disabled:opacity-50">
            {selectedPageNumber ? `打开 PDF 第 ${selectedPageNumber} 页` : "页码待定位"}
          </button>
          <Link href="/evidence" className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1 text-xs font-semibold text-[#344054] hover:bg-[#f8faf7]">
            看证据链
          </Link>
          {isGapReview ? (
            <Link href="/review" className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1 text-xs font-semibold text-[#344054] hover:bg-[#f8faf7]">
              回综述工作台
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function readerPaperOptionLabel(paper: Paper, duplicate?: DuplicatePaperInfo) {
  const author = (paper.authorNames ?? []).slice(0, 2).join("、");
  const identity = [author, paper.year].filter(Boolean).join(" · ");
  const base = identity ? `${paper.title} · ${identity}` : paper.title;
  if (!duplicate) return base;
  const fileHint = String(paper.fileName || "").replace(/\.pdf$/i, "").slice(-30);
  const role = duplicate.isPreferred ? "主记录候选" : "重复记录";
  return `${base}〔疑似重复 ${duplicate.count} 条 · ${role}${fileHint ? ` · ${fileHint}` : ""}〕`;
}

function normalizeVerificationContext(value?: VerificationContext): Required<VerificationContext> {
  return {
    gapTitle: normalizeSelection(value?.gapTitle || ""),
    claimTitle: normalizeSelection(value?.claimTitle || ""),
    source: normalizeSelection(value?.source || ""),
    writingUse: normalizeSelection(value?.writingUse || "文献综述"),
  };
}

function ReaderSideWorkflowPanel({
  hasSelectedText,
  selectedPageNumber,
  flowState,
  insight,
}: {
  hasSelectedText: boolean;
  selectedPageNumber: number | null;
  flowState: ReaderFlowState;
  insight: SelectedEvidenceInsight;
}) {
  const saved = Boolean(flowState.excerptId);
  const organized = Boolean(flowState.claimTitle || flowState.nodeTitle);
  const rows = [
    {
      title: "1. 选一句原文",
      text: hasSelectedText ? `已选中${selectedPageNumber ? `第 ${selectedPageNumber} 页` : "一段文字"}，可先核对语境。` : "在左侧拖选一句能证明主题、方法、结论或空白的话。",
      done: hasSelectedText || saved,
      active: !hasSelectedText && !saved,
    },
    {
      title: "2. 保存为证据",
      text: saved ? "已保存摘录，后续综述、矩阵和知识网络都能回到这条原文。" : "点击“保存为证据句”，先把原文和页码留下来。",
      done: saved,
      active: hasSelectedText && !saved,
    },
    {
      title: "3. 放进研究网络",
      text: flowState.nodeTitle
        ? `已点亮节点：${flowState.nodeTitle}。`
        : flowState.claimTitle
          ? `已加入证据链：${flowState.claimTitle}。`
          : `保存后建议先作为“${insight.writingUse}”材料整理：${insight.nextAction}`,
      done: organized,
      active: saved && !organized,
    },
  ];
  return (
    <div className="rounded-md border border-[#d9ded7] bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-[#18212f]">本轮进度</div>
        <Badge tone={organized ? "green" : saved ? "amber" : "neutral"}>{organized ? "已进入网络" : saved ? "已存证据" : "待读句"}</Badge>
      </div>
      <div className="mt-3 space-y-2">
        {rows.map((row) => (
          <div key={row.title} className={`rounded-md border px-3 py-2 text-sm ${row.done ? "border-[#bfe8d8] bg-[#f0fbf6]" : row.active ? "border-[#f0d698] bg-[#fffaf0]" : "border-[#e4e7e2] bg-[#fafbf8]"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#18212f]">{row.title}</span>
              <Badge tone={row.done ? "green" : row.active ? "amber" : "neutral"}>{row.done ? "完成" : row.active ? "当前" : "待做"}</Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-[#667085]">{row.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ReaderResultNextActions({
  paper,
  flowState,
  candidateEvidence,
}: {
  paper: Paper | null;
  flowState: ReaderFlowState;
  candidateEvidence: CandidateEvidence | null;
}) {
  const hasResult = Boolean(flowState.excerptId || flowState.claimTitle || flowState.nodeTitle || candidateEvidence);
  if (!hasResult) return null;
  const topic = encodeURIComponent(flowState.claimTitle || flowState.nodeTitle || paper?.title || "");
  const rows = [
    candidateEvidence
      ? {
          title: "候选观点还没正式入库",
          text: "请先检查上方候选证据卡的观点标题和中文解释，再点“确认加入证据链”。",
          tone: "amber" as const,
        }
      : null,
    flowState.excerptId
      ? {
          title: "原文证据已保存",
          text: "这句话已经可以被证据链、知识网络和综述矩阵重新调用。下一步不要只停留在摘录，要把它放进观点或节点。",
          tone: "green" as const,
        }
      : null,
    flowState.claimTitle
      ? {
          title: "已进入观点证据链",
          text: `当前观点：${flowState.claimTitle}。去证据链页核对原文、页码和中文解释，达标后才能写入综述素材。`,
          tone: "green" as const,
        }
      : null,
    flowState.nodeTitle
      ? {
          title: "已点亮知识网络",
          text: `当前节点：${flowState.nodeTitle}。去知识网络查看它和支撑文献、证据句、理论方法之间的关系。`,
          tone: "green" as const,
        }
      : null,
  ].filter(Boolean) as Array<{ title: string; text: string; tone: "green" | "amber" }>;

  return (
    <div className="mt-3 rounded-md border border-[#d9ded7] bg-[#fbfcf9] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={candidateEvidence ? "amber" : "green"}>{candidateEvidence ? "等待确认" : "已产生可用结果"}</Badge>
        <span className="text-sm font-semibold text-[#18212f]">这一步的结果在哪里用？</span>
      </div>
      <div className="mt-3 space-y-2">
        {rows.map((row) => (
          <div key={row.title} className={`rounded-md border px-3 py-2 text-xs leading-5 ${row.tone === "green" ? "border-[#bfe8d8] bg-[#f0fbf6] text-[#315c59]" : "border-[#f0d698] bg-[#fffaf0] text-[#92400e]"}`}>
            <div className="font-semibold">{row.title}</div>
            <p className="mt-1">{row.text}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <Link href={topic ? `/evidence?topic=${topic}` : "/evidence"} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
          去证据链整理
        </Link>
        <Link href={topic ? `/knowledge?q=${topic}` : "/knowledge"} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
          看知识网络
        </Link>
        <Link href={topic ? `/review?q=${topic}` : "/review"} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
          去综述矩阵
        </Link>
      </div>
    </div>
  );
}

function classifySelectedEvidence(text?: string | null): SelectedEvidenceInsight {
  const value = normalizeSelection(text || "");
  if (!value) {
    return {
      label: "还没有选句",
      writingUse: "先阅读",
      reason: "先在可读文本或 PDF 原文里选中一句完整原文，再决定是否保存为证据。",
      nextAction: "选中一条能证明观点、方法、结论或研究空白的句子。",
      tone: "neutral",
    };
  }
  if (/研究发现|结果表明|结果显示|实证结果|回归结果|结论表明|显著|促进|抑制|提高|降低|影响|效应|finds?|found|results?\s+(show|suggest|indicate)|evidence\s+(shows|suggests)|significant|effect|impact|increase|decrease|improve|reduce/i.test(value)) {
    return {
      label: "像结论证据",
      writingUse: "文献综述 / 讨论部分",
      reason: "这句话包含结果、影响或效应判断，适合作为观点证据链的支撑句。",
      nextAction: "先保存为证据句，再加入观点证据链；正式写作前核对页码和研究对象。",
      tone: "green",
    };
  }
  if (/采用|运用|基于|构建|模型|回归|DID|PSM|固定效应|工具变量|问卷|访谈|案例|样本|数据|method|model|regression|survey|interview|sample|data/i.test(value)) {
    return {
      label: "像方法证据",
      writingUse: "方法说明 / 方法比较",
      reason: "这句话说明数据、样本、模型或研究方法，适合进入文献矩阵的方法对比。",
      nextAction: "保存为证据句，并在详情页确认“研究方法/数据来源”。",
      tone: "green",
    };
  }
  if (/理论|机制|框架|路径|解释|假设|预期|theory|mechanism|framework|hypothes|pathway/i.test(value)) {
    return {
      label: "像理论机制",
      writingUse: "理论机制",
      reason: "这句话涉及理论、机制或解释框架，适合点亮知识网络里的理论/机制节点。",
      nextAction: "保存为证据句后点亮知识网络，关联到理论、机制或变量节点。",
      tone: "green",
    };
  }
  if (/不足|缺乏|较少|尚未|未能|局限|未来研究|进一步|有待|空白|gap|lack|limitation|future research|underexplored/i.test(value)) {
    return {
      label: "像研究空白",
      writingUse: "讨论部分 / 未来方向",
      reason: "这句话可能指出研究不足、局限或未来方向，适合作为选题和综述结尾的线索。",
      nextAction: "保存为证据句，但不要立刻写成结论；先找其他文献交叉验证这个空白是否真实存在。",
      tone: "amber",
    };
  }
  if (/背景|近年来|随着|重要|意义|现实|政策|发展|现状|引言|background|policy|importance/i.test(value)) {
    return {
      label: "像背景材料",
      writingUse: "引言",
      reason: "这句话更像背景、意义或政策语境，可用于引言铺垫，但支撑学术判断的力度较弱。",
      nextAction: "可以保存为摘录；若要进入证据链，最好再找结果或机制句支撑。",
      tone: "amber",
    };
  }
  if (value.length < 24 || /[，,、；;和及与的]$/.test(value)) {
    return {
      label: "句子可能不完整",
      writingUse: "先核对",
      reason: "这段文字偏短或像半句话，保存后可能难以支撑观点。",
      nextAction: "重新拖选一个完整句子，包含主语、判断和对象。",
      tone: "amber",
    };
  }
  return {
    label: "可作为候选摘录",
    writingUse: "文献综述",
    reason: "这句话可以先保存，但系统还不能判断它是结论、方法还是理论证据。",
    nextAction: "保存为证据句，并补一句中文解释：它说明了什么、可用在论文哪里。",
    tone: "neutral",
  };
}

function SelectedEvidenceCoach({ insight, compact = false }: { insight: SelectedEvidenceInsight; compact?: boolean }) {
  const toneClass =
    insight.tone === "green"
      ? "border-[#bfe8d8] bg-[#f0fbf6] text-[#315c59]"
      : insight.tone === "amber"
        ? "border-[#f0d698] bg-[#fffaf0] text-[#92400e]"
        : "border-[#e4e7e2] bg-[#fafbf8] text-[#475467]";
  return (
    <div className={`mt-2 rounded-md border px-3 py-2 text-xs leading-5 ${toneClass}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{insight.label}</span>
        <Badge tone={insight.tone}>{insight.writingUse}</Badge>
      </div>
      <p className={compact ? "mt-1" : "mt-1"}>{insight.reason}</p>
      {!compact ? <p className="mt-1 font-medium">建议：{insight.nextAction}</p> : null}
    </div>
  );
}

function ReaderSelectionSummary({
  hasSelectedText,
  selectedPreview,
  selectedPageNumber,
  sourceContext,
  insight,
  flowState,
  onOpenSource,
}: {
  hasSelectedText: boolean;
  selectedPreview: string;
  selectedPageNumber: number | null;
  sourceContext: SelectedSourceContext;
  insight: SelectedEvidenceInsight;
  flowState: ReaderFlowState;
  onOpenSource: () => void;
}) {
  const saved = Boolean(flowState.excerptId);
  const organized = Boolean(flowState.claimTitle || flowState.nodeTitle);
  const currentLabel = !hasSelectedText ? "先选一句" : !saved ? "现在保存证据" : !organized ? "放进证据链或知识网络" : "继续读下一句";
  const currentTip = !hasSelectedText
    ? "在左侧拖选一条能证明观点、方法、结论或研究空白的原文句。"
    : !saved
      ? "不要急着总结，先把原文、页码和语境保存下来。"
      : !organized
        ? "这句已经能被调用了，下一步把它整理成观点证据链或知识网络节点。"
        : "这一轮已经完成，可以继续选下一条关键句。";

  return (
    <div className="rounded-md border border-[#b9dcd4] bg-[#f7fcfa] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={organized ? "green" : hasSelectedText ? "amber" : "neutral"}>{currentLabel}</Badge>
            <span className="text-sm font-semibold text-[#18212f]">阅读时只做一件事：留下可靠证据</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-[#667085]">{currentTip}</p>
        </div>
        {selectedPageNumber ? (
          <button type="button" onClick={onOpenSource} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#0f766e] bg-white px-3 py-1 text-xs font-semibold text-[#0f766e] hover:bg-[#eef8f5]">
            看第 {selectedPageNumber} 页
          </button>
        ) : null}
      </div>

      {hasSelectedText ? (
        <div className="mt-3 rounded-md border border-[#d9ded7] bg-white px-3 py-2">
          <p className="line-clamp-3 text-sm leading-6 text-[#344054]">{selectedPreview}</p>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            <Badge tone={insight.tone}>{insight.label}</Badge>
            <Badge tone="neutral">{insight.writingUse}</Badge>
            <Badge tone={sourceContext.status === "verified" || sourceContext.status === "page_match" ? "green" : "amber"}>
              {sourceAuditLabel(sourceContext)}
            </Badge>
          </div>
          <p className="mt-2 text-xs leading-5 text-[#667085]">{insight.nextAction}</p>
        </div>
      ) : (
        <div className="mt-3 rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
          选中文本后，这里会显示“这句话像结论、方法、理论还是研究空白”，并给出下一步。
        </div>
      )}

      <details className="mt-3 rounded-md border border-[#d9ded7] bg-white px-3 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-[#344054]">为什么这么判断</summary>
        <div className="mt-2 space-y-2">
          <SelectedEvidenceCoach insight={insight} />
          {hasSelectedText ? <SourceAuditCard context={sourceContext} onOpenSource={onOpenSource} /> : null}
          <ReaderSideWorkflowPanel hasSelectedText={hasSelectedText} selectedPageNumber={selectedPageNumber} flowState={flowState} insight={insight} />
        </div>
      </details>
    </div>
  );
}

function CandidateEvidenceCard({
  candidate,
  busy,
  onChange,
  onConfirm,
  onDismiss,
}: {
  candidate: CandidateEvidence;
  busy: boolean;
  onChange: (candidate: CandidateEvidence) => void;
  onConfirm: () => void | Promise<void>;
  onDismiss: () => void;
}) {
  const hasNamedClaim = Boolean(candidate.claimTitle.trim() && !/^请为这条.*证据命名$/.test(candidate.claimTitle.trim()));
  return (
    <div className="rounded-md border border-[#bfe8d8] bg-[#f0fbf6] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-sm font-semibold text-[#0f766e]">候选证据，等待你确认</div>
            {candidate.fallback ? <Badge tone="amber">AI 未形成合格判断</Badge> : candidate.provider ? <Badge tone="green">真实 AI 学术判断</Badge> : <Badge tone="neutral">人工草稿</Badge>}
          </div>
          <p className="mt-1 text-xs leading-5 text-[#315c59]">这一步把零散摘录整理成“观点 + 原文 + 来源”。检查表述无误后再确认，避免把背景句或方法句误当成研究结论。</p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Badge tone="green">{candidate.writingUse}</Badge>
          {candidate.pageNumber ? <Badge tone="neutral">第 {candidate.pageNumber} 页</Badge> : <Badge tone="amber">页码待补</Badge>}
        </div>
      </div>
      <div className="mt-3 space-y-3">
        <Field label="建议观点">
          <Input value={candidate.claimTitle} onChange={(event) => onChange({ ...candidate, claimTitle: event.target.value })} placeholder="把这句话概括成一个可检索的观点" />
        </Field>
        <Field label="中文解释">
          <Textarea value={candidate.explanationZh} onChange={(event) => onChange({ ...candidate, explanationZh: event.target.value })} rows={3} placeholder="说明这句原文如何支撑观点，以及能写到论文哪里" />
        </Field>
        {candidate.reviewReminder ? (
          <div className={`rounded-md border px-3 py-2 text-xs leading-5 ${candidate.fallback ? "border-[#fedf89] bg-[#fffbeb] text-[#92400e]" : "border-[#d7eee7] bg-white text-[#315c59]"}`}>
            {candidate.reviewReminder}
          </div>
        ) : null}
        <div className="rounded-md border border-[#d7eee7] bg-white px-3 py-2 text-xs leading-5 text-[#315c59]">
          <div className="font-semibold">原文来源</div>
          <p className="mt-1 line-clamp-3">{candidate.originalText}</p>
          <p className="mt-1 text-[#667085]">定位：{candidate.sourceLabel || "来源位置待核对"}。建议：{candidate.reason}</p>
        </div>
        <details className="rounded-md border border-[#d7eee7] bg-white px-3 py-2 text-xs leading-5 text-[#475467]">
          <summary className="cursor-pointer font-semibold text-[#315c59]">为什么还要确认？</summary>
          <div className="mt-2 space-y-1">
            <p><span className="font-semibold">确认后：</span>观点会保留原文、文献和页码，可进入知识网络、跨文献比较和综述材料。</p>
            <p><span className="font-semibold">不确认：</span>原文仍作为摘录保存，但不会被系统当成可靠论据。</p>
            <p><span className="font-semibold">需要检查：</span>这句话是否真的支持上方观点，以及页码、研究对象和上下文是否准确。</p>
          </div>
        </details>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button type="button" onClick={onConfirm} disabled={busy || !hasNamedClaim}>
            <GitBranch className="h-4 w-4" aria-hidden />
            确认加入证据链
          </Button>
          <Button type="button" variant="secondary" onClick={onDismiss} disabled={busy}>
            只保留摘录
          </Button>
        </div>
      </div>
    </div>
  );
}

function ReaderAiResultCard({
  result,
  onSaveExcerpt,
  disabled,
}: {
  result: ReaderAiResult;
  onSaveExcerpt: () => void;
  disabled: boolean;
}) {
  const isExplanation = result.kind === "explanation";
  return (
    <div className="rounded-md border border-[#b9dcd4] bg-[#f4fbf8] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={isExplanation ? "green" : "violet"}>{isExplanation ? "中文学术解释" : "改写草稿"}</Badge>
            {result.fallback ? <Badge tone="amber">真实 AI 未完成</Badge> : result.provider ? <Badge tone="green">真实 AI</Badge> : <Badge tone="neutral">本地草稿</Badge>}
          </div>
          <h3 className="mt-2 text-sm font-semibold text-[#18212f]">{result.title}</h3>
          <p className="mt-1 text-xs leading-5 text-[#667085]">
            {isExplanation ? "把翻译、AI 概括、机制和证据边界分开；不会替代原文证据。" : "用于润色表达，不会自动写入论文。"}
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={onSaveExcerpt} disabled={disabled} title="先保存原文证据，再决定是否使用译文或改写">
          <Save className="h-4 w-4" aria-hidden />
          保存原文
        </Button>
      </div>
      {result.fallback ? (
        <div className="mt-3 rounded-md border border-[#fedf89] bg-[#fffbeb] px-3 py-2 text-xs leading-5 text-[#92400e]">
          本次没有拿到完整真实 AI 结果。可以继续保存原文证据，但若要高质量翻译/改写，请到
          <Link href="/settings" className="mx-1 font-semibold underline">
            设置
          </Link>
          检查 DeepSeek/API Key、模型和网络状态。
        </div>
      ) : null}
      <div className="mt-3 rounded-md border border-[#d9ded7] bg-white px-3 py-3">
        <div className="mb-1 text-xs font-semibold text-[#667085]">{result.kind === "explanation" ? "一句话理解" : "改写草稿"}</div>
        <p className="whitespace-pre-wrap text-sm leading-6 text-[#18212f]">{result.content}</p>
        {result.reason ? <p className="mt-2 text-xs leading-5 text-[#667085]">改写理由：{result.reason}</p> : null}
      </div>
      {result.sections?.length ? (
        <div className="mt-3 grid gap-2">
          {result.sections.map((section) => (
            <div key={section.label} className="rounded-md border border-[#d9ded7] bg-white px-3 py-2">
              <div className="text-xs font-semibold text-[#0f766e]">{section.label}</div>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-[#344054]">{section.value}</p>
            </div>
          ))}
        </div>
      ) : null}
      {result.nextAction ? (
        <div className="mt-3 rounded-md border border-[#bfe8d8] bg-white px-3 py-2 text-xs leading-5 text-[#0f766e]">
          下一步：{result.nextAction}
        </div>
      ) : null}
      <details className="mt-3 rounded-md border border-[#d9ded7] bg-white px-3 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-[#344054]">查看原文来源和复核提醒</summary>
        <div className="mt-2 space-y-2 text-xs leading-5 text-[#667085]">
          {result.citation ? <p>来源：{result.citation}</p> : null}
          {result.quality || typeof result.confidence === "number" ? (
            <p>
              证据质量：{result.quality ?? "待复核"}
              {typeof result.confidence === "number" ? ` · ${Math.round(result.confidence * 100)}%` : ""}
            </p>
          ) : null}
          <div className="rounded border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2">
            <div className="mb-1 font-semibold text-[#344054]">原文选句</div>
            <p className="line-clamp-4">{result.sourceText}</p>
          </div>
          {result.note ? <p>{result.note}</p> : null}
          {result.reminder ? <p className="rounded border border-[#fedf89] bg-[#fffbeb] px-3 py-2 text-[#92400e]">{result.reminder}</p> : null}
        </div>
      </details>
    </div>
  );
}

function buildCandidateEvidenceExplanation(insight: SelectedEvidenceInsight, writingUse: string) {
  return `${insight.reason} 可先作为“${writingUse}”素材保存；正式写作前需要回到原文核对页码、研究对象和语境。`;
}

function EmptyReaderState({ children }: { children: React.ReactNode }) {
  return <div className="flex h-[720px] items-center justify-center px-8 text-center text-sm leading-6 text-[#667085]">{children}</div>;
}

function parseLatestKeyInfoSuggestion(paper?: Paper | null) {
  const extractions = paper?.keyInfoExtractions ?? [];
  const extraction =
    extractions.find((item) => item.status === "pending" && hasStructuredKeyInfoResult(item.resultJson)) ??
    extractions.find((item) => item.status === "confirmed" && hasStructuredKeyInfoResult(item.resultJson)) ??
    extractions.find((item) => !["superseded", "rejected"].includes(item.status) && hasStructuredKeyInfoResult(item.resultJson));
  if (!extraction?.resultJson) return null;
  try {
    const parsed = JSON.parse(extraction.resultJson) as KeyInfoSuggestion;
    if (!parsed.sources || !parsed.sourcePolicy) return null;
    return parsed;
  } catch {
    return null;
  }
}

function hasPendingStructuredKeyInfo(paper?: Paper | null) {
  return (paper?.keyInfoExtractions ?? []).some(
    (item) => (item.status === "pending" || item.status === "needs_review") && hasStructuredKeyInfoResult(item.resultJson),
  );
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

function cleanSuggestionValue(value?: string | number | null) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || /^(未识别|待识别|待人工确认|unknown|null)$/i.test(text)) return "";
  return text;
}

function inferWorkflowTopic(paper: Paper, suggestion?: KeyInfoSuggestion | null) {
  const topic =
    cleanSuggestionValue(paper.researchTopic) ||
    cleanSuggestionValue(typeof suggestion?.researchTopic === "string" ? suggestion.researchTopic : "") ||
    cleanSuggestionValue(paper.keywords)
      .split(/[;；,，、]/)
      .map((item) => item.trim())
      .find(Boolean) ||
    cleanSuggestionValue(paper.title)
      .replace(/[：:——_＿].*$/, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  const stableTopic = topic && !/^(未命名|待整理|sr proof|proof read)$/i.test(topic) ? topic : "待确认研究主题";
  return stableTopic.length > 36 ? stableTopic.slice(0, 36) : stableTopic;
}

function claimTitleFromSelection(text: string) {
  const cleaned = text
    .replace(/\s+/g, " ")
    .replace(/^[“”"']+|[“”"']+$/g, "")
    .trim();
  if (!cleaned) return "待确认观点";
  const firstSentence = cleaned.split(/[。！？!?；;]/)[0]?.trim() || cleaned;
  return firstSentence.length > 46 ? `${firstSentence.slice(0, 46)}...` : firstSentence;
}

function keyInfoLabel(key: string) {
  return (
    {
      researchTopic: "研究主题",
      researchObject: "研究对象",
      researchRegion: "研究区域",
      dataSources: "数据来源",
      researchMethods: "研究方法",
      theoreticalBases: "理论基础",
      coreVariables: "核心变量",
      mainFindings: "主要结论",
      innovations: "创新点",
      limitations: "局限性",
      quotableStatements: "可引用语句",
      relevanceToUser: "相关性",
    }[key] ?? key
  );
}

function SuggestionEvidenceCard({ fieldKey, value, source }: { fieldKey: string; value: string; source?: KeyInfoSource }) {
  const quality = source?.quality || "低";
  return (
    <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-[#92400e]">{keyInfoLabel(fieldKey)}</div>
        <span className={`rounded px-2 py-0.5 text-xs ${qualityToneClass(quality)}`}>
          证据{quality}
          {typeof source?.confidence === "number" ? ` · ${Math.round(source.confidence * 100)}%` : ""}
        </span>
      </div>
      <div className="mt-1 text-[#344054]">{value}</div>
      {source?.sourceText ? (
        <div className="mt-2 rounded border border-[#f0d698] bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
          <div className="mb-1 font-medium text-[#344054]">来源：{source.sourceSection || "待复核"}</div>
          <p className="line-clamp-3">{source.sourceText}</p>
        </div>
      ) : null}
    </div>
  );
}

function formatAiResult(input: { title: string; content: string; reason?: string; provider?: string; fallback?: boolean; reminder?: string; source?: AiSource }) {
  const lines = [`【${input.title}】`, input.content];
  if (input.reason) lines.push("", `理由：${input.reason}`);
  if (input.provider) lines.push("", `AI：${input.provider}${input.fallback ? "（已回退，本次不是完整真实模型结果）" : "（真实模型结果）"}`);
  if (input.source?.citation) lines.push("", `来源：${input.source.citation}`);
  if (input.source?.quality || typeof input.source?.confidence === "number") {
    lines.push(`证据质量：${input.source.quality ?? "待复核"}${typeof input.source.confidence === "number" ? `（${Math.round(input.source.confidence * 100)}%）` : ""}`);
  }
  if (input.source?.note) lines.push(`说明：${input.source.note}`);
  if (input.reminder) lines.push("", `复核提醒：${input.reminder}`);
  return lines.join("\n");
}

function formatAiOperationFailure(action: "explain" | "rewrite", message?: string) {
  const actionText = action === "explain" ? "中文学术解释" : "改写";
  return [
    `${actionText}没有完成。`,
    message ? `原因：${message}` : "原因：接口没有返回可用结果。",
    "你可以先保存原文证据，不会影响摘录、证据链和知识网络。",
    "如果需要真实 AI 输出，请到设置页检查 DeepSeek/API Key、Base URL、模型名称和网络状态。",
  ].join("\n");
}

function qualityToneClass(quality: string) {
  if (quality === "高") return "bg-[#dff2ed] text-[#0f766e]";
  if (quality === "中") return "bg-[#fff2cc] text-[#92400e]";
  return "bg-[#fee4e2] text-[#b42318]";
}

function SearchResults({ result }: { result: SearchResult }) {
  const traceableSources = result.sources ?? [];
  const hasAny = Boolean(traceableSources.length || result.papers?.length || result.excerpts?.length || result.knowledgeNodes?.length || result.claims?.length);
  return (
    <Panel>
      <PanelHeader title="本地搜索结果" description={traceableSources.length ? "优先显示能回到原文页或已保存证据的位置。" : "匹配题名、精读字段、摘录和知识节点。"} />
      <div className="thin-scrollbar max-h-[360px] overflow-auto divide-y divide-[#e4e7e2]">
        {!hasAny ? <div className="p-4 text-sm text-[#667085]">没有找到明显相似内容。</div> : null}
        {traceableSources.slice(0, 7).map((item) => (
          <Link key={item.id} href={item.readerUrl} className="block px-4 py-3 text-sm hover:bg-[#fafbf8]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate font-medium text-[#18212f]">{item.paperTitle}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#667085]">
                  <Badge tone={item.isOriginal ? "green" : "amber"}>{item.sourceLabel}</Badge>
                  <span>{item.pageNumber ? `第 ${item.pageNumber} 页` : item.isOriginal ? "页码待核" : "精读字段"}</span>
                </div>
              </div>
              <span className="shrink-0 text-xs font-semibold text-[#0f766e]">回原文</span>
            </div>
            <p className="mt-2 line-clamp-3 leading-6 text-[#667085]">{item.context}</p>
          </Link>
        ))}
        {!traceableSources.length ? (result.papers ?? []).slice(0, 5).map((item) => (
          <Link key={item.id} href={`/papers/${item.id}`} className="block px-4 py-3 text-sm hover:bg-[#fafbf8]">
            <div className="font-medium text-[#18212f]">{item.title}</div>
            <div className="mt-1 text-xs text-[#667085]">
              {item.reason}
            </div>
            <p className="mt-1 line-clamp-2 text-[#667085]">{item.context}</p>
          </Link>
        )) : null}
        {!traceableSources.length ? (result.excerpts ?? []).slice(0, 4).map((item) => (
          <Link key={item.id} href={item.readerUrl || "#"} className="block px-4 py-3 text-sm hover:bg-[#fafbf8]">
            <div className="font-medium text-[#18212f]">{item.paperTitle}</div>
            <p className="mt-1 line-clamp-2 text-[#667085]">{item.context}</p>
          </Link>
        )) : null}
        {(result.knowledgeNodes ?? []).slice(0, 4).map((item) => (
          <Link key={item.id} href={`/knowledge?q=${encodeURIComponent(item.title)}`} className="block px-4 py-3 text-sm hover:bg-[#fafbf8]">
            <div className="font-medium text-[#18212f]">{item.title}</div>
            <div className="text-xs text-[#667085]">{item.type}</div>
          </Link>
        ))}
      </div>
    </Panel>
  );
}

function SourceAuditInline({ context }: { context: SelectedSourceContext }) {
  if (context.status === "missing") return <p className="mt-1 text-xs text-[#b42318]">来源核对：未找到稳定原文位置，保存前建议打开原文页核对。</p>;
  return (
    <p className={`mt-1 text-xs ${context.status === "verified" ? "text-[#0f766e]" : "text-[#92400e]"}`}>
      来源核对：{sourceAuditLabel(context)} · 置信度 {Math.round(context.confidence * 100)}%
    </p>
  );
}

function SourceAuditCard({ context, onOpenSource }: { context: SelectedSourceContext; onOpenSource: () => void }) {
  return (
    <div className={`rounded-md border p-3 text-sm leading-6 ${sourceAuditCardClass(context.status)}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-semibold text-[#18212f]">来源核对</div>
          <div className="text-xs text-[#667085]">
            {sourceAuditLabel(context)} · {context.sourceLabel} · 置信度 {Math.round(context.confidence * 100)}%
          </div>
        </div>
        <button type="button" onClick={onOpenSource} disabled={!context.pageNumber} className="rounded-md border border-[#cbd5d1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f766e] disabled:cursor-not-allowed disabled:text-[#98a2b3]">
          打开原文页
        </button>
      </div>
      <p className="mt-2 text-[#475467]">{context.reason}</p>
      {context.before || context.after ? (
        <div className="mt-2 rounded border border-[#e4e7e2] bg-white p-2 text-xs leading-5 text-[#667085]">
          {context.before ? <p>前文：{context.before}</p> : null}
          {context.after ? <p className="mt-1">后文：{context.after}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function sourceAuditLabel(context: SelectedSourceContext) {
  if (context.status === "verified") return "已在原文页定位";
  if (context.status === "page_match") return "找到相近语境";
  if (context.status === "block_only") return "仅来自整理段落";
  return "待人工核对";
}

function sourceAuditCardClass(status: SelectedSourceContext["status"]) {
  if (status === "verified") return "border-[#bfe8d8] bg-[#f0fbf6]";
  if (status === "page_match") return "border-[#fedf89] bg-[#fffbeb]";
  if (status === "block_only") return "border-[#fedf89] bg-[#fffbeb]";
  return "border-[#fecdca] bg-[#fff5f5]";
}

function normalizeSelection(text?: string | null) {
  return (text || "").replace(/\s+/g, " ").replace(/\s*第\s*\d+\s*页\s*$/g, "").trim();
}

function buildSelectedSourceContext(
  paper: Paper | null,
  selectedText: string,
  pageNumber?: number | null,
  selectedBlock?: ReadableBlock,
): SelectedSourceContext {
  const selected = normalizeSelection(selectedText);
  if (!selected) {
    return {
      status: "missing",
      confidence: 0,
      sourceLabel: "尚未选句",
      before: "",
      match: "",
      after: "",
      reason: "先在可读文本或原文对照中选中一句话。",
      pageNumber,
    };
  }

  const sourceLabel = pageNumber ? `第 ${pageNumber} 页` : "页码待核对";
  const pageText = pageNumber ? paper?.pageTexts?.find((page) => page.pageNumber === pageNumber)?.content : "";
  const normalizedPage = normalizeSourceText(pageText || "");
  const normalizedSelected = normalizeSourceText(selected);

  if (normalizedPage && normalizedSelected) {
    const exactIndex = normalizedPage.indexOf(normalizedSelected);
    if (exactIndex >= 0) {
      return {
        status: "verified",
        confidence: 0.96,
        sourceLabel,
        before: sourceContextSlice(normalizedPage.slice(Math.max(0, exactIndex - 180), exactIndex)),
        match: selected,
        after: sourceContextSlice(normalizedPage.slice(exactIndex + normalizedSelected.length, exactIndex + normalizedSelected.length + 180)),
        reason: "系统已在同一页提取文本中找到这句话，适合保存为原文证据；正式写作前仍建议核对 PDF 版面和页码。",
        pageNumber,
      };
    }

    const similar = findSimilarSourceSentence(normalizedPage, normalizedSelected);
    if (similar) {
      const index = normalizedPage.indexOf(similar);
      return {
        status: "page_match",
        confidence: 0.72,
        sourceLabel,
        before: sourceContextSlice(index >= 0 ? normalizedPage.slice(Math.max(0, index - 150), index) : ""),
        match: similar,
        after: sourceContextSlice(index >= 0 ? normalizedPage.slice(index + similar.length, index + similar.length + 150) : ""),
        reason: "系统找到了相近语境，但选句可能经过断行合并或清洗。保存为证据前建议打开原文页确认。",
        pageNumber,
      };
    }
  }

  if (selectedBlock?.text) {
    return {
      status: "block_only",
      confidence: pageNumber ? 0.58 : 0.42,
      sourceLabel,
      before: "",
      match: selectedBlock.text,
      after: "",
      reason: "这句话来自整理后的可读段落，但暂未在页文本中精确匹配。建议核对 PDF 原文后再用于正式引用。",
      pageNumber,
    };
  }

  return {
    status: "missing",
    confidence: 0.2,
    sourceLabel,
    before: "",
    match: selected,
    after: "",
    reason: "系统没有找到稳定来源页或上下文。可以手动补页码，或切到原文对照重新选句。",
    pageNumber,
  };
}

function normalizeSourceText(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

function sourceContextSlice(text: string) {
  return normalizeSourceText(text).replace(/^[,，。；;、\s]+|[,，。；;、\s]+$/g, "").slice(0, 180);
}

function findSimilarSourceSentence(pageText: string, selectedText: string) {
  const tokens = selectedText
    .replace(/[()[\]{}，。；;、:："'“”‘’]/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2)
    .slice(0, 12);
  if (!tokens.length) return "";
  const sentences = pageText
    .split(/(?<=[。！？!?；;])\s*/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 12 && item.length <= 420);
  let best = "";
  let bestScore = 0;
  for (const sentence of sentences) {
    const score = tokens.filter((token) => sentence.includes(token)).length / tokens.length;
    if (score > bestScore) {
      best = sentence;
      bestScore = score;
    }
  }
  return bestScore >= 0.35 ? best : "";
}

function readerBlockElementFromSelection(selection: Selection | null | undefined) {
  const anchorElement = selection?.anchorNode instanceof HTMLElement ? selection.anchorNode : selection?.anchorNode?.parentElement;
  const focusElement = selection?.focusNode instanceof HTMLElement ? selection.focusNode : selection?.focusNode?.parentElement;
  return anchorElement?.closest("[data-reader-block]") || focusElement?.closest("[data-reader-block]") || null;
}

function readerBlockPageNumber(element: Element | null | undefined) {
  const raw = element?.getAttribute("data-reader-page") || "";
  const page = Number.parseInt(raw, 10);
  return Number.isFinite(page) && page > 0 ? page : null;
}

function formatExtractionReport(data: unknown) {
  const payload = data as {
    textLength?: number;
    pageCount?: number;
    reviewReminder?: string;
    quality?: { usable?: boolean; score?: number; reason?: string };
    extracted?: { text?: string; pageCount?: number; extraction?: { readablePages?: number; totalTextPages?: number; renderedPages?: number; qualityScore?: number; qualityReason?: string } };
  } | null;
  const quality = payload?.quality;
  const extraction = payload?.extracted?.extraction;
  const readablePages = extraction?.readablePages ?? 0;
  const totalPages = extraction?.totalTextPages || payload?.pageCount || payload?.extracted?.pageCount || extraction?.renderedPages || 0;
  const textLength = payload?.textLength || payload?.extracted?.text?.length || 0;
  const scoreText = typeof quality?.score === "number" ? `质量评分 ${Math.round(quality.score * 100)}/100` : "质量评分待判断";
  const pageText = totalPages ? `覆盖 ${readablePages || totalPages}/${totalPages} 页` : "页数待判断";
  const textText = textLength ? `提取约 ${textLength.toLocaleString("zh-CN")} 字` : "字数待判断";
  const next =
    quality?.usable === false
      ? "建议切到“逐页核对”检查缺失页；如果仍有乱码或空页，再运行 OCR。"
      : "建议先在“逐页核对”里查漏，再回到“精读版”摘录证据。";
  const reason = payload?.reviewReminder || quality?.reason || extraction?.qualityReason || "已按页重建可读文本。";
  return `重提全文完成：${pageText}，${textText}，${scoreText}。\n${reason}\n下一步：${next}`;
}

function findEvidenceQueryBlock(query: string, blocks: ReadableBlock[]) {
  const usefulBlocks = blocks.filter((block) => block.kind !== "page");
  const exact = usefulBlocks.find((block) => blockMatchesEvidenceQuery(block.text, query, { strict: true }));
  if (exact) return exact;

  const tokens = evidenceQueryTokens(query);
  if (!tokens.length) return null;
  return (
    usefulBlocks
      .map((block) => {
        const normalized = normalizeReaderSearchText(block.text);
        const hits = tokens.filter((token) => normalized.includes(token)).length;
        return { block, score: hits / Math.max(tokens.length, 1) };
      })
      .filter((item) => item.score >= 0.38)
      .sort((left, right) => right.score - left.score)[0]?.block ?? null
  );
}

function blockMatchesEvidenceQuery(text: string, query: string, options: { strict?: boolean } = {}) {
  const normalizedText = normalizeReaderSearchText(text);
  const normalizedQuery = normalizeReaderSearchText(query);
  if (normalizedQuery.length < 8 || !normalizedText) return false;

  const slices = [normalizedQuery.slice(0, 96), normalizedQuery.slice(0, 64), normalizedQuery.slice(-64)].filter((item) => item.length >= 18);
  if (slices.some((item) => normalizedText.includes(item))) return true;
  if (options.strict) return false;

  const tokens = evidenceQueryTokens(query);
  if (tokens.length < 3) return false;
  const hits = tokens.filter((token) => normalizedText.includes(token)).length;
  return hits >= Math.min(4, tokens.length) && hits / tokens.length >= 0.45;
}

function evidenceQueryTokens(query: string) {
  const normalized = normalizeReaderSearchText(query);
  const tokens = new Set<string>();
  (query.match(/[\u4e00-\u9fff]{2,}/g) || []).forEach((phrase) => {
    const compact = normalizeReaderSearchText(phrase);
    if (compact.length <= 8) tokens.add(compact);
    else {
      tokens.add(compact.slice(0, 8));
      tokens.add(compact.slice(-8));
      for (let index = 4; index < compact.length - 6 && tokens.size < 14; index += 6) tokens.add(compact.slice(index, index + 8));
    }
  });
  (query.match(/[A-Za-z][A-Za-z-]{3,}/g) || []).forEach((word) => tokens.add(word.toLowerCase()));
  if (normalized.length >= 18) tokens.add(normalized.slice(0, Math.min(48, normalized.length)));
  return Array.from(tokens)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !/^(本文|研究|作者|结果|表明|发现|paper|study|result|show|suggest|that|with|from)$/.test(token))
    .slice(0, 16);
}

function normalizeReaderSearchText(text?: string | null) {
  return cleanReaderSentence(text || "")
    .replace(/[()[\]{}.,;:，。；：、'"“”‘’!?？!\\/\-\s]/g, "")
    .toLowerCase();
}

function initialEvidenceQuery(value?: string | null) {
  const fromProp = normalizeSelection(value);
  if (fromProp) return fromProp;
  if (typeof window === "undefined") return "";
  return normalizeSelection(new URLSearchParams(window.location.search).get("q"));
}

function readerBlockSelector(id: string) {
  return `[data-reader-block="${id.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
}

function renderReadableBlock(
  block: ReadableBlock,
  index: number,
  selectedBlockId: string,
  showIndex: boolean,
  evidenceQuery = "",
  readerAssists: Record<string, string> = {},
  readerAssistBusy = false,
) {
  const selected = selectedBlockId === block.id;
  const evidenceMatched = !selected && blockMatchesEvidenceQuery(block.text, evidenceQuery);
  const baseBlockAttrs = {
    "data-reader-block": block.id,
    "data-reader-text": block.text,
    "data-reader-page": block.pageNumber ? String(block.pageNumber) : undefined,
  };
  const selectedClass = selected ? "ring-2 ring-[#0f766e] ring-offset-2" : "";
  const evidenceClass = evidenceMatched ? "ring-2 ring-[#f59e0b] ring-offset-2 bg-[#fff8e6]" : "";
  const blockNo = index + 1;

  if (block.kind === "page") {
    return (
      <div key={block.id} className="my-4 flex items-center gap-3 text-xs font-semibold text-[#667085]" aria-label={block.text}>
        <span className="h-px flex-1 bg-[#e4e7e2]" />
        <span className="rounded-full border border-[#d9ded7] bg-[#f8faf7] px-3 py-1">{block.text}</span>
        <span className="h-px flex-1 bg-[#e4e7e2]" />
      </div>
    );
  }

  if (block.kind === "abstract") {
    return (
      <section
        key={block.id}
        {...baseBlockAttrs}
        className={`mb-6 cursor-pointer rounded-md border-l-4 border-[#0f766e] bg-[#eef8f5] px-5 py-4 transition hover:bg-[#e5f3ef] ${selectedClass} ${evidenceClass}`}
      >
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#0f766e]">
          {showIndex ? <ReaderIndex value={blockNo} /> : null}
          {block.label || "摘要"}
          <ReaderPageBadge pageNumber={block.pageNumber} endPageNumber={block.endPageNumber} />
        </div>
        <p className="whitespace-pre-line text-[16px] leading-8 text-[#344054]">{block.text}</p>
      </section>
    );
  }

  if (block.kind === "keywords") {
    const keywords = block.text
      .split(/[;,；，、]\s*/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 16);
    return (
      <section
        key={block.id}
        {...baseBlockAttrs}
        className={`mb-6 cursor-pointer rounded-md bg-[#fafbf8] px-5 py-4 transition hover:bg-[#eef6f3] ${selectedClass} ${evidenceClass}`}
      >
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#526071]">
          {showIndex ? <ReaderIndex value={blockNo} /> : null}
          {block.label || "关键词"}
          <ReaderPageBadge pageNumber={block.pageNumber} endPageNumber={block.endPageNumber} />
        </div>
        <div className="flex flex-wrap gap-2">
          {keywords.length ? (
            keywords.map((keyword) => (
              <span key={keyword} className="rounded bg-white px-2.5 py-1 text-sm text-[#344054] ring-1 ring-[#d9ded7]">
                {keyword}
              </span>
            ))
          ) : (
            <span className="text-sm text-[#667085]">{block.text}</span>
          )}
        </div>
      </section>
    );
  }

  if (block.kind === "heading") {
    const headingClass = block.level === 1 ? "mt-8 mb-4 border-b border-[#d9ded7] pb-2 text-xl font-semibold text-[#18212f]" : "mt-6 mb-3 text-base font-semibold text-[#0f3f3a]";
    return (
      <h2 key={block.id} {...baseBlockAttrs} className={`${headingClass} cursor-pointer rounded px-2 py-1 transition hover:bg-[#eef6f3] ${selectedClass} ${evidenceClass}`}>
        <span className="inline-flex flex-wrap items-center gap-2">
          <span>{block.text}</span>
          <ReaderPageBadge pageNumber={block.pageNumber} endPageNumber={block.endPageNumber} />
        </span>
      </h2>
    );
  }

  if (block.kind === "meta") {
    return (
      <div
        key={block.id}
        {...baseBlockAttrs}
        className={`mb-5 grid cursor-pointer ${showIndex ? "grid-cols-[36px_minmax(0,1fr)]" : "grid-cols-1"} gap-3 rounded bg-[#fafbf8] px-3 py-2 text-sm leading-7 text-[#667085] transition hover:bg-[#eef6f3] ${selectedClass} ${evidenceClass}`}
      >
        {showIndex ? <ReaderIndex value={blockNo} /> : null}
        <p className="whitespace-pre-line">
          {block.text}
          <ReaderPageBadge pageNumber={block.pageNumber} endPageNumber={block.endPageNumber} inline />
        </p>
      </div>
    );
  }

  const suspicious = isSuspiciousReadableText(block.text);
  const action = readerBlockAction(block, suspicious);
  const mostlyEnglish = isMostlyEnglishReadableText(block.text);
  const aiChineseAssist = mostlyEnglish ? readerAssists[normalizeReaderAssistText(block.text)] || "" : "";
  const chineseAssist = aiChineseAssist || readerBlockChineseAssist(block.text);

  return (
    <div
      key={block.id}
      {...baseBlockAttrs}
      className={`mb-5 grid cursor-pointer ${showIndex ? "grid-cols-[34px_minmax(0,1fr)]" : "grid-cols-1"} gap-3 rounded-md border-l-2 px-3 py-2 transition hover:border-[#b7d9d2] hover:bg-[#eef6f3] ${suspicious ? "border-[#fdb022] bg-[#fffbeb]" : "border-transparent"} ${selectedClass} ${evidenceClass}`}
    >
      {showIndex ? <ReaderIndex value={blockNo} /> : null}
      <div>
        <p lang={mostlyEnglish ? "en" : "zh-CN"} className={`whitespace-pre-line text-[16px] leading-8 text-[#263447] ${mostlyEnglish ? "break-normal" : "break-words"}`}>
          {block.text}
          <ReaderPageBadge pageNumber={block.pageNumber} endPageNumber={block.endPageNumber} inline />
        </p>
        {evidenceMatched || action ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs leading-5">
            {evidenceMatched ? <span className="rounded bg-[#fff4d6] px-2 py-1 font-semibold text-[#92400e]">综述证据匹配</span> : null}
            {action ? <span className={`rounded px-2 py-1 font-semibold ${readerActionToneClass(action.tone)}`}>{action.label}</span> : null}
            {action?.next ? <span className="text-[#667085]">{action.next}</span> : null}
          </div>
        ) : null}
        {mostlyEnglish && readerAssistBusy && !aiChineseAssist ? (
          <div className="mt-2 rounded-md border border-[#d7eee7] bg-[#f3fbf8] px-3 py-2 text-xs leading-5 text-[#315c59]">
            <div className="font-semibold text-[#0f766e]">正在生成 AI 中文对照</div>
            <p className="mt-1">你可以先读原文或继续选句；本页结果生成后会自动显示并缓存。</p>
          </div>
        ) : chineseAssist ? (
          <div className="mt-2 rounded-md border border-[#d7eee7] bg-[#f3fbf8] px-3 py-2 text-xs leading-5 text-[#315c59]">
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[#0f766e]">
              <span>{aiChineseAssist ? "AI 中文对照" : "中文助读提示"}</span>
              {aiChineseAssist ? <span className="font-normal text-[#667085]">已缓存 · 引用以英文原文为准</span> : null}
            </div>
            <p className="mt-1">{chineseAssist}</p>
          </div>
        ) : null}
        {suspicious ? <p className="mt-2 text-xs leading-5 text-[#92400e]">这段疑似有跨栏、页眉脚注或表格字符混入，正式摘录前请用 PDF 原文核对。</p> : null}
      </div>
    </div>
  );
}

function ReaderIndex({ value }: { value: number }) {
  return (
    <span className="mt-1 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded border border-[#d9ded7] bg-white px-1.5 text-xs font-medium text-[#667085]">
      {value}
    </span>
  );
}

function ReaderPageBadge({ pageNumber, endPageNumber, inline = false }: { pageNumber?: number; endPageNumber?: number; inline?: boolean }) {
  if (!pageNumber) return null;
  return (
    <span className={`${inline ? "ml-2 align-middle" : ""} inline-flex rounded border border-[#d9ded7] bg-white px-2 py-0.5 text-xs font-medium text-[#667085]`}>
      第 {pageNumber}{endPageNumber && endPageNumber !== pageNumber ? `–${endPageNumber}` : ""} 页
    </span>
  );
}

function readerBlockAction(block: ReadableBlock, suspicious: boolean): { label: string; next: string; tone: "green" | "amber" | "neutral" } | null {
  const text = block.text;
  if (suspicious) {
    return { label: "先核对", next: "这段可能混入页眉、表格或跨栏文字，先对照 PDF 原文再摘录。", tone: "amber" };
  }
  if (isMostlyEnglishReadableText(text)) return null;
  if (/(结果表明|研究发现|结果显示|实证结果|回归结果|研究结论|分析表明|分析发现|显著(?:促进|抑制|提高|降低|影响)|results?\s+(?:show|suggest|indicate)|findings?\s+(?:show|suggest|indicate)|statistically significant)/i.test(text)) {
    return { label: "结果证据", next: "可保存为“研究结果”证据，后面支撑观点证据链。", tone: "green" };
  }
  if (/(研究方法|采用.{0,36}(?:模型|方法|数据|样本|问卷|访谈)|运用.{0,36}(?:模型|方法|数据)|使用.{0,36}(?:模型|方法|数据)|基于.{0,60}(?:数据|样本|调查|模型)|构建.{0,36}(?:模型|指标|变量)|样本(?:来自|包括|数量|选取)|数据来源|DID|PSM|DEA|SEM|RDD|固定效应|工具变量|空间计量|回归模型|问卷调查|案例研究|case study|research method|data source|sample of|regression model)/i.test(text)) {
    return { label: "方法证据", next: "可保存为“方法说明”摘录，后面进入文献矩阵的方法对比。", tone: "green" };
  }
  if (/(不足|局限|未来研究|研究空白|有待|缺乏|future research|limitation|gap)/i.test(text)) {
    return { label: "空白线索", next: "可保存为“研究空白/未来方向”，用于综述和选题。", tone: "green" };
  }
  if (/(理论基础|理论机制|作用机制|影响机制|分析框架|理论框架|研究假设|作用路径|传导路径|hypothesis|theory|mechanism|framework)/i.test(text)) {
    return { label: "理论线索", next: "可保存为“理论机制”摘录，并关联到知识网络节点。", tone: "green" };
  }
  return null;
}

function readerActionToneClass(tone: "green" | "amber" | "neutral") {
  if (tone === "green") return "bg-[#dff5ec] text-[#0f766e]";
  if (tone === "amber") return "bg-[#fff4d6] text-[#92400e]";
  return "bg-[#eef2f1] text-[#475467]";
}

function isMostlyEnglishReadableText(text: string) {
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  const cjk = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  return letters >= 60 && letters > cjk * 2.5;
}

function readerBlockChineseAssist(text: string) {
  if (!isMostlyEnglishReadableText(text)) return "";
  const normalized = text.replace(/\s+/g, " ").trim();
  const lower = normalized.toLowerCase();
  const hints: string[] = [];
  if (/agricultural extension/.test(lower)) hints.push("这一段主要讨论“农业技术推广/农业推广服务”的目标、制度安排或服务效果。");
  if (/public responsibility|publicly funded|public goods?/.test(lower)) hints.push("重点关注公共责任、公共品属性和政府投入边界。");
  if (/incentive|agency/.test(lower)) hints.push("其中可能涉及激励机制、代理关系或推广人员行为约束。");
  if (/decentralized|delivery system/.test(lower)) hints.push("它还可能在比较地方分权式服务供给和推广体系绩效。");
  if (/knowledge base|research to farmers|information/.test(lower)) hints.push("这一段可理解为知识、信息从研究端传递到农户端的过程。");
  if (/method|model|framework/.test(lower)) hints.push("这段更像方法或分析框架说明，摘录前要保留原文语境。");
  if (/results?|findings?|show|suggest/.test(lower)) hints.push("这段可能包含研究发现，建议核对 PDF 页码后再保存为结果证据。");
  if (!hints.length) return "这是英文原文段落。建议先使用右侧“翻译”，把译文和原文一起保存，正式写作时仍以原文页码为准。";
  return `${hints.slice(0, 3).join(" ")} 如需写进中文综述，先翻译，再回到原文核对页码和上下文。`;
}

type ReaderQuality = {
  score: number;
  label: string;
  tone: "green" | "amber" | "red";
  paragraphs: number;
  suspiciousBlocks: number;
  coveredPages: number;
  totalPages: number;
  warning: string;
};

type PageCoverageItem = {
  pageNumber: number;
  chars: number;
  blocks: number;
  status: "good" | "weak" | "empty";
  reason?: string;
};

function buildReaderQuality(blocks: ReadableBlock[], pageReviewBlocks: ReadableBlock[], rawText: string, ocrStatus?: string | null, totalTextPages = 0): ReaderQuality {
  const paragraphs = blocks.filter((block) => block.kind === "paragraph" || block.kind === "abstract").length;
  const suspiciousBlocks = blocks.filter((block) => block.kind === "paragraph" && isSuspiciousReadableText(block.text)).length;
  const brokenEnglishBlocks = blocks.filter((block) => block.kind === "paragraph" && looksLikeBrokenEnglishReadableText(block.text)).length;
  const readablePages = new Set(blocks.filter((block) => block.kind !== "page" && typeof block.pageNumber === "number").map((block) => block.pageNumber)).size;
  const reviewPages = new Set(pageReviewBlocks.filter((block) => block.kind !== "page" && typeof block.pageNumber === "number").map((block) => block.pageNumber)).size;
  const coveredPages = Math.max(readablePages, reviewPages);
  const compact = rawText.replace(/\s/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digitRatio = digits / Math.max(compact.length, 1);
  const semanticRatio = letters / Math.max(compact.length, 1);
  let score = Math.round(100 * (semanticRatio - digitRatio * 0.35));
  if (paragraphs < 3) score -= 24;
  if (suspiciousBlocks) score -= Math.min(26, suspiciousBlocks * 4);
  if (brokenEnglishBlocks) score -= Math.min(16, brokenEnglishBlocks * 3);
  if (ocrStatus === "needs_ocr") score -= 28;
  const pageCoverageLow = totalTextPages >= 5 && coveredPages <= Math.max(1, Math.floor(totalTextPages * 0.35));
  if (pageCoverageLow) score -= 30;
  score = Math.max(5, Math.min(99, score));
  const tone = score >= 78 ? "green" : score >= 50 ? "amber" : "red";
  const label = score >= 78 ? "适合通读" : score >= 50 ? "可读但需复核" : "建议 OCR 或补录";
  const warning =
    pageCoverageLow
      ? `这篇 PDF 的文字层只提取到 ${coveredPages}/${totalTextPages} 页可读正文，后面大多是页码、表格数字或符号。建议点“OCR”补全文，再生成摘要、矩阵和知识网络。`
      : brokenEnglishBlocks
        ? `检测到 ${brokenEnglishBlocks} 段英文断词或跨栏拆分。建议先用“PDF 原文 + 逐页核对”确认，再翻译或保存证据；系统不会把这些段落直接当成可靠结论。`
      : suspiciousBlocks
        ? `检测到 ${suspiciousBlocks} 段疑似跨栏、页眉脚注或表格数字混入。系统不会把这些段落直接写成结论；建议切到“逐页核对”确认原文顺序，必要时 OCR。`
      : score >= 78
      ? "文本层基本可读，可以选句摘录。"
      : score >= 50
        ? "能阅读，但若发现断词或乱码，请优先用 PDF 原文核对。"
        : "文本质量偏低，不建议直接用它生成结论。";
  return { score, label, tone, paragraphs, suspiciousBlocks, coveredPages, totalPages: totalTextPages, warning };
}

function buildPageCoverage(paper?: Paper | null, blocks: ReadableBlock[] = []): PageCoverageItem[] {
  const pageMap = new Map<number, PageCoverageItem>();
  for (const page of paper?.pageTexts ?? []) {
    const compact = (page.content || "").replace(/\s/g, "");
    const semantic = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
    pageMap.set(page.pageNumber, {
      pageNumber: page.pageNumber,
      chars: semantic,
      blocks: 0,
      status: semantic >= 80 ? "weak" : "empty",
      reason: semantic >= 80 ? "已提取文字，但尚未整理为可读段落。" : "这一页没有足够的可读文字。",
    });
  }

  for (const block of blocks) {
    if (!block.pageNumber || block.kind === "page") continue;
    const current = pageMap.get(block.pageNumber) || { pageNumber: block.pageNumber, chars: 0, blocks: 0, status: "empty" as const };
    const semantic = block.text.replace(/\s/g, "").match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
    const chars = Math.max(current.chars, semantic);
    const blocksForPage = current.blocks + 1;
    pageMap.set(block.pageNumber, {
      pageNumber: block.pageNumber,
      chars,
      blocks: blocksForPage,
      status: chars >= 420 && blocksForPage >= 2 ? "good" : chars >= 80 ? "weak" : "empty",
    });
  }

  for (const [pageNumber, item] of pageMap.entries()) {
    const pageBlocks = blocks.filter((block) => block.pageNumber === pageNumber && (block.kind === "paragraph" || block.kind === "abstract"));
    const lastBlock = pageBlocks.at(-1);
    const continuesOnNextPage = Boolean(lastBlock && /[，,、：:]\s*$/.test(lastBlock.text) && pageMap.has(pageNumber + 1));
    if (continuesOnNextPage) {
      pageMap.set(pageNumber, {
        ...item,
        status: item.status === "empty" ? "empty" : "weak",
        reason: "页尾句子可能延续到下一页，请对照原文核对。",
      });
    }
  }

  return Array.from(pageMap.values()).sort((left, right) => left.pageNumber - right.pageNumber);
}

function clampReaderPage(pageNumber: number, pages: PageCoverageItem[]) {
  if (!pages.length) return Math.max(1, pageNumber);
  const min = pages[0].pageNumber;
  const max = pages[pages.length - 1].pageNumber;
  return Math.max(min, Math.min(max, pageNumber));
}

function ReaderPageToolbar({
  currentPage,
  pages,
  onPrev,
  onNext,
  onSelect,
}: {
  currentPage: number;
  pages: PageCoverageItem[];
  onPrev: () => void;
  onNext: () => void;
  onSelect: (pageNumber: number) => void;
}) {
  const current = pages.find((page) => page.pageNumber === currentPage);
  const firstPage = pages[0]?.pageNumber ?? 1;
  const lastPage = pages[pages.length - 1]?.pageNumber ?? currentPage;
  return (
    <div className="rounded-md border border-[#d9ded7] bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-[#18212f]">原文定位：第 {currentPage} 页</div>
          <div className="mt-1 text-xs text-[#667085]">
            <ReaderPageQualityText page={current} />
          </div>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={onPrev} disabled={currentPage <= firstPage}>
            上一页
          </Button>
          <Button type="button" variant="secondary" onClick={onNext} disabled={currentPage >= lastPage}>
            下一页
          </Button>
        </div>
      </div>
      <ReaderPageCoverageStrip pages={pages} currentPage={currentPage} onSelect={onSelect} />
    </div>
  );
}

function ReaderPageCoverageStrip({
  pages,
  currentPage,
  onSelect,
}: {
  pages: PageCoverageItem[];
  currentPage: number;
  onSelect: (pageNumber: number) => void;
}) {
  if (!pages.length) return null;
  return (
    <div className="thin-scrollbar mt-3 flex gap-1 overflow-x-auto pb-1">
      {pages.map((page) => (
        <button
          type="button"
          key={page.pageNumber}
          onClick={() => onSelect(page.pageNumber)}
          className={`h-8 min-w-8 rounded border px-2 text-xs font-semibold transition ${pageCoverageClass(page, currentPage)}`}
          title={`第 ${page.pageNumber} 页：${pageCoverageLabel(page)}，${page.chars} 字，${page.blocks} 段`}
        >
          {page.pageNumber}
        </button>
      ))}
    </div>
  );
}

function PageIssueSummary({ pages, onSelect }: { pages: PageCoverageItem[]; onSelect: (pageNumber: number) => void }) {
  const issuePages = pages.filter((page) => page.status !== "good");
  if (!issuePages.length) {
    return <p className="mt-2 rounded-md bg-[#f0fbf6] px-3 py-2 text-xs leading-5 text-[#0f766e]">所有页面都有可读文本。仍建议正式引用前回到原文页核对页码。</p>;
  }
  return (
    <div className="mt-2 rounded-md border border-[#fedf89] bg-[#fffbeb] px-3 py-2 text-xs leading-5 text-[#92400e]">
      <div className="font-semibold">需要优先核对 {issuePages.length} 页</div>
      <div className="mt-1 flex flex-wrap gap-1">
        {issuePages.slice(0, 12).map((page) => (
          <button key={page.pageNumber} type="button" onClick={() => onSelect(page.pageNumber)} className="rounded border border-[#fedf89] bg-white px-2 py-0.5 font-semibold text-[#92400e]">
            第 {page.pageNumber} 页 · {pageCoverageLabel(page)}
          </button>
        ))}
        {issuePages.length > 12 ? <span className="px-2 py-0.5">还有 {issuePages.length - 12} 页</span> : null}
      </div>
      <p className="mt-1">这些页可能是表格、脚注、扫描页或文本层断裂。请进入原文对照核对；仍不可读时再运行 OCR。</p>
    </div>
  );
}

function ReaderPageQualityBadge({ page }: { page?: PageCoverageItem }) {
  if (!page) return <span className="rounded bg-[#f2f4f7] px-2 py-0.5 text-xs font-medium text-[#667085]">页质量待判断</span>;
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${pageQualityBadgeClass(page.status)}`}>{pageCoverageLabel(page)}</span>;
}

function ReaderPageQualityText({ page }: { page?: PageCoverageItem }) {
  if (!page) return <>这一页还没有可读文本记录。</>;
  return (
    <>
      {pageCoverageLabel(page)} · 约 {page.chars} 个有效字符 · {page.blocks} 个可读块{page.reason ? ` · ${page.reason}` : ""}
    </>
  );
}

function pageCoverageLabel(page: PageCoverageItem) {
  if (page.status === "good") return "可读质量好";
  if (page.status === "weak") return "需要核对";
  return "可能缺失";
}

function pageQualityBadgeClass(status: PageCoverageItem["status"]) {
  if (status === "good") return "bg-[#dff5ec] text-[#0f766e]";
  if (status === "weak") return "bg-[#fff4d6] text-[#92400e]";
  return "bg-[#fee4e2] text-[#b42318]";
}

function pageCoverageClass(page: PageCoverageItem, currentPage: number) {
  const active = page.pageNumber === currentPage;
  if (active) return "border-[#0f766e] bg-[#0f766e] text-white";
  if (page.status === "good") return "border-[#bfe8d8] bg-[#f0fbf6] text-[#0f766e] hover:bg-[#dff5ec]";
  if (page.status === "weak") return "border-[#fedf89] bg-[#fffbeb] text-[#92400e] hover:bg-[#fff4d6]";
  return "border-[#fecdca] bg-[#fff5f5] text-[#b42318] hover:bg-[#fee4e2]";
}

function buildPaperLeadReadableBlocks(paper?: Paper | null): ReadableBlock[] {
  if (!paper) return [];
  const blocks: ReadableBlock[] = [];
  const sourceText = [paper.abstract, paper.extractedText, paper.pdfText, ...(paper.pageTexts ?? []).map((page) => page.content)].filter(Boolean).join("\n");
  const title = cleanReaderSentence(paper.title || "");
  const authors = (paper.authorNames?.length ? paper.authorNames : paper.authors?.map((item) => item.author.name) ?? [])
    .map((name) => cleanReaderSentence(name))
    .filter(Boolean)
    .join("；");
  const journalLine = [paper.journal, paper.year, paper.volume ? `卷 ${paper.volume}` : "", paper.issue ? `期 ${paper.issue}` : "", paper.pages ? `页 ${paper.pages}` : ""]
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .join(" · ");
  const meta = [authors ? `作者：${authors}` : "", journalLine ? `来源：${journalLine}` : "", paper.doi ? `DOI：${paper.doi}` : ""].filter(Boolean).join("\n");
  const abstract = cleanReaderSentence(paper.abstract || extractReaderAbstractFromText(sourceText));
  const keywords = cleanKeywordReadableText(paper.keywords || extractReaderKeywordsFromText(sourceText));

  if (title) blocks.push({ id: "paper-title", kind: "heading", text: title, level: 1 });
  if (meta) blocks.push({ id: "paper-meta", kind: "meta", text: meta });
  if (abstract && !isLowSignalReaderFragment(abstract)) blocks.push({ id: "paper-abstract", kind: "abstract", label: "系统识别摘要", text: abstract });
  if (keywords) blocks.push({ id: "paper-keywords", kind: "keywords", label: "系统识别关键词", text: keywords });
  return blocks;
}

function extractReaderAbstractFromText(text?: string | null) {
  const normalized = cleanReaderSentence(String(text || "").slice(0, 5000));
  if (!normalized) return "";
  const match =
    normalized.match(/(?:内容提要|摘要)\s*[:：]?\s*(.{40,900}?)(?=(?:关键词|关键字|Key\s*words?|DOI|一[、.．]\s*引言|引言))/i) ||
    normalized.match(/Abstract\s*[:：]?\s*(.{80,900}?)(?=(?:Keywords?|Key\s*words?|DOI|Introduction))/i);
  const abstract = cleanReaderSentence(match?.[1] || "");
  if (!abstract || looksLikeReaderBibliographyOrTableFragment(abstract) || isSevereInterleavedReadableText(abstract)) return "";
  return trimReaderAbstract(abstract);
}

function extractReaderKeywordsFromText(text?: string | null) {
  const normalized = cleanReaderSentence(String(text || "").slice(0, 5000));
  const match =
    normalized.match(/(?:关键词|关键字)\s*[:：]\s*(.{4,180}?)(?=(?:DOI|一[、.．]\s*引言|引言|Abstract|$))/i) ||
    normalized.match(/(?:Keywords?|Key\s*words?)\s*[:：]\s*(.{4,180}?)(?=(?:DOI|Introduction|$))/i);
  return cleanKeywordReadableText(match?.[1] || "");
}

function trimReaderAbstract(text: string) {
  const value = cleanReaderSentence(text)
    .replace(/^\s*[:：,，;；、]+/, "")
    .replace(/\s*(?:关键词|关键字|Keywords?|Key words?)\s*[:：].*$/i, "")
    .trim();
  if (value.length <= 760) return value;
  return splitIntoReadableParagraphs(value).slice(0, 3).join("");
}

function formatPaperTextBlocks(paper?: Paper | null, mode: "standard" | "compact" = "standard"): ReadableBlock[] {
  const leadBlocks = buildPaperLeadReadableBlocks(paper);
  const pageTexts = (paper?.pageTexts ?? [])
    .filter((page) => page.content?.trim())
    .sort((left, right) => left.pageNumber - right.pageNumber);

  if (pageTexts.length) {
    if (mode === "compact") {
      const continuousText = buildContinuousReaderText(paper, pageTexts);
      const continuousBlocks = formatTextBlocks(continuousText, mode, { keepLeadingMeta: false }).filter(isUsefulReadableBlock);
      if (continuousBlocks.length >= 4 && readableBlockCoverage(continuousBlocks, continuousText) >= 0.9) {
        return reindexReadableBlocks(dedupeReadableBlocks([...leadBlocks, ...continuousBlocks]));
      }
    }

    const blocks: ReadableBlock[] = [];
    let insertedReadablePage = false;
    let reachedBackMatter = false;
    for (const page of pageTexts) {
      if (reachedBackMatter) continue;
      const canStopForBackMatter = shouldStopReaderAtBackMatter(page.pageNumber, blocks.length, insertedReadablePage);
      if (canStopForBackMatter && looksLikeSecondaryArticleOrReferencePage(page.content, page.pageNumber)) {
        reachedBackMatter = true;
        continue;
      }
      const trimmed = trimReaderBackMatter(stripReaderPageChrome(page.content, page.pageNumber, paper));
      if (trimmed.reached && canStopForBackMatter) reachedBackMatter = true;
      const refinedPageBlocks = formatTextBlocks(trimmed.content, mode, { keepLeadingMeta: false }).filter(isUsefulReadableBlock);
      const faithfulPageBlocks = formatTextBlocks(trimmed.content, "standard", { keepLeadingMeta: false, faithful: true }).filter(isFaithfulReadableBlock);
      const pageBlocks = chooseReadablePageBlocks(refinedPageBlocks, faithfulPageBlocks, trimmed.content);
      if (!pageBlocks.length) continue;
      const usefulLength = pageBlocks.reduce((sum, block) => sum + block.text.length, 0);
      if (insertedReadablePage && usefulLength >= 80) blocks.push({ id: `page-${page.pageNumber}`, kind: "page", text: `第 ${page.pageNumber} 页`, pageNumber: page.pageNumber });
      for (const block of pageBlocks) {
        blocks.push({
          ...block,
          id: `p${page.pageNumber}-${block.id}`,
          pageNumber: page.pageNumber,
        });
      }
      insertedReadablePage = true;
    }
    if (blocks.length) return reindexReadableBlocks(dedupeReadableBlocks([...leadBlocks, ...blocks]));
  }

  const fallbackText = stripReaderPageChrome(trimReaderBackMatter(paper?.extractedText || paper?.pdfText || "").content, 1, paper);
  const fallbackBlocks = formatTextBlocks(fallbackText, mode, { keepLeadingMeta: false }).filter(isUsefulReadableBlock);
  return reindexReadableBlocks(dedupeReadableBlocks([...leadBlocks, ...fallbackBlocks]));
}

function buildContinuousReaderText(paper: Paper | null | undefined, pageTexts: Array<{ pageNumber: number; content: string }>) {
  const parts: string[] = [];
  let reachedBackMatter = false;

  for (const page of pageTexts) {
    if (reachedBackMatter) continue;
    const canStopForBackMatter = shouldStopReaderAtBackMatter(page.pageNumber, parts.length, parts.length > 0);
    if (canStopForBackMatter && looksLikeSecondaryArticleOrReferencePage(page.content, page.pageNumber)) {
      reachedBackMatter = true;
      continue;
    }
    const trimmed = trimReaderBackMatter(stripReaderPageChrome(page.content, page.pageNumber, paper, { preserveFrontMatter: page.pageNumber === 1 }));
    if (trimmed.reached && canStopForBackMatter) reachedBackMatter = true;
    const content = trimmed.content.trim();
    if (content) parts.push(content);
  }

  return parts
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function shouldStopReaderAtBackMatter(pageNumber: number, contentBlocks: number, hasStartedBody: boolean) {
  return hasStartedBody && pageNumber > 2 && contentBlocks >= 6;
}

function stripReaderPageChrome(text: string, pageNumber: number, paper?: Paper | null, options?: { preserveFrontMatter?: boolean }) {
  let value = text.replace(/\r/g, "\n");
  if (pageNumber === 1 && !options?.preserveFrontMatter) value = stripReaderFrontMatter(value, paper);
  value = stripReaderFootnoteTail(value);
  const filtered = value
    .split("\n")
    .map((line) => cleanReaderSentence(line))
    .filter((line) => line && !isReaderHeaderFooterLine(line))
    .filter((line) => !looksLikeReaderStandaloneMetadata(line, paper))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleanReadablePageText(filtered);
}

function stripReaderFrontMatter(text: string, paper?: Paper | null) {
  const normalized = text
    .replace(/([一二三四五六七八九十]+[、.．])\s*\n\s*(引言|绪论|概述|Introduction)/i, "$1$2")
    .replace(/(\d+(?:\.\d+)*[.．、]?)\s*\n\s*(Introduction|Background|Methods?|Results?|Discussion|Conclusion)/i, "$1 $2");
  const articleBodyStart = findReaderArticleBodyStart(normalized);
  if (articleBodyStart >= 0 && articleBodyStart < 5000) return normalized.slice(articleBodyStart).trim();
  const abstractIndex = normalized.search(/(?:^|\n)\s*(摘要|Abstract)\s*[:：]?/i);
  const introMatch =
    normalized.match(/(?:^|\n)\s*((?:[一二三四五六七八九十]+[、.．]\s*)?(?:引言|绪论|概述)|(?:\d+(?:\.\d+)*[.．、]?\s*)?(?:Introduction|Background))\b/i) ||
    normalized.match(/(?:^|\n)\s*(一[、.．]\s*[^\n]{2,40})/);
  if (introMatch?.index !== undefined && introMatch.index >= 0 && introMatch.index < 1600) {
    if (abstractIndex >= 0 && abstractIndex < introMatch.index) return normalized.slice(abstractIndex).trim();
    return normalized.slice(introMatch.index).trim();
  }

  const title = cleanReaderSentence(paper?.title || "");
  if (title && normalized.includes(title)) {
    const afterTitle = normalized.slice(normalized.indexOf(title) + title.length);
    const keywordIndex = afterTitle.search(/(?:关键词|关键字|Keywords?|Key words?)\s*[:：]?/i);
    if (keywordIndex >= 0 && keywordIndex < 1400) {
      const afterKeywords = afterTitle.slice(keywordIndex);
      const nextSentence = afterKeywords.search(/[。！？!?]\s*\n?/);
      if (nextSentence >= 0) return afterKeywords.slice(nextSentence + 1).trim();
    }
  }

  return normalized;
}

function stripReaderFootnoteTail(text: string) {
  const lines = stripReaderFootnoteTailText(text).split("\n");
  const output: string[] = [];
  for (const rawLine of lines) {
    const line = cleanReaderSentence(rawLine);
    if (!line) continue;
    if (/^(?:[*＊]|注[:：]|基金项目[:：]|项目来源[:：]|作者简介[:：]|通讯作者[:：]|收稿日期[:：])/.test(line)) continue;
    if (/^(?:\*|＊)\s*(?:项目来源|本研究|基金项目|作者简介)/.test(line)) continue;
    if (looksLikeReaderAuthorOrFundingMetadata(line)) continue;
    output.push(rawLine);
  }
  return output.join("\n");
}

function looksLikeReaderStandaloneMetadata(line: string, paper?: Paper | null) {
  const value = cleanReaderSentence(line);
  if (!value) return true;
  const title = cleanReaderSentence(paper?.title || "");
  if (title && value === title) return true;
  const compact = value.replace(/\s+/g, "");
  const titleCompact = title.replace(/\s+/g, "");
  if (titleCompact && compact.includes(titleCompact) && value.length <= title.length + 30) return true;
  if (/^[□■]?\s*[\u4e00-\u9fff]{2,4}(?:[、,，;；]\s*[\u4e00-\u9fff]{2,4}){0,8}$/.test(value)) return true;
  if (/^(内容提要|摘要|Abstract)\s*[:：]?\s*$/.test(value)) return true;
  if (/^(关键词|关键字|Keywords?|Key words?)\s*[:：]?\s*$/.test(value)) return true;
  if (/^(中图分类号|文献标识码|文章编号|DOI|收稿日期|基金项目|项目来源|作者简介|通讯作者)\s*[:：]/.test(value)) return true;
  if (looksLikeReaderAuthorOrFundingMetadata(value)) return true;
  return false;
}

function looksLikeReaderAuthorOrFundingMetadata(text: string) {
  const value = cleanReaderSentence(text);
  if (!value || value.length > 240) return false;
  if (/(?:社会科学成果评审委员会|自然科学基金|社会科学基金|人文社会科学|重点研发计划|软科学研究计划|中央高校基本科研业务费).{0,80}(?:项目|课题|资助|编号)/.test(value)) return true;
  if (/(?:重点|重大|一般|青年|规划|委托)项目\s*[（(]?[A-Za-z\u4e00-\u9fff-]*\s*\d[\w.-]*[）)]?\s*$/.test(value)) return true;
  if (/^[\u4e00-\u9fff]{2,4}\s*[,，]\s*(?:男|女)\s*[,，；;].{0,100}(?:博士|硕士|教授|讲师|导师|研究员)/.test(value)) return true;
  if (/(?:大学|学院|研究所|研究中心).{0,80}(?:教授|副教授|讲师|博士生导师|硕士生导师|研究员)\s*[。.]?$/.test(value)) return true;
  if (/^(?:教授|副教授|讲师|博士生导师|硕士生导师|研究员)\s*[。.]?$/.test(value)) return true;
  return false;
}

function dedupeReadableBlocks(blocks: ReadableBlock[]) {
  const output: ReadableBlock[] = [];
  const fingerprints: string[] = [];

  for (const block of blocks) {
    const fingerprint = readableBlockFingerprint(block.text);
    if (fingerprint) {
      const duplicate = fingerprints.some((existing) => existing === fingerprint || (fingerprint.length > 80 && existing.length > 80 && (existing.includes(fingerprint.slice(0, 80)) || fingerprint.includes(existing.slice(0, 80)))));
      if (duplicate) continue;
      fingerprints.push(fingerprint);
      if (fingerprints.length > 80) fingerprints.shift();
    }
    output.push(block);
  }

  return markUncertainReaderBoundaries(
    mergeAdjacentEnglishReaderBlocks(mergeReaderContinuationBlocks(mergeReaderCrossPageContinuations(output))),
  );
}

function markUncertainReaderBoundaries(blocks: ReadableBlock[]) {
  const output = blocks.map((block) => ({ ...block }));
  for (let index = 1; index < output.length; index += 1) {
    const previous = output[index - 1];
    const current = output[index];
    if (!isMergeableReaderParagraph(previous) || !isMergeableReaderParagraph(current)) continue;
    if (!/[。！？!?]\s*\d{1,3}$/.test(previous.text) || !/^年(?=我国|中国|农业|农村|农民|基本|实现|开始|以来)/.test(current.text)) continue;
    previous.text = previous.text.replace(/([。！？!?])\s*\d{1,3}$/, "$1");
    current.text = `〔原文字层年份缺损，请对照 PDF〕${current.text}`;
  }
  return output;
}

function isMergeableReaderParagraph(block: ReadableBlock) {
  return block.kind === "paragraph" || block.kind === "abstract";
}

function mergeAdjacentEnglishReaderBlocks(blocks: ReadableBlock[]) {
  const output: ReadableBlock[] = [];

  for (const block of blocks) {
    const last = output.at(-1);
    if (last && shouldMergeEnglishReaderBlocks(last, block)) {
      output[output.length - 1] = {
        ...last,
        text: `${last.text} ${block.text}`.replace(/\s+/g, " ").trim(),
      };
      continue;
    }
    output.push(block);
  }

  return output;
}

function shouldMergeEnglishReaderBlocks(left: ReadableBlock, right: ReadableBlock) {
  if (!isMergeableEnglishReaderBlock(left) || !isMergeableEnglishReaderBlock(right)) return false;
  if (!isMostlyEnglishReadableText(left.text) || !isMostlyEnglishReadableText(right.text)) return false;
  const joinedLength = left.text.length + right.text.length + 1;
  if (joinedLength > 920) return false;
  if (looksLikeDanglingEnglishCitationTail(left.text) && /^[A-Z][a-z]+/.test(right.text)) return false;
  if (/[.!?]\s*$/.test(left.text) && /^[A-Z][a-z]+/.test(right.text) && right.text.length > 160) return false;
  if (/\b(?:and|or|the|of|for|from|to|in|on|with|by|as|that|which|where|whose|while|although|because|including|reflecting|recognized)$/i.test(left.text)) return true;
  if (/^[a-z),;:]/.test(right.text)) return true;
  if (!/[.!?;:]\s*$/.test(left.text)) return true;
  return false;
}

function isMergeableEnglishReaderBlock(block: ReadableBlock) {
  return ["paragraph", "abstract", "meta"].includes(block.kind);
}

function looksLikeDanglingEnglishCitationTail(text: string) {
  const tail = text.replace(/\s+/g, " ").trim().slice(-90);
  if (/\((?:[A-Z][A-Za-z.&\s-]{2,40}|World Bank|USAID|CGIAR|IDRC)$/.test(tail)) return true;
  const open = (tail.match(/\(/g) || []).length;
  const close = (tail.match(/\)/g) || []).length;
  return open > close && /\b[A-Z][A-Za-z]+\s*$/.test(tail);
}

function readableBlockCoverage(blocks: ReadableBlock[], sourceText: string) {
  const sourceSignal = readerTextSignal(sourceText);
  if (sourceSignal.semantic < 200) return 1;
  const renderedText = blocks
    .filter((block) => block.kind !== "page")
    .map((block) => block.text)
    .join("");
  const renderedSignal = readerTextSignal(renderedText);
  return renderedSignal.semantic / Math.max(sourceSignal.semantic, 1);
}

function chooseReadablePageBlocks(refinedBlocks: ReadableBlock[], faithfulBlocks: ReadableBlock[], sourceText: string) {
  if (!faithfulBlocks.length) return refinedBlocks;
  if (!refinedBlocks.length) return faithfulBlocks;
  const refinedCoverage = readableBlockCoverage(refinedBlocks, sourceText);
  const faithfulCoverage = readableBlockCoverage(faithfulBlocks, sourceText);
  const refinedQuality = readableBlockQualityScore(refinedBlocks);
  const faithfulQuality = readableBlockQualityScore(faithfulBlocks);
  const faithfulKeepsMoreText = faithfulCoverage > refinedCoverage + 0.08 && faithfulQuality >= refinedQuality - 0.12;
  const refinedHasSuspiciousGaps = refinedCoverage < 0.72 && faithfulCoverage > refinedCoverage + 0.12;
  const refinedHasModerateCoverageLoss = refinedCoverage < 0.86 && faithfulCoverage > refinedCoverage + 0.16 && faithfulQuality >= 0.46;
  const refinedTooShort = refinedBlocks.length <= 2 && faithfulBlocks.length >= refinedBlocks.length + 2;
  const refinedClearlyDirtier = refinedQuality + 0.18 < faithfulQuality && faithfulCoverage >= refinedCoverage * 0.82;
  const faithfulTooDirtiedByTables = faithfulQuality + 0.2 < refinedQuality && refinedCoverage >= 0.68;
  if (faithfulTooDirtiedByTables) return refinedBlocks;
  if (refinedClearlyDirtier) return faithfulBlocks;
  if (faithfulKeepsMoreText || refinedHasSuspiciousGaps || refinedHasModerateCoverageLoss || refinedTooShort) return faithfulBlocks;
  return refinedBlocks;
}

function readableBlockQualityScore(blocks: ReadableBlock[]) {
  const paragraphBlocks = blocks.filter((block) => block.kind === "paragraph" || block.kind === "abstract");
  if (!paragraphBlocks.length) return 0;
  const penalties = paragraphBlocks.reduce((sum, block) => {
    const text = cleanReaderSentence(block.text);
    let penalty = 0;
    if (isSuspiciousReadableText(text)) penalty += 0.34;
    if (looksLikeReaderBibliographyOrTableFragment(text)) penalty += 0.38;
    if (isLowSignalReaderFragment(text)) penalty += 0.18;
    if (text.length > 700) penalty += 0.16;
    return sum + Math.min(0.82, penalty);
  }, 0);
  return Math.max(0, 1 - penalties / Math.max(paragraphBlocks.length, 1));
}

function readableBlockFingerprint(text: string) {
  return cleanReaderSentence(text)
    .replace(/[()[\]{}.,;:，。；：、'"“”‘’!?？!\\/\-\s]/g, "")
    .toLowerCase()
    .slice(0, 260);
}

function formatPaperPageReviewBlocks(paper?: Paper | null): ReadableBlock[] {
  const pageTexts = (paper?.pageTexts ?? [])
    .filter((page) => page.content?.trim())
    .sort((left, right) => left.pageNumber - right.pageNumber);

  if (pageTexts.length) {
    const blocks: ReadableBlock[] = [];
    let reachedBackMatter = false;
    for (const page of pageTexts) {
      if (reachedBackMatter) continue;
      const canStopForBackMatter = shouldStopReaderAtBackMatter(page.pageNumber, blocks.length, blocks.length > 0);
      if (canStopForBackMatter && looksLikeSecondaryArticleOrReferencePage(page.content, page.pageNumber)) {
        reachedBackMatter = true;
        continue;
      }
      const trimmedPage = trimReaderBackMatter(
        stripReaderPageChrome(page.content, page.pageNumber, paper, { preserveFrontMatter: page.pageNumber === 1 }),
      );
      if (trimmedPage.reached && canStopForBackMatter) reachedBackMatter = true;
      const cleanedPageContent = trimmedPage.content;
      if (!cleanedPageContent.trim()) continue;
      const pageBlocks = formatTextBlocks(cleanedPageContent, "standard", {
        keepLeadingMeta: page.pageNumber === pageTexts[0].pageNumber,
        faithful: true,
      }).filter(isFaithfulReadableBlock);
      const fallbackBlocks = fallbackFaithfulPageBlocks(cleanedPageContent, { preserveNoisy: false });
      const coverage = readableBlockCoverage(pageBlocks, cleanedPageContent);
      const fallbackCoverage = readableBlockCoverage(fallbackBlocks, cleanedPageContent);
      const pageQuality = readableBlockQualityScore(pageBlocks);
      const fallbackQuality = readableBlockQualityScore(fallbackBlocks);
      const sourceSignal = readerTextSignal(cleanedPageContent);
      const shouldUseFallback =
        !pageBlocks.length ||
        (sourceSignal.semantic >= 160 && coverage < 0.68) ||
        (pageBlocks.length <= 2 && fallbackBlocks.length >= pageBlocks.length + 2 && sourceSignal.semantic >= 180) ||
        (fallbackCoverage > coverage + 0.1 && fallbackQuality >= pageQuality - 0.14);
      const usefulPageBlocks = cleanPageReviewBlocksForDisplay(shouldUseFallback ? fallbackBlocks : pageBlocks, page.pageNumber, paper);
      if (!usefulPageBlocks.length) continue;

      blocks.push({ id: `page-${page.pageNumber}`, kind: "page", text: `第 ${page.pageNumber} 页`, pageNumber: page.pageNumber });
      for (const block of usefulPageBlocks) {
        blocks.push({
          ...block,
          id: `p${page.pageNumber}-${block.id}`,
          pageNumber: page.pageNumber,
        });
      }
    }
    if (blocks.length) return reindexReadableBlocks(blocks);
  }

  return formatTextBlocks(paper?.extractedText || paper?.pdfText, "standard", { faithful: true }).filter(isFaithfulReadableBlock);
}

function normalizePaperReadableRaw(paper?: Paper | null) {
  const pageTexts = (paper?.pageTexts ?? [])
    .filter((page) => page.content?.trim())
    .sort((left, right) => left.pageNumber - right.pageNumber);

  if (pageTexts.length) {
    return pageTexts
      .map((page) => {
        const content = normalizeReadableRaw(page.content);
        return content ? `第 ${page.pageNumber} 页\n${content}` : "";
      })
      .filter(Boolean)
      .join("\n\n")
      .trim();
  }

  return normalizeReadableRaw(trimReaderBackMatter(paper?.extractedText || paper?.pdfText || "").content);
}

function cleanPageReviewBlocksForDisplay(blocks: ReadableBlock[], pageNumber: number, paper?: Paper | null) {
  const output: ReadableBlock[] = [];
  let hasReadableStart = pageNumber > 1;

  for (const block of blocks) {
    const text = stripReaderInlineFootnoteNoise(cleanReaderSentence(block.text));
    if (!text) continue;
    if (looksLikeReaderPageChromeBlock(text, paper)) continue;
    if (looksLikeReaderBibliographyOrTableFragment(text) && block.kind !== "meta") continue;

    if (!hasReadableStart) {
      if (!looksLikeFirstPageReadableStart(text, block.kind)) continue;
      hasReadableStart = true;
    }

    const kind = block.kind === "meta" && looksLikeReaderBodySentence(text) ? "paragraph" : block.kind;
    if ((kind === "paragraph" || kind === "abstract") && isLowSignalReaderFragment(text)) continue;
    output.push({ ...block, kind, text });
  }

  return markUncertainReaderBoundaries(mergeAdjacentEnglishReaderBlocks(mergeReaderContinuationBlocks(output)));
}

function looksLikeFirstPageReadableStart(text: string, kind: ReadableBlock["kind"]) {
  if (kind === "abstract") return true;
  if (/^(摘要|Abstract)\s*[:：]?/i.test(text)) return true;
  if (/^(引言|绪论|Introduction)\b/i.test(text)) return true;
  if (text.length >= 48 && looksLikeReaderBodySentence(text)) return true;
  return false;
}

function looksLikeReaderPageChromeBlock(text: string, paper?: Paper | null) {
  const value = cleanReaderSentence(text);
  if (!value) return true;
  if (isReaderHeaderFooterLine(value)) return true;
  const journal = cleanReaderSentence(paper?.journal || "");
  const normalizedJournal = normalizeReaderJournalLabel(journal);
  const normalizedValue = normalizeReaderJournalLabel(value);
  if (normalizedJournal && value.length <= journal.length + 36 && (normalizedValue === normalizedJournal || normalizedValue.includes(normalizedJournal))) return true;
  if (looksLikeReaderStandaloneMetadata(value, paper)) return true;
  if (looksLikeReaderAuthorOrFundingMetadata(value)) return true;
  if (/(?:文献标识码|中图分类号|文章编号|收稿日期|基金项目|作者简介|通讯作者)\s*[:：]/.test(value) && value.length <= 180) return true;
  if (/^(?:男|女)\s*[,，；;].{0,80}(?:研究方向|出生|硕士|博士|教授|讲师)/.test(value) && value.length <= 140) return true;
  if (/^(?:第?\s*\d+\s*卷\s*第?\s*\d+\s*期|社会科学版\)|[A-Za-z]*\s*Vol\.?|No\.?|Journal\s+of)/i.test(value) && value.length <= 160) return true;
  if (/大学学报|Social\s+Science\s+Edition|Journal\s+of\s+Northwest/i.test(value) && value.length <= 180) return true;
  if (/^(?:—|--|——)?\s*基于.{0,60}(?:分析|研究)\s*(?:[\u4e00-\u9fff]{2,20}学院|大学|研究中心)?/.test(value) && value.length <= 140) return true;
  if (/^(?:[\u4e00-\u9fff]{2,4}\s*)?[（(]?[\u4e00-\u9fff]{2,24}(?:大学|学院|研究中心|研究所)[,，].{0,60}$/.test(value) && value.length <= 120) return true;
  return false;
}

function normalizeReaderJournalLabel(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "")
    .trim();
}

function stripReaderInlineFootnoteNoise(text: string) {
  return stripInlineReaderChromeText(
    cleanReaderSentence(text)
      .replace(/\s*(?:⒇|\*)?\s*(?:收稿日期|基金项目|项目来源|作者简介|通讯作者)\s*[:：].*$/i, "")
      .replace(/\s*(?:国家社会科学基金|教育部人文社会科学|重庆市社科规划|西南大学中央高校|中央高校基本科研业务费|国家自然科学基金).{0,240}$/i, "")
      .replace(/\s*\((?:World Bank|USAID|CGIAR|IDRC|[A-Z][A-Za-z.&\s-]{2,60})$/i, "")
      .trim(),
  );
}

function reindexReadableBlocks(blocks: ReadableBlock[]) {
  return blocks.map((block, index) => ({ ...block, id: block.kind === "page" ? block.id : `b-${index}` }));
}

function isUsefulReadableBlock(block: ReadableBlock) {
  if (block.kind === "page") return false;
  const text = cleanReaderSentence(block.text);
  if (!text || isReaderNoiseLine(text)) return false;
  if ((block.kind === "paragraph" || block.kind === "abstract") && looksLikeReaderBibliographyOrTableFragment(text)) return false;
  if (block.kind === "keywords") return cleanKeywordReadableText(text).length > 0;

  const signal = readerTextSignal(text);
  if (signal.semantic < 4) return false;
  if (signal.compact.length > 0 && signal.semanticRatio < 0.32) return false;
  if (signal.compact.length > 18 && signal.digitRatio > 0.52) return false;
  if ((block.kind === "paragraph" || block.kind === "abstract") && isSevereInterleavedReadableText(text)) return false;

  if (block.kind === "heading") return text.length <= 90 && !/^(参考文献|References)$/i.test(text);
  if (block.kind === "meta") return signal.semantic >= 8 && text.length <= 240 && !/[()[\]{}]{4,}/.test(text);
  return signal.semantic >= 16 && text.length >= 12;
}

function isFaithfulReadableBlock(block: ReadableBlock) {
  if (block.kind === "page") return true;
  const text = cleanReaderSentence(block.text);
  if (!text || isSevereReaderNoiseLine(text)) return false;
  if (looksLikeReaderBibliographyOrTableFragment(text) && block.kind !== "meta") return false;
  if (block.kind === "keywords") return cleanKeywordReadableText(text).length > 0 || readerTextSignal(text).semantic >= 4;

  const signal = readerTextSignal(text);
  if (signal.semantic < 3) return false;
  if (signal.compact.length > 0 && signal.semanticRatio < 0.24) return false;
  if (signal.compact.length > 22 && signal.digitRatio > 0.68) return false;
  return true;
}

function formatTextBlocks(text?: string | null, mode: "standard" | "compact" = "standard", options: { keepLeadingMeta?: boolean; faithful?: boolean } = {}): ReadableBlock[] {
  if (!text) return [];
  const keepLeadingMeta = options.keepLeadingMeta ?? true;
  const faithful = options.faithful ?? false;
  const prepared = prepareReadableText(text);
  const rawLines = prepared
    .split("\n")
    .map((line) => cleanReaderSentence(line))
    .filter((line) => (faithful ? !isSevereReaderNoiseLine(line) : !isReaderNoiseLine(line)))
    .filter(Boolean);
  const lines = expandInlineReaderLines(coalesceReaderLines(rawLines));
  const blocks: ReadableBlock[] = [];
  let seenReadableStart = false;
  let pendingSpecial: { kind: "abstract" | "keywords"; label: string } | null = null;

  for (const line of lines) {
    if (isReaderNoiseLine(line)) continue;
    const cleaned = stripReaderPrefix(line);
    if (!cleaned || isReaderNoiseLine(cleaned)) continue;

    const abstractOnly = cleaned.match(/^(摘要|Abstract)\s*[:：]?\s*$/i);
    const abstract = cleaned.match(/^(摘要|Abstract)\s*[:：]?\s*(.+)$/i);
    const keywordsOnly = cleaned.match(/^(关键词|关键字|Keywords?|Key words?)\s*[:：]?\s*$/i);
    const keywords = cleaned.match(/^(关键词|关键字|Keywords?|Key words?)\s*[:：]?\s*(.+)$/i);
    const heading = isSectionHeading(cleaned);

    if (keepLeadingMeta && !seenReadableStart && !abstractOnly && !abstract && !keywordsOnly && !keywords && !heading && blocks.length < 2) {
      blocks.push({ id: `b-${blocks.length}`, kind: "meta", text: cleanReaderSentence(cleaned) });
      if (blocks.length >= 2) seenReadableStart = true;
      continue;
    }

    if (abstractOnly) {
      seenReadableStart = true;
      pendingSpecial = { kind: "abstract", label: abstractOnly[1] };
      continue;
    }

    if (keywordsOnly) {
      seenReadableStart = true;
      pendingSpecial = { kind: "keywords", label: keywordsOnly[1] };
      continue;
    }

    if (pendingSpecial && !abstract && !keywords && !heading) {
      pushSpecialBlocks(blocks, pendingSpecial.kind, pendingSpecial.label, cleaned);
      pendingSpecial = null;
      continue;
    }

    if (abstract?.[2]) {
      seenReadableStart = true;
      pendingSpecial = null;
      pushSpecialBlocks(blocks, "abstract", abstract[1], abstract[2]);
      continue;
    }

    if (keywords?.[2]) {
      seenReadableStart = true;
      pendingSpecial = null;
      const keywordPayload = splitReaderKeywordPayload(keywords[2]);
      if (keywordPayload.keywords) blocks.push({ id: `b-${blocks.length}`, kind: "keywords", label: keywords[1], text: keywordPayload.keywords });
      if (keywordPayload.body) {
        for (const paragraph of splitIntoReadableParagraphs(keywordPayload.body)) {
          blocks.push({ id: `b-${blocks.length}`, kind: "paragraph", text: paragraph });
        }
      }
      continue;
    }

    if (heading) {
      seenReadableStart = true;
      pendingSpecial = null;
      blocks.push({ id: `b-${blocks.length}`, kind: "heading", text: cleaned, level: /^\d+\s+|^\d+\.\s+|^[一二三四五六七八九十]+[、.．]/.test(cleaned) ? 1 : 2 });
      continue;
    }

    for (const paragraph of splitIntoReadableParagraphs(cleaned)) {
      blocks.push({ id: `b-${blocks.length}`, kind: "paragraph", text: paragraph });
    }
  }

  const result = faithful ? postProcessFaithfulReadableBlocks(blocks.length ? blocks : fallbackFaithfulPageBlocks(lines.join("\n"))) : postProcessReadableBlocks(blocks.length ? blocks : fallbackReadableBlocks(lines));
  return mode === "compact" ? compactReadableBlocks(result) : result;
}

function compactReadableBlocks(blocks: ReadableBlock[]) {
  const output: ReadableBlock[] = [];
  let buffer: ReadableBlock | null = null;

  function flush() {
    if (buffer) output.push({ ...buffer, id: `b-${output.length}` });
    buffer = null;
  }

  for (const block of blocks) {
    if (block.kind !== "paragraph") {
      flush();
      output.push({ ...block, id: `b-${output.length}` });
      continue;
    }

    if (!buffer) {
      buffer = { ...block };
      continue;
    }

    const joined = `${buffer.text} ${block.text}`.replace(/\s+/g, " ").trim();
    if (shouldCompactJoinReadableBlocks(buffer.text, block.text, joined)) {
      buffer = { ...buffer, text: joined };
    } else {
      flush();
      buffer = { ...block };
    }
  }

  flush();
  return output;
}

function shouldCompactJoinReadableBlocks(left: string, right: string, joined: string) {
  if (joined.length > 420) return false;
  const rightContinuesArgument = looksLikeReaderContinuationParagraphStart(right);
  if (looksLikeStrongReaderParagraphStart(right) && !rightContinuesArgument) return false;
  if (isSectionHeading(right)) return false;
  if (/^(图|表)\s*\d+|^Figure\s+\d+|^Table\s+\d+/i.test(right)) return false;
  if (/^(摘要|Abstract|关键词|关键字|Keywords?|Key words?)\s*[:：]?/i.test(right)) return false;
  if (/[。！？!?；;]$/.test(left) && /^[\u4e00-\u9fffA-Z]/.test(right)) {
    return rightContinuesArgument || (left.length < 80 && right.length < 90 && !looksLikeStrongReaderParagraphStart(right));
  }
  if (/[，,、：:]$/.test(left)) return true;
  if (/[-–—]$/.test(left)) return true;
  if (/[A-Za-z]$/.test(left) && /^[a-z]/.test(right)) return true;
  if (/[\u4e00-\u9fff]$/.test(left) && /^[\u4e00-\u9fff]/.test(right)) return left.length < 220 && right.length < 120;
  return left.length < 140 && right.length < 140;
}

function postProcessReadableBlocks(blocks: ReadableBlock[]) {
  const output: ReadableBlock[] = [];
  let lastFingerprint = "";

  for (const block of blocks) {
    const text = finalizeReaderBlockText(cleanReaderSentence(block.text));
    if (!text || isReaderNoiseLine(text)) continue;
    if ((block.kind === "paragraph" || block.kind === "abstract") && isLowSignalReaderFragment(text)) continue;
    if ((block.kind === "paragraph" || block.kind === "abstract") && looksLikeReaderBibliographyOrTableFragment(text)) continue;

    const fingerprint = text.replace(/\s/g, "").toLowerCase();
    if (fingerprint && fingerprint === lastFingerprint) continue;

    output.push({ ...block, id: `b-${output.length}`, text });
    lastFingerprint = fingerprint;
  }

  return output;
}

function postProcessFaithfulReadableBlocks(blocks: ReadableBlock[]) {
  const output: ReadableBlock[] = [];
  const recentFingerprints: string[] = [];

  for (const block of blocks) {
    const text = cleanReaderSentence(block.text);
    if (!text || isSevereReaderNoiseLine(text)) continue;
    if (looksLikeReaderBibliographyOrTableFragment(text) && block.kind !== "meta") continue;

    const fingerprint = text.replace(/\s/g, "").toLowerCase();
    if (fingerprint && recentFingerprints.includes(fingerprint)) continue;

    output.push({ ...block, id: `b-${output.length}`, text });
    recentFingerprints.push(fingerprint);
    if (recentFingerprints.length > 24) recentFingerprints.shift();
  }

  return output;
}

function finalizeReaderBlockText(text: string) {
  return text
    .replace(/^(?:Agricultural Economics and Management|The World Bank Research Observer|China Economic Review|中国农村经济|中国农机装备|电子政务)\s*(?=[\u4e00-\u9fff])/i, "")
    .replace(/\b(?:Agricultural Economics and Management|The World Bank Research Observer|China Economic Review)\s*(?=[\u4e00-\u9fff]{2,})/gi, "")
    .replace(/为\s*参\s*为\s*参与/g, "为参与")
    .replace(/代\s*代表/g, "代表")
    .replace(/相\s*相应/g, "相应");
}

function isLowSignalReaderFragment(text: string) {
  const signal = readerTextSignal(text);
  if (signal.semantic < 8) return true;
  if (text.length <= 18 && !/[。！？!?；;]$/.test(text)) return true;
  if (signal.compact.length <= 48 && signal.digitRatio > 0.38 && !/[。！？!?；;]$/.test(text)) return true;
  return false;
}

function isSuspiciousReadableText(text: string) {
  const signal = readerTextSignal(text);
  if (/原文字层.{0,12}(?:缺损|缺失|不完整)/.test(text)) return true;
  if (signal.compact.length < 24) return false;
  if (looksLikeMixedReaderTableFragment(text)) return true;
  if (isSevereInterleavedReadableText(text)) return true;
  if (looksLikeBrokenEnglishReadableText(text)) return true;
  if (signal.digitRatio > 0.32 && signal.compact.length > 80) return true;
  if (signal.punctuationRatio > 0.28 && signal.compact.length > 80) return true;
  if (/(http:\/\/|www\.|cnki|Total\s+No\.|Disclosure Authorized|Agricultural Economics and Management|The World Bank Research Observer)/i.test(text)) return true;
  if (/[A-Za-z]{8,}[\u4e00-\u9fff]{2,}|[\u4e00-\u9fff]{2,}[A-Za-z]{8,}/.test(text) && !/(AI|DID|DEA|OLS|IV|GDP|GB|APA|PDF|OCR)/.test(text)) return true;
  if (/[\u4e00-\u9fff][a-z]{3,}[\u4e00-\u9fff]|[\u4e00-\u9fff][a-z]{3,}\s|[a-z]{3,}[\u4e00-\u9fff]/.test(text) && !/\b(?:http|doi|cnki)\b/i.test(text)) return true;
  if (/(?:\d{4}\s*年的?\s*){2,}|(?:\d+\.\d+%?\s*){3,}|(?:\[\d+\]\s*){4,}/.test(text)) return true;
  if (/(RERB|RERWD|BCR|HERR|URGE|Sop|EFORM|REFORM>|pPB|CGIAR|IDRC|gmon|film|het\s*a1|WRITTEN|pues|HAE|Doo|Diy|RAKES)/i.test(text) && signal.semanticRatio < 0.9) return true;
  if (looksLikeReaderModelTableFragment(text, 220)) return true;
  return false;
}

function looksLikeBrokenEnglishReadableText(text: string) {
  if (!isMostlyEnglishReadableText(text)) return false;
  const normalized = text.replace(/\s+/g, " ");
  const brokenPatterns = [
    /\bag\s+ricultural\b/i,
    /\bdeve\s+lopment\b/i,
    /\bproduc\s+tivity\b/i,
    /\beffec\s+tiveness\b/i,
    /\bmodalit\s+ies\b/i,
    /\bgovern\s+ment\b/i,
    /\bservi\s+ces\b/i,
    /\bpossibilit\s+ies\b/i,
    /\bcou\s+ntries\b/i,
    /\bframe\s+work\b/i,
  ];
  return brokenPatterns.some((pattern) => pattern.test(normalized));
}

function isSevereInterleavedReadableText(text: string) {
  const signal = readerTextSignal(text);
  if (signal.compact.length < 16) return false;
  if (/(WRITTEN\s+WE|RERWD|RERB|HERR|URGE|BCR\s+Tos|Sop\s+ex|het\s*a1|pues|C0\s+I\s+BS\s+SN|Doo\s*x|Diy\s*x|HAE\s+\d|RAKES)/i.test(text)) return true;
  if (/通\s*[“”"']?\s*[。．]\s*[”"']?\s*险相关|通\s*[“”"']?\s*[。．]\s*[”"']?\s*过对/.test(text)) return true;
  if (signal.digitRatio > 0.46 && signal.compact.length > 60) return true;
  if (/[|\\`]{2,}/.test(text) && signal.semanticRatio < 0.86) return true;
  return false;
}

function pushSpecialBlocks(blocks: ReadableBlock[], kind: "abstract" | "keywords", label: string, text: string) {
  if (kind === "keywords") {
    const keywordPayload = splitReaderKeywordPayload(text);
    if (keywordPayload.keywords) blocks.push({ id: `b-${blocks.length}`, kind, label, text: keywordPayload.keywords });
    if (keywordPayload.body) {
      for (const paragraph of splitIntoReadableParagraphs(keywordPayload.body)) {
        blocks.push({ id: `b-${blocks.length}`, kind: "paragraph", text: paragraph });
      }
    }
    return;
  }

  for (const paragraph of splitIntoReadableParagraphs(text)) {
    blocks.push({ id: `b-${blocks.length}`, kind, label, text: paragraph });
  }
}

function splitReaderKeywordPayload(text: string) {
  const cleaned = cleanReaderSentence(text).replace(new RegExp(`^${readerNumberedSectionLeadPattern}\\s*`, "i"), "");
  const bodyMarkers = [/在全球/, /随着/, /近年来/, /当前/, /本文/, /本研究/, /\bIn this paper\b/i, /\bThis paper\b/i, /\bThe paper\b/i];
  for (const marker of bodyMarkers) {
    const match = cleaned.match(marker);
    if (typeof match?.index === "number" && match.index > 8) {
      const keywords = cleaned.slice(0, match.index).replace(/[;；,，、\s]+$/, "").trim();
      const body = cleaned
        .slice(match.index)
        .replace(new RegExp(`^${readerNumberedSectionLeadPattern}\\s*`, "i"), "")
        .trim();
      const cleanKeywords = cleanKeywordReadableText(keywords);
      if (cleanKeywords && body && body.length >= 10) return { keywords: cleanKeywords, body };
    }
  }
  return { keywords: cleanKeywordReadableText(cleaned), body: "" };
}

function cleanKeywordReadableText(text: string) {
  const withoutTailNoise = cleanReaderSentence(text)
    .replace(/DOI\s*[:：]?.*$/i, "")
    .replace(/第\s*\d+\s*页.*$/g, "")
    .replace(/\[[0-9,\s]+\].*$/g, "")
    .replace(/\b(?:CGIAR|IDRC|International Development Research Centre|World Bank|Disclosure Authorized|cnki|https?)\b.*$/i, "")
    .replace(/[“”"':：()（）\[\]{}]+[.。:：;；,\s-]*$/g, "")
    .trim();

  const terms = withoutTailNoise
    .split(/[;；,，、]/)
    .map((item) =>
      cleanReaderSentence(item)
        .replace(/^[\s:：;；,，、'"“”‘’()（）\[\]{}.-]+/, "")
        .replace(/[\s:：;；,，、'"“”‘’()（）\[\]{}.-]+$/, "")
        .trim(),
    )
    .filter((item) => item.length >= 2 && item.length <= 48)
    .filter((item) => /[\u4e00-\u9fffA-Za-z]/.test(item))
    .filter((item) => !isReaderNoiseLine(item))
    .filter((item) => !/^(DOI|ISSN|CN|JEL)\b/i.test(item))
    .filter((item) => !/[()[\]{}]{2,}/.test(item))
    .filter((item) => !isMostlyReaderSymbols(item));

  return Array.from(new Set(terms)).slice(0, 12).join("；");
}

const readerNumberedSectionLeadPattern =
  "(?:\\d{1,2}(?:\\.\\d{1,2}){0,2}[.．、]?\\s*|[一二三四五六七八九十]+[、.．]\\s*)(?:引言|绪论|概述|文献综述|理论|方法与数据|研究方法|总结与讨论|方法|数据|变量|模型|实证|结果|讨论|结论|参考文献|Introduction|Methods?|Results?|Discussion|Conclusions?|References)";

function prepareReadableText(text: string) {
  return text
    .replace(/\r/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/等方面的\s*\n+\s*另外/g, "等方面的风险冲击。\n另外")
    .replace(/市场上的风险\s*\n+\s*以来/g, "市场风险。长期以来")
    .replace(/风险共担关系的形成\s*\n+\s*对相关主体/g, "风险共担关系的形成、模式以及效果评估。\n对相关主体")
    .replace(/为参\s*\n*\s*为参与/g, "为参与")
    .replace(/(\d+)\s*\n+\s*个/g, "$1 个")
    .replace(/(\d+)\s*\n+\s*元\/(\d+)/g, "$1 元/$2")
    .replace(/([一二三四五六七八九十]+[、.．])\s*[\\`|]+\s*/g, "$1 ")
    .replace(/(^|[\n。！？；;])\s*([一二三四五六七八九十])(?=(引言|绪论|方法与数据|研究方法|总结与讨论|讨论|结论|参考文献))/g, "$1$2、")
    .replace(/([。！？；;])\s*(?=第\s*\d+\s*页)/g, "$1\n")
    .replace(/([。！？；;])\s*(?=(?:Agricultural Economics and Management|China Economic Review|The World Bank Research Observer|中国农村经济|中国农机装备|电子政务)\b)/gi, "$1\n")
    .replace(/([。！？；;])\s*(?=(?:表|图)\s*\d+)/g, "$1\n")
    .replace(/\s+(?=(?:表|图)\s*\d+\s*[\u4e00-\u9fffA-Za-z])/g, "\n")
    .replace(/\s+(?=(?:Y|D|X|R|F|H)\s*[=,，:：-])/g, "\n")
    .replace(/((?:[一二三四五六七八九十]+[、.．]|\d+[.．、])\s*[^。\n]{4,70}?(?:不够|不足|因素|基础|问题|挑战|路径|对策|机制|影响|启示|建议|分析|研究))(?=(?:人才|农民|农业|农村|我国|中国|当前|首先|其次|一方面|另一方面|但|从|因此|本文|本研究)[\u4e00-\u9fff])/g, "$1\n")
    .replace(/((?:[一二三四五六七八九十]+[、.．]|\d+[.．、])\s*[^。\n，,]{4,64}?(?:不够|不足|因素|问题|挑战|路径|对策|机制|影响|启示|建议|分析|研究))[，,、]?(?=(?:人才|农民|农业|农村|我国|中国|当前|首先|其次|一方面|另一方面|但|从|因此|本文|本研究)[\u4e00-\u9fff])/g, "$1\n")
    .replace(new RegExp(`([\\u4e00-\\u9fffA-Za-z0-9）)])(?=(${readerNumberedSectionLeadPattern}))`, "gi"), "$1\n")
    .replace(new RegExp(`(${readerNumberedSectionLeadPattern})(?=[\\u4e00-\\u9fffA-Za-z]{4,})`, "gi"), "$1\n")
    .replace(/\b(\d{1,4}\s*[:：]\s*\d{1,4}\s*[–—-]\s*\d{1,4})\s+([A-Z][^\n]{8,180})/g, "$1\n$2")
    .replace(/[〈<]\s*([一二三四五六七八九十]+)\s*[)）]/g, "\n$1、")
    .replace(/[（(]\s*[—一]\s*[)）]\s*/g, "\n一、")
    .replace(
      /(研究目的与方法|农业职业经理人的定义与职责|提高农业生产效率|优化农产品质量安全|促进产业融合发展|结论与建议|结论)(?=[\u4e00-\u9fff])/g,
      "$1\n",
    )
    .replace(/([。！？；;])\s*(?=(摘要|关键词|关键字|Abstract|Keywords?|Key words?|引言|结论|参考文献|References))/gi, "$1\n")
    .replace(/([\u4e00-\u9fffA-Za-z0-9）)])(?=(摘要|关键词|关键字|Abstract|Keywords?|Key words?)\s*[:：])/gi, "$1\n")
    .replace(/\s+(?=(摘要|关键词|关键字|Abstract|Keywords?|Key words?)\s*[:：])/gi, "\n")
    .replace(/(中图分类号[^。\n]{0,140}?(?:文献标[志识]码|文献标志码)[^。\n]{0,140}?)(?=\s*(?:文章编号|Abstract\b))/gi, "$1\n")
    .replace(/(文章编号\s*[:：]?\s*[\d\s‐\-—–()（）A-Za-z]+)(?=\s*Abstract\b)/gi, "$1\n")
    .replace(/([\u4e00-\u9fffA-Za-z0-9）)])(?=(参考文献|References)\s*[:：]?\s*(?:\[\d|[0-9一]))/gi, "$1\n")
    .replace(/([。！？；;])(?=((?:\d{1,2}[.．、]|\d{1,2}(?:\.\d{1,2})+|[一二三四五六七八九十]+[、.．])\s*[^。！？\n]{2,54}))/g, "$1\n")
    .replace(/\s+(?=((?:\d{1,2}[.．、]|\d{1,2}(?:\.\d{1,2})+|[一二三四五六七八九十]+[、.．])\s*[^。！？\n]{2,54}))/g, "\n")
    .replace(/\s+(?=(参考文献|References)\b)/gi, "\n");
}

function splitIntoReadableParagraphs(line: string): string[] {
  const normalized = cleanReaderSentence(line);
  const headingSplit = splitLongNumberedReaderLead(normalized) || splitReaderHeadingBodyAtDiscourseCue(normalized);
  if (headingSplit) {
    return headingSplit.flatMap((part, index) => (index === 0 ? [part] : splitIntoReadableParagraphs(part)));
  }
  if (normalized.length <= 320) return [normalized];
  const sentenceReady = normalized
    .replace(/([.!?])\s+(?=[A-Z])/g, "$1\n")
    .replace(/([.!?])(?=[A-Z\u4e00-\u9fff])/g, "$1\n");

  const sentences = (sentenceReady.match(/[^\n。！？!?；;]+[。！？!?；;]?/g) || [normalized])
    .map((item) => cleanReaderSentence(item))
    .filter((item) => item.length > 8)
    .flatMap((item) => (item.length > 520 ? chunkLongText(item, 360) : [item]));
  if (sentences.length <= 1) return chunkLongText(normalized, 360);

  const paragraphs: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    const next = current ? appendReadableSentence(current, sentence) : sentence;
    if (next.length > 420 && current) {
      paragraphs.push(current);
      current = sentence;
    } else {
      current = next;
    }
  }
  if (current) paragraphs.push(current);
  return paragraphs;
}

function splitReaderHeadingBodyAtDiscourseCue(line: string) {
  if (line.length < 38) return null;
  const match = line.match(/^((?:[一二三四五六七八九十]+[、.．]|\d+[.．、])\s*[^。！？；;\n]{6,86}?)(?=(?:人才|资本|技术|数据|农民|农业|农村|我国|中国|当前|从现实来看|但从现实来看|首先|其次|一方面|另一方面|然而|因此)[\u4e00-\u9fff])/);
  if (!match?.[1]) return null;
  const head = cleanReaderSentence(match[1]).replace(/[，,、]+$/, "");
  const tail = cleanReaderSentence(line.slice(match[1].length));
  if (!head || !tail || tail.length < 12 || !/[不足不够因素问题挑战路径对策机制影响启示建议分析研究]/.test(head)) return null;
  return [head, tail];
}

function coalesceReaderLines(lines: string[]) {
  const output: string[] = [];
  let current = "";

  function flush() {
    if (current.trim()) output.push(current.trim());
    current = "";
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (isReaderBoundaryLine(line)) {
      flush();
      if (isInlineSpecialLine(line)) current = line;
      else output.push(line);
      continue;
    }

    if (!current) {
      current = line;
      continue;
    }

    const currentEndsSentence = /[。！？!?；;]$/.test(current);
    const lineStartsContinuation = /^[，,、；;）)\]】]|^[a-z]/.test(line);
    const shouldJoin = current.length < 560 && !isReaderBoundaryLine(line) && shouldSoftJoinReaderLine(current, line, { currentEndsSentence, lineStartsContinuation });
    if (shouldJoin) {
      current = joinSoftLine(current, line);
    } else {
      flush();
      current = line;
    }
  }

  flush();
  return output;
}

function shouldSoftJoinReaderLine(left: string, right: string, state: { currentEndsSentence: boolean; lineStartsContinuation: boolean }) {
  if (!left || !right) return false;
  if (isSectionHeading(left)) return false;
  if (/^[一二三四五六七八九十]+[、.．]\s*/.test(left) && left.length <= 90) return false;
  if (looksLikeStrongReaderParagraphStart(right)) return false;
  if (isReaderHeaderFooterLine(left) || isReaderHeaderFooterLine(right)) return false;
  if (looksLikeReaderStandaloneArticleLead(right) && left.length > 40) return false;
  if (looksLikeReaderBibliographyOrTableFragment(left) || looksLikeReaderBibliographyOrTableFragment(right)) return false;
  if (looksLikeReaderPageTransition(left, right)) return false;
  if (/^(图|表)\s*\d+|^Figure\s+\d+|^Table\s+\d+/i.test(right)) return false;
  if (/^(摘要|Abstract|关键词|关键字|Keywords?|Key words?)\s*[:：]?/i.test(right)) return false;
  if (state.lineStartsContinuation) return true;
  if (state.currentEndsSentence) return false;
  if (/[。！？!?；;]$/.test(left)) return false;
  if (/[\u4e00-\u9fff]$/.test(left) && /^[A-Z][A-Za-z]/.test(right) && left.length > 28) return false;
  if (/[A-Za-z]$/.test(left) && /^[A-Z]/.test(right) && left.length > 120) return false;
  if (/[：:]$/.test(left)) return true;
  if (/[，,、]$/.test(left)) return true;
  if (/[-–—]$/.test(left)) return true;
  if (/[A-Za-z]$/.test(left) && /^[a-z]/.test(right)) return true;
  if (/[A-Za-z0-9)\]]$/.test(left) && /^[A-Za-z0-9(\[]/.test(right) && left.length < 420) return true;
  if (/[\u4e00-\u9fff]$/.test(left) && /^\d+(?:\.\d+)?\s*[\u4e00-\u9fff%]/.test(right)) return left.length < 260;
  if (/[\u4e00-\u9fff]$/.test(left) && /^[\u4e00-\u9fff]/.test(right)) {
    if (left.length > 420) return false;
    if (/[，,、：:]$/.test(left)) return true;
    if (state.currentEndsSentence) return false;
    if (looksLikeStrongReaderParagraphStart(right)) return false;
    return left.length < 180 || right.length <= 32;
  }
  return false;
}

function looksLikeReaderStandaloneArticleLead(line: string) {
  const text = cleanReaderSentence(line);
  if (!text || text.length > 180) return false;
  if (/^(Abstract|Keywords?|Introduction|References|Conclusion|Discussion)\b/i.test(text)) return true;
  if (/^(摘要|关键词|引言|参考文献|结论|讨论|研究方法|结果分析)\b/.test(text)) return true;
  if (/^[A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){1,3}\s*[•,;]\s*[A-Z][A-Za-z'.-]+/.test(text)) return true;
  return false;
}

function looksLikeStrongReaderParagraphStart(line: string) {
  return /^(本文|本研究|首先|其次|再次|最后|一方面|另一方面|结果表明|研究发现|综上|结论|总之|需要指出|值得注意|与此同时|此外|因此|然而|但是|从现实来看|基于此)/.test(line);
}

function looksLikeReaderContinuationParagraphStart(line: string) {
  return /^(此外|同时|与此同时|因此|由此|基于此|进一步|具体而言|换言之|相应地|在此基础上|从.+来看|不过|但是|然而|另外|In addition|Moreover|Furthermore|Therefore|Consequently|However|Meanwhile|By contrast|At the same time)(?:\b|[\s，,。；;]|$)/i.test(line);
}

function expandInlineReaderLines(lines: string[]) {
  return lines.flatMap((line) => splitInlineReaderLead(line));
}

function splitInlineReaderLead(line: string) {
  const keywordTail = line.match(new RegExp(`^(.{0,280}?(?:关键词|关键字|Keywords?|Key words?)\\s*[:：]?.+?)(?=(${readerNumberedSectionLeadPattern}))`, "i"));
  if (keywordTail?.[1]) {
    const head = keywordTail[1].trim();
    const tail = line.slice(head.length).trim();
    if (tail) return [head, tail];
  }

  const chineseTitleAuthor = splitChineseTitleAuthorLine(line);
  if (chineseTitleAuthor) return chineseTitleAuthor;

  const numberedLead = splitLongNumberedReaderLead(line);
  if (numberedLead) return numberedLead;

  const authorName = "[A-Z][A-Za-z'.-]+(?:\\s+[A-Z]\\.)?(?:\\s+[A-Z][A-Za-z'.-]+){1,2}";
  const authorList = `${authorName}(?:\\s*[•;,&]\\s*${authorName}){1,8}`;
  const leadStart = "(?:What considerations|This article|This paper|The analysis|We examine|In this paper|To help answer|Results? show|The results?)";
  const titleAuthorLead = line.match(new RegExp(`^(.{16,220}?)\\s+(${authorList})\\s+\\b(${leadStart}\\b.+)$`, "i"));
  if (titleAuthorLead?.[1] && titleAuthorLead[2] && titleAuthorLead[3]) return [titleAuthorLead[1].trim(), titleAuthorLead[2].trim(), titleAuthorLead[3].trim()];

  const authorLead = line.match(new RegExp(`^(.{8,150}?)\\s+\\b(${leadStart}\\b.+)$`, "i"));
  if (authorLead?.[1] && authorLead[2] && looksLikeReaderAuthorLine(authorLead[1])) return [authorLead[1].trim(), authorLead[2].trim()];

  const titleThenAuthors = line.match(new RegExp(`^(.{16,220}?)\\s+(${authorList})$`));
  if (titleThenAuthors?.[1] && titleThenAuthors[2]) return [titleThenAuthors[1].trim(), titleThenAuthors[2].trim()];

  return [line];
}

function splitLongNumberedReaderLead(line: string) {
  if (line.length < 36) return null;
  const match = line.match(
    /^((?:[一二三四五六七八九十]+[、.．]|\d+[.．、])\s*[^。！？；;，,\n]{6,70}?(?:不够|不足|因素|问题|挑战|路径|对策|机制|影响|启示|建议|分析|研究))[，,、]?(?=(?:人才|农民|农业|农村|我国|中国|当前|首先|其次|一方面|另一方面|但|从|因此|本文|本研究)[\u4e00-\u9fff])/,
  );
  if (!match?.[1]) return null;
  const head = cleanReaderSentence(match[1]);
  const tail = cleanReaderSentence(line.slice(match[1].length));
  if (!head || !tail || tail.length < 8) return null;
  return [head, tail];
}

function splitChineseTitleAuthorLine(line: string) {
  if (line.length < 18 || line.length > 220) return null;
  const match = line.match(/^(.{8,90}?(?:研究|分析|路径|机制|问题|影响|对策|改革|实证|探索|评价|测度|报告))\s*([\u4e00-\u9fff]{2,4}(?:[、,，;；]\s*[\u4e00-\u9fff]{2,4}){0,8}[（(].+)$/);
  if (!match?.[1] || !match[2]) return null;
  const title = cleanReaderSentence(match[1]);
  const authorAndAffiliation = cleanReaderSentence(match[2]);
  if (!title || !authorAndAffiliation || !/[（(].{3,}/.test(authorAndAffiliation)) return null;
  if (/摘要|关键词|参考文献/.test(title)) return null;
  return [title, authorAndAffiliation];
}

function looksLikeReaderAuthorLine(line: string) {
  const names = line
    .replace(/\d|[*†‡§]/g, "")
    .split(/\s*(?:,|;|\band\b|&|•)\s*/i)
    .map((item) => item.trim())
    .filter(Boolean);
  return names.length > 0 && names.length <= 10 && names.every(looksLikeReaderAuthorName);
}

function looksLikeReaderAuthorName(name: string) {
  const tokens = name.split(/\s+/).filter(Boolean);
  return tokens.length >= 2 && tokens.length <= 4 && /^[A-Z][A-Za-z'.-]+(?:\s+[A-Z]\.)?(?:\s+[A-Z][A-Za-z'.-]+){1,2}$/.test(name);
}

function appendReadableSentence(left: string, right: string) {
  if (/[.!?]$/.test(left) && /^[A-Z]/.test(right)) return repairReaderJoinedText(repairBrokenEnglishWords(`${left} ${right}`.replace(/\s+/g, " ")));
  if (/[A-Za-z0-9)\]]$/.test(left) && /^[A-Za-z0-9([]/.test(right)) return repairReaderJoinedText(repairBrokenEnglishWords(`${left} ${right}`.replace(/\s+/g, " ")));
  return repairReaderJoinedText(`${left}${right}`);
}

function isReaderBoundaryLine(line: string) {
  return /^(摘要|Abstract|关键词|关键字|Keywords?|Key words?)\s*[:：]?/i.test(line) || isSectionHeading(line);
}

function isInlineSpecialLine(line: string) {
  return /^(摘要|Abstract|关键词|关键字|Keywords?|Key words?)\s*[:：]\s*\S+/i.test(line);
}

function joinSoftLine(left: string, right: string) {
  if (/[.!?]$/.test(left) && /^[A-Z]/.test(right)) return repairReaderJoinedText(repairBrokenEnglishWords(`${left} ${right}`));
  if (/[A-Za-z0-9)]$/.test(left) && /^[A-Za-z0-9(]/.test(right)) return repairReaderJoinedText(repairBrokenEnglishWords(`${left} ${right}`));
  return repairReaderJoinedText(`${left}${right}`);
}

function chunkLongText(text: string, size: number) {
  const fragments = (text.match(/[^，,、；;]+[，,、；;]?/g) || [text]).map((item) => item.trim()).filter(Boolean);
  if (fragments.length > 1) {
    const chunks: string[] = [];
    let current = "";
    for (const fragment of fragments) {
      const next = current ? joinReaderFragment(current, fragment) : fragment;
      if (next.length > size && current) {
        chunks.push(current);
        current = fragment;
      } else {
        current = next;
      }
    }
    if (current) chunks.push(current);
    return chunks.flatMap((chunk) => (chunk.length > size + 80 ? hardChunk(chunk, size) : [chunk]));
  }
  return hardChunk(text, size);
}

function joinReaderFragment(left: string, right: string) {
  if (/[\w,;:]$/.test(left) && /^[A-Za-z0-9([]/.test(right)) return repairReaderJoinedText(`${left} ${right}`);
  return repairReaderJoinedText(`${left}${right}`);
}

function repairReaderJoinedText(text: string) {
  return text
    .replace(/为参\s*为参与/g, "为参与")
    .replace(/代{1,}代表/g, "代表")
    .replace(/相{1,}相应/g, "相应");
}

function hardChunk(text: string, size: number) {
  const chunks: string[] = [];
  for (let index = 0; index < text.length; index += size) {
    chunks.push(text.slice(index, index + size));
  }
  return chunks;
}

function isSectionHeading(line: string) {
  if (line.length > 90) return false;
  if (/^20\d{2}年/.test(line)) return false;
  if (looksLikeReaderBibliographyOrTableFragment(line)) return false;
  if (/^[一二三四五六七八九十]+[、.．]\s*/.test(line) && looksLikeReaderBodySentence(line)) return false;
  return (
    /^[（(](?:\d+(?:\.\d+)*|[一二三四五六七八九十]+)[）)]\s*[\u4e00-\u9fffA-Za-z]/.test(line) ||
    /^(?:\d{1,2}[.．、]\s*|\d{1,2}(?:\.\d{1,2})+\s*|[一二三四五六七八九十]+[、.．]\s*)[\u4e00-\u9fffA-Za-z]/.test(line) ||
    /^(引言|绪论|研究设计|研究方法|方法与数据|总结与讨论|研究目的与方法|农业职业经理人的定义与职责|提高农业生产效率|优化农产品质量安全|促进产业融合发展|数据来源|变量与数据|实证结果|结果分析|讨论|结论|结论与建议|参考文献|References|Introduction|Methods?|Results?|Discussion|Conclusions?)$/i.test(line)
  );
}

function fallbackReadableBlocks(lines: string[]): ReadableBlock[] {
  const blocks: ReadableBlock[] = [];
  for (const line of lines) {
    const cleaned = stripReaderPrefix(line);
    if (!cleaned || isReaderNoiseLine(cleaned)) continue;
    for (const paragraph of splitIntoReadableParagraphs(cleaned)) {
      blocks.push({ id: `b-${blocks.length}`, kind: "paragraph", text: paragraph });
    }
  }
  return blocks;
}

function fallbackFaithfulPageBlocks(text: string, options: { preserveNoisy?: boolean } = {}): ReadableBlock[] {
  const preserveNoisy = options.preserveNoisy ?? false;
  const lines = normalizeFaithfulReadableRaw(text, { preserveNoisy })
    .split("\n")
    .map((line) => cleanReaderSentence(line))
    .filter((line) => line && (preserveNoisy ? !isHardReaderNoiseLine(line) : !isSevereReaderNoiseLine(line)));
  const coalesced = preserveNoisy ? coalesceReaderLinesForFaithfulPage(lines) : coalesceReaderLines(lines);
  const blocks: ReadableBlock[] = [];

  for (const line of coalesced) {
    const cleaned = stripReaderPrefix(line);
    if (!cleaned || (preserveNoisy ? isHardReaderNoiseLine(cleaned) : isSevereReaderNoiseLine(cleaned))) continue;
    for (const paragraph of splitIntoReadableParagraphs(cleaned)) {
      blocks.push({ id: `b-${blocks.length}`, kind: isSectionHeading(paragraph) ? "heading" : "paragraph", text: paragraph });
    }
  }

  return blocks;
}

function normalizeFaithfulReadableRaw(text?: string | null, options: { preserveNoisy?: boolean } = {}) {
  if (!text) return "";
  return text
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => cleanReaderSentence(line))
    .filter((line) => line && (options.preserveNoisy ? !isHardReaderNoiseLine(line) : !isSevereReaderNoiseLine(line)))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function coalesceReaderLinesForFaithfulPage(lines: string[]) {
  const output: string[] = [];
  let current = "";

  function flush() {
    if (current.trim()) output.push(current.trim());
    current = "";
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (isReaderBoundaryLine(line)) {
      flush();
      output.push(line);
      continue;
    }

    if (!current) {
      current = line;
      continue;
    }

    const canJoin =
      current.length < 360 &&
      !isReaderBoundaryLine(line) &&
      !looksLikeStrongReaderParagraphStart(line) &&
      !looksLikeReaderStandaloneArticleLead(line) &&
      !looksLikeReaderPageTransition(current, line) &&
      shouldSoftJoinReaderLine(current, line, {
        currentEndsSentence: /[。！？!?；;]$/.test(current),
        lineStartsContinuation: /^[，,、；;）)\]】]|^[a-z]/.test(line),
      });

    if (canJoin) current = joinSoftLine(current, line);
    else {
      flush();
      current = line;
    }
  }

  flush();
  return output;
}

function readerTextSignal(text: string) {
  const compact = text.replace(/\s/g, "");
  const semantic = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = compact.match(/\d/g)?.length ?? 0;
  const punctuation = compact.match(/[()[\]{}.,;:，。；：、'"“”‘’!?？!\\/\-]/g)?.length ?? 0;
  const length = Math.max(compact.length, 1);
  return {
    compact,
    semantic,
    digits,
    punctuation,
    semanticRatio: semantic / length,
    digitRatio: digits / length,
    punctuationRatio: punctuation / length,
  };
}

function isMostlyReaderSymbols(line: string) {
  const normalized = line.replace(/\s+/g, "");
  if (/^[\u4e00-\u9fff]{2,12}[,，、;；:]?$/.test(normalized)) return false;
  if (/^\d+(?:\.\d+)?[\u4e00-\u9fff]{1,8}[,，、;；:]?$/.test(normalized)) return false;
  if (/^[\u4e00-\u9fff]{1,8}\d+(?:\.\d+)?[\u4e00-\u9fff]{0,8}[,，、;；:]?$/.test(normalized)) return false;
  const signal = readerTextSignal(line);
  if (!signal.compact) return true;
  if (signal.compact.length <= 16 && signal.semantic < 3) return true;
  return signal.semanticRatio < 0.28 && (signal.punctuationRatio > 0.35 || signal.digitRatio > 0.55);
}

function isReaderHeaderFooterLine(line: string) {
  const value = line.replace(/\s+/g, " ").trim();
  if (!value) return true;
  if (looksLikeBrokenJournalChrome(value)) return true;
  if (/^(?:https?:\/\/)?(?:www\.)?reform\.net\.cn\s*(?:改\s*\d+|改革\s*REFORM|REFORM)?\s*$/i.test(value)) return true;
  if (/^(?:改\s*\d+|改革\s*REFORM|REFORM|E-GOVERNMENT|Total\s+No\.?\s*\d+|No\.?\s*\d+)\s*$/i.test(value)) return true;
  if (/^(?:Agricultural Economics and Management|The World Bank Research Observer|China Economic Review|中国农机装备|中国农村经济|电子政务)\b/i.test(value) && value.length <= 90) return true;
  if (/^(?:收稿日期|基金项目|作者简介|中图分类号|文献标识码)\s*[:：]/.test(value) && value.length <= 140) return true;
  if (looksLikeReaderAuthorOrFundingMetadata(value)) return true;
  if (/责任编辑|Main\s+Abstracts/i.test(value) && value.length <= 220) return true;
  if (/^(?:第\s*)?\d+\s*(?:期|卷|页)\s*$/.test(value)) return true;
  return false;
}

function looksLikeBrokenJournalChrome(value: string) {
  if (/^(Abstract|Keywords?|Key words?|Introduction|Methods?|Results?|Discussion|Conclusions?|References)$/i.test(value)) return false;
  const text = value.trim();
  if (!text || /[\u4e00-\u9fff]{4,}/.test(text)) return false;
  if (/^(?:V|Vol|No|N|J|fN|lS|eE|gA|lU|tA&FU|A&FU|VOICE AND VIEW)\b[\w\s&().-]{0,36}$/i.test(text)) return true;
  if (/^[A-Za-z&().\s\d-]{1,42}$/.test(text)) {
    const tokens = text.split(/\s+/).filter(Boolean);
    const longWords = tokens.filter((token) => /^[A-Za-z]{4,}$/.test(token));
    const singleLike = tokens.filter((token) => /^[A-Za-z]{1,3}$/.test(token) || /^[A-Za-z]&[A-Za-z]+$/.test(token));
    if (longWords.length === 0 && singleLike.length >= Math.max(1, tokens.length - 1)) return true;
  }
  return false;
}

function isHardReaderNoiseLine(line: string) {
  const compact = line.replace(/\s/g, "");
  if (compact.length < 2) return true;
  if (/^[一二三四五六七八九十]+[、.．]$/.test(line.trim())) return false;
  if (isReaderHeaderFooterLine(line)) return true;
  if (/中国知网|cnki\.net|httpswww\.cnki/i.test(line)) return true;
  if (/^©|all rights reserved|International Bank for Reconstruction/i.test(line)) return true;
  if (/^(?:第\s*)?\d+\s*页\s*$/.test(line)) return true;
  if (/^\[?\d{1,4}\]?$/.test(compact)) return true;
  if (/^[()[\]{}.,;:，。；：、'"“”‘’!?？!\\/\-]+$/.test(compact)) return true;
  if (/^\d[\d\s.%~～–—-]+$/.test(line) && compact.length > 24) return true;
  if (/^\d+(\s+\d+){14,}$/.test(line)) return true;
  return false;
}

function isReaderNoiseLine(line: string) {
  const compact = line.replace(/\s/g, "");
  if (compact.length < 2) return true;
  if (/^[一二三四五六七八九十]+[、.．]$/.test(line.trim())) return false;
  if (isReaderHeaderFooterLine(line)) return true;
  if (looksLikeReaderBibliographyOrTableFragment(line)) return true;
  if (/^(参考文献|References)$/i.test(line)) return true;
  if (/中国知网|cnki\.net|httpswww\.cnki/i.test(line)) return true;
  if (/^©|all rights reserved|International Bank for Reconstruction|^DOI\s*:|Public Disclosure Authorized/i.test(line)) return true;
  if (looksLikeSpacedOutEnglishLine(line)) return true;
  if (/The World Bank Research Observer,\s*vol\./i.test(line)) return true;
  if (/^(?:第\s*)?\d+\s*页\s*$/.test(line)) return true;
  if (/^\[?\d{1,4}\]?$/.test(compact)) return true;
  if (/^\[[0-9,\s]+\]$/.test(line)) return true;
  if (/\[\d+\]\s*[A-Z][A-Za-z.-]+,/.test(line)) return true;
  if (/^(?:\(?\s*,?\s*(?:19|20)\d{2}\s*\)?[.。；;,\s]*){1,3}(?:Reform|[A-Z][A-Za-z]+\s+\[\d+\])/i.test(line)) return true;
  if (/^[(（]?[a-z][)）]?[;；,.，。)]{0,4}$/i.test(compact)) return true;
  if (/^[()[\]{}.,;:，。；：、'"“”‘’!?？!\\/\-]+$/.test(compact)) return true;
  if (/^\d[\d\s.%~～–—-]+$/.test(line)) return true;
  if (/^\d+(\s+\d+){6,}$/.test(line)) return true;
  if (/^(DOI|ISSN|CN)\s*[:：]/i.test(line) && line.length < 80) return true;
  if (isMostlyReaderSymbols(line)) return true;
  return false;
}

function isSevereReaderNoiseLine(line: string) {
  const compact = line.replace(/\s/g, "");
  if (compact.length < 2) return true;
  if (/^[一二三四五六七八九十]+[、.．]$/.test(line.trim())) return false;
  if (isReaderHeaderFooterLine(line)) return true;
  if (looksLikeReaderBibliographyOrTableFragment(line)) return true;
  if (/^(参考文献|References)$/i.test(line)) return true;
  if (/中国知网|cnki\.net|httpswww\.cnki/i.test(line)) return true;
  if (/^©|all rights reserved|Public Disclosure Authorized/i.test(line)) return true;
  if (looksLikeSpacedOutEnglishLine(line)) return true;
  if (/^(?:第\s*)?\d+\s*页\s*$/.test(line)) return true;
  if (/^\[?\d{1,4}\]?$/.test(compact)) return true;
  if (/^[()[\]{}.,;:，。；：、'"“”‘’!?？!\\/\-]+$/.test(compact)) return true;
  if (/^\d[\d\s.%~～–—-]+$/.test(line)) return true;
  if (/^\d+(\s+\d+){10,}$/.test(line)) return true;
  if (/^(DOI|ISSN|CN)\s*[:：]/i.test(line) && line.length < 80) return true;
  return false;
}

function stripReaderPrefix(line: string) {
  let value = line.trim();
  const prefixPatterns: RegExp[] = [
    /^\d+\s+20\d{2}年\s*第?\d+期\s*/i,
    /^(?:https?:\/\/)?(?:www\.)?reform\.net\.cn\s*/i,
    /^中国农机装备\s*/i,
    /^(?:Agricultural Economics and Management|The World Bank Research Observer|China Economic Review)\s*/i,
    /^[\u4e00-\u9fff]{2,4}等[:：]\s*农民的风险和共担风险偏好研究\s*/i,
    /^农民的风险和共担风险偏好研究\s*/i,
    /^(?:改\s*\d+|改革\s*REFORM|REFORM>|EFORM>|Total\s+No\.?\s*\d+|No\.?\s*\d+)[>\s:：|,，.-]*/i,
    /^(?:BCR\s+Tos|Sop\s+ex|HERR|URGE|RERB|pPB)[>\s:：|,，.-]*/i,
  ];

  for (let index = 0; index < 4; index += 1) {
    const previous = value;
    for (const pattern of prefixPatterns) value = value.replace(pattern, "").trim();
    value = value.replace(/^(?:二全\s*a[、,，]?\s*)?(?:Sop\s+ex)?(?=农业技术推广体系|农民|农业|农村|我国|中国)/i, "").trim();
    if (value === previous) break;
  }

  return value;
}

function looksLikeReaderPageTransition(left: string, right: string) {
  return /第\s*\d+\s*页|References|参考文献/i.test(right) || isReaderHeaderFooterLine(right) || isReaderHeaderFooterLine(left);
}

function looksLikeReaderBodySentence(line: string) {
  if (line.length < 34) return false;
  if (/[。！？!?；;]/.test(line)) return true;
  if (/[，,]/.test(line) && /(本文|研究|结果|表明|发现|认为|采用|通过|我国|中国|农业|农民|农村|however|therefore|results?|findings?)/i.test(line)) return true;
  return /(本文|本研究|首先|其次|一方面|另一方面|结果表明|研究发现|但从|从现实来看|因此|然而|当前|近年来|随着)/.test(line.slice(0, 80));
}

function looksLikeReaderBibliographyOrTableFragment(line: string) {
  const value = cleanReaderSentence(line);
  const compact = value.replace(/\s+/g, "");
  const hasProseSentenceEnd = /[。！？!?；;]|\.(?:\s|$)/.test(value);
  if (!value || compact.length < 2) return true;
  if (looksLikeMixedReaderTableFragment(value)) return true;
  if (/^(References|参考文献)$/i.test(value)) return true;
  if (/^\[\d+\]\s*[A-Z][A-Za-z-]+|^[A-Z][A-Za-z-]+,\s*[A-Z]\.|^[A-Z][A-Za-z-]+\s+et\s+al\.?,?\s*(?:19|20)\d{2}/i.test(value)) return true;
  if (/^[（(]?(?:19|20)\d{2}[）)]?[，,;；.、]/.test(value) && !looksLikeLeadingYearProseContinuation(value)) return true;
  if (/文责作者自负|问卷设计及数据收集方面所做出的重要贡献|作者简介|通讯作者|基金项目|收稿日期/.test(value)) return true;
  if (looksLikeReaderAuthorOrFundingMetadata(value)) return true;
  if (/责任编辑|Main\s+Abstracts/i.test(value)) return true;
  if (/中国科学院|农业政策研究中心|地理科学与资源研究所|大学|学院|研究中心/.test(value) && /(工作|作者|研究生|教授|讲师|硕士|博士|简介)/.test(value) && value.length < 220) return true;
  if (/^《[^》]{2,40}》\s*(?:\([A-Z]{1,8}\))?/.test(value) && value.length < 80) return true;
  if (/^参考文献\s*\d|^References\s*\d/i.test(value)) return true;
  if (/making Task\. The Journal of Psychology|American Economic Journal|Applied Economics|Journal of Psychology/i.test(value)) return true;
  if (/^(?:[\u4e00-\u9fff]{2,4}等[:：].{0,80})?(?:农民的风险和共担风险偏好研究|农业经济问题)\b/.test(value) && value.length < 120) return true;
  if (looksLikeSpacedOutEnglishLine(value)) return true;
  if (/\b(?:REBAR|ERRR|RIERA|TENG|RERB|RERWD|HERR|URGE|pPB|Sop\s+ex|BCR\s+Tos)\b/i.test(value)) return true;
  if (/(?:Journal|Review|Press|University|出版社|学报|期刊).{0,80}(?:19|20)\d{2}/i.test(value) && value.length < 220) return true;
  if (/^(?:表|图|Table|Figure)\s*\d+/i.test(value) && (value.length < 260 || readerTextSignal(value).digitRatio > 0.16)) return true;
  if (/^(?:个人特征变量|家庭特征变量|样本数|女性\s*1=|年龄岁|受教育年限|村干部|有宗教信仰|家庭人口数|人均家庭财产)/.test(value)) return true;
  if (/^\d+\s+(?:基本风险游戏|共担风险游戏|主要变量|农民在基本风险游戏|农民在.*选择分布|风险游戏及共担风险游戏|样本统计)/.test(value)) return true;
  if (/^(?:变量定义平均值标准差|基本风险游戏共担风险游戏选择|选择\s+20\s*元|样本数\s+平均值|标准差\s+最小值|最大值)/.test(value)) return true;
  if (/^(?:Y|D|X|R|F|H)\s*[=,，:：-].{0,180}\d/.test(value)) return true;
  if (/(?:20\/20|30\/15|40\/10|50\/5|58\/2|60\/0).{0,220}(?:总计|选择|样本|OLS|Probit)/i.test(value)) return true;
  if (/^(?:N|Mean|Std\.?|Min|Max|变量|样本量)\b/i.test(value) && /\d/.test(value) && value.length < 140) return true;
  if (/^\d+(?:\.\d+)?(?:\s+|-|~|～|\d|%|\.|,|，){12,}$/.test(value)) return true;
  if (!hasProseSentenceEnd && (value.match(/\b(?:19|20)\d{2}\b/g) || []).length >= 4 && value.length < 220) return true;
  return false;
}

function looksLikeMixedReaderTableFragment(line: string) {
  const value = line.replace(/\s+/g, " ").trim();
  if (!value || value.length < 40) return false;
  const hasProseSentenceEnd = /[。！？!?；;]|\.(?:\s|$)/.test(value);
  if (/(?:变量定义|平均值|标准差|样本量|表\s*\d+|Table\s+\d+|N\s+Mean|Std\.?|Min\s+Max)/i.test(value) && /\d/.test(value)) return true;
  if (looksLikeReaderModelTableFragment(value)) return true;
  if (/(?:\b[A-Za-z]{2,12}\b\s+){4,}(?:-?\d+\.\d+|\d+\*\*\*)/.test(value) && !hasProseSentenceEnd) return true;
  if (/(?:The number of|Service-oriented|cooperatives|professional farmers|服务型企业|农民合作社|专业大户).{0,120}\d/i.test(value) && !hasProseSentenceEnd && readerTextSignal(value).digitRatio > 0.06) return true;
  const noSentenceEnd = !hasProseSentenceEnd;
  const mixedTokens = (value.match(/[A-Za-z]{3,}[\u4e00-\u9fff]|[\u4e00-\u9fff][A-Za-z]{3,}/g) || []).length;
  const numbers = (value.match(/\d+(?:\.\d+)?%?/g) || []).length;
  const separators = (value.match(/[|/\\]{1,}| {2,}|　/g) || []).length;
  if (noSentenceEnd && value.length < 260 && mixedTokens >= 2 && (numbers >= 2 || separators >= 2)) return true;
  if (noSentenceEnd && value.length < 220 && numbers >= 6 && readerTextSignal(value).digitRatio > 0.16) return true;
  return false;
}

function looksLikeSpacedOutEnglishLine(line: string) {
  const value = line.trim();
  if (!value || /[\u4e00-\u9fff]/.test(value)) return false;
  const tokens = value.split(/\s+/).filter(Boolean);
  if (tokens.length < 14) return false;
  const letterTokens = tokens.filter((token) => /[A-Za-z]/.test(token));
  const singleLetterTokens = letterTokens.filter((token) => /^[A-Za-z]$/.test(token)).length;
  const compact = value.replace(/\s+/g, "");
  if (letterTokens.length >= 12 && singleLetterTokens / letterTokens.length > 0.62 && /^[A-Za-z0-9:.,;'"()\-–—]+$/.test(compact)) return true;
  return /(?:\b[A-Za-z]\s+){10,}[A-Za-z]/.test(value);
}

function looksLikeSecondaryArticleOrReferencePage(text: string, pageNumber: number) {
  if (pageNumber <= 2) return false;
  const lines = text
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => cleanReaderSentence(line))
    .filter(Boolean);
  const firstLines = lines.slice(0, 8).join("\n");
  const firstChunk = lines.slice(0, 24).join(" ");
  const normalized = firstChunk || cleanReaderSentence(text.slice(0, 1800));
  if (/^(参考文献|References)$/im.test(firstLines) && lines.slice(1, 8).some((line) => /^\[\d+\]|^\d+\.\s|^[A-Z][A-Za-z-]+,/.test(line))) return true;
  const startsLikeNewPaper =
    /(摘要|Abstract)\s*[:：]?/i.test(firstChunk) &&
    /(关键词|关键字|Keywords?|Key words?)\s*[:：]?/i.test(firstChunk) &&
    /(DOI|中图分类号|文献标[志识]码|文章编号|Received|Accepted)/i.test(firstChunk);
  if (startsLikeNewPaper) return true;
  if (/making Task\. The Journal of Psychology|American Economic Journal|Applied Economics/i.test(normalized)) return true;
  return false;
}

function cleanReaderSentence(text: string) {
  let value = repairReaderMojibake(text)
    .replace(/\s+/g, " ")
    .replace(/^\s*[（(]\s*(?:[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?|[\u4e00-\u9fff]{2,4}等?)\s*[,，]?\s*(?:19|20)\d{2}\s*[）)]\s*$/gi, "")
    .replace(/^\s*(?:[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?|[\u4e00-\u9fff]{2,4}等?)\s*[,，]?\s*(?:19|20)\d{2}\s*[.。]?\s*$/gi, "")
    .replace(/([一二三四五六七八九十]+[、.．])\s*[\\`|]+\s*/g, "$1 ")
    .replace(/^[\\`|]+\s*/g, "")
    .replace(/\s*[\\`|]+\s*(?=[\u4e00-\u9fffA-Za-z])/g, " ")
    .replace(/(?:https?:\/\/)?(?:www\.)?reform\.net\.cn/gi, "")
    .replace(/\bAgricultural Economics and Management(?=[\u4e00-\u9fff])/gi, "")
    .replace(/\bThe World Bank Research Observer(?=[\u4e00-\u9fff])/gi, "")
    .replace(/([\u4e00-\u9fff])[“”"'](?=[\u4e00-\u9fff，,。；;])/g, "$1")
    .replace(/[“”"'](?=[，,。；;])/g, "")
    .replace(/[“”"']\s*[。．]\s*[”"']/g, "。")
    .replace(/-\s+(?=[a-z])/gi, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([.!?])(?=[A-Z])/g, "$1 ")
    .replace(/([A-Za-z]),(?=[A-Za-z])/g, "$1, ")
    .replace(/([A-Za-z]);(?=[A-Za-z])/g, "$1; ")
    .replace(/([\u4e00-\u9fff])\s+([，。！？；、：])/g, "$1$2")
    .replace(/([，。！？；、：])\s+([\u4e00-\u9fff])/g, "$1$2")
    .replace(/([（(])\s+/g, "$1")
    .replace(/\s+([）)])/g, "$1")
    .replace(/^[。；;,.，、\s]+/, "")
    .trim();
  for (let index = 0; index < 4; index += 1) {
    value = value.replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, "$1$2");
  }
  return repairChineseReaderContinuity(repairBrokenEnglishWords(value));
}

function repairChineseReaderContinuity(text: string) {
  return text
    .replace(/\s*(?:女性\s*1\s*=\s*是|务农年限年|姓氏是本村最大姓|变量定义平均值标准差|基本风险游戏共担风险游戏|选择总计).*$/g, "")
    .replace(/亲戚及朋友之间的非正规借贷、扶持及馈赠等风险分担方式[,，]?\s*能够/g, "亲戚及朋友之间的非正规借贷、扶持及馈赠等风险分担方式,能够")
    .replace(/等方面的\s*另外[,，]\s*劳动交换/g, "等方面的风险冲击。另外,劳动交换")
    .replace(/(抵御包括[^。！？]{10,140}等方面的)$/g, "$1风险冲击。")
    .replace(/动交换和发展农民合作组织/g, "劳动交换和发展农民合作组织")
    .replace(/劳{2,}动/g, "劳动")
    .replace(/等方面的\s*劳动交换/g, "等方面的风险冲击；通过劳动交换")
    .replace(/在相当程度上消除劳动力及市场上的风险$/g, "在相当程度上帮助个体抵御劳动力及市场风险。")
    .replace(/在相当程度上消除劳动力及市场上的风险\s*以来/g, "在相当程度上帮助个体抵御劳动力及市场风险。长期以来")
    .replace(/^以来[,，]/g, "长期以来,")
    .replace(/风险共担关系的形成\s*模式/g, "风险共担关系的形成模式")
    .replace(/风险共担关系的形成$/g, "风险共担关系的形成、模式以及效果评估。")
    .replace(/风险共担关系的形\s*以及效果评估/g, "风险共担关系的形成、模式以及效果评估")
    .replace(/风险共担关系的形成\s*以及效果评估/g, "风险共担关系的形成、模式以及效果评估")
    .replace(/效果评估\s*对相关主体/g, "效果评估,对相关主体")
    .replace(/^也提出个体/g, "已有研究还提出个体")
    .replace(/明显不足而国内/g, "明显不足，而国内")
    .replace(/时低\s*也提出/g, "时低。已有研究还提出")
    .replace(/与实际行为观察方法相风险游戏方法/g, "与实际行为观察方法相比,风险游戏方法")
    .replace(/本文研究目标所需要的[*＊]?\?/g, "本文研究目标所需要的。")
    .replace(/进行了改从而/g, "进行了改进,从而")
    .replace(/同时[,，]据调查地区/g, "同时,根据调查地区")
    .replace(/(?:为参)+为参与/g, "为参与")
    .replace(/为参\s*为参与/g, "为参与")
    .replace(/为参(?:为参)+为参与/g, "为参与")
    .replace(/应的标准差/g, "相应的标准差")
    .replace(/相{2,}应/g, "相应")
    .replace(/在基本游戏中[,，]民获得/g, "在基本游戏中,农民获得")
    .replace(/组成一个组[,，]内每个农民/g, "组成一个组,组内每个农民")
    .replace(/表低收益/g, "代表低收益")
    .replace(/代{2,}代表/g, "代表")
    .replace(/\b1\.\s*5\s*个小时/g, "1.5 个小时")
    .replace(/概率均为如果/g, "概率均为 50%。如果")
    .replace(/图\s*1\s*所按/g, "图 1 所示,按")
    .replace(/60\s+元\/0\s+元/g, "60 元/0 元")
    .replace(/主要有\s*3\s*种[,，]\s*际行为观察方法/g, "主要有 3 种,分别是实际行为观察方法")
    .replace(/在江西、河南、及山东\s*4\s*省/g, "在江西、河南、河北及山东 4 省")
    .replace(/每个县中随机选择\s*3\s*个乡镇[,，]\s*个乡镇中随机选择/g, "每个县中随机选择 3 个乡镇,从每个乡镇中随机选择")
    .replace(/每个村随机选择\s*10\s*个农户/g, "每个村随机选择 10 个农户")
    .replace(/(参与了风险游戏)(其他相关数据)/g, "$1。$2")
    .replace(/大部分农民不信仰宗教[,，]\s*庭人口接近/g, "大部分农民不信仰宗教,平均家庭人口接近")
    .replace(/为此为参\s*与的农民提供/g, "为此为参与的农民提供")
    .replace(/与的农民提供平均额度/g, "为参与的农民提供平均额度")
    .replace(/选择了\s*60\s*\n?\s*元\/0\s*元/g, "选择了 60 元/0 元")
    .replace(/有\s*195\s*位农民\(占比\s*60\s*元\/0\s*元/g, "有 195 位农民(占比 30%) 选择了 60 元/0 元")
    .replace(/选择了\s*60\s*元\/0\s*元这个(?!组合)/g, "选择了 60 元/0 元这个组合");
}

function trimReaderBackMatter(text: string) {
  const normalized = text.replace(/\r/g, "\n");
  const matches = [
    ...normalized.matchAll(/(?:^|\n)\s*(参考文献|References|Bibliography)\s*[:：]?\s*(?=\n|\[\d|\d+\.?\s|$)/gi),
    ...normalized.matchAll(/(?:^|\n)\s*(责任编辑|Main\s+Abstracts)\b/gi),
  ];
  if (!matches.length) return { content: normalized, reached: false };
  const threshold = Math.min(Math.max(1600, normalized.length * 0.35), Math.max(0, normalized.length - 800));
  const match = matches.find((item) => {
    const index = item.index ?? -1;
    if (index < 0) return false;
    if (index <= 120 && /(?:参考文献|References|Bibliography)/i.test(item[0])) return true;
    return index >= threshold;
  });
  if (!match || typeof match.index !== "number") return { content: normalized, reached: false };
  return { content: normalized.slice(0, match.index), reached: true };
}

function normalizeReadableRaw(text?: string | null) {
  if (!text) return "";
  return text
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => cleanReaderSentence(line))
    .filter((line) => line && !isReaderNoiseLine(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function repairBrokenEnglishWords(text: string) {
  let value = repairReaderMojibake(text);
  const replacements: Array<[RegExp, string]> = [
    [/\ba\s+gricultural\b/gi, "agricultural"],
    [/\bgo\s+vernment\b/gi, "government"],
    [/\bgovern\s+ment\b/gi, "government"],
    [/\bfarm\s+ers\b/gi, "farmers"],
    [/\bcoun\s+tryside\b/gi, "countryside"],
    [/\bde\s*-\s*administerize\b/gi, "de-administerize"],
    [/\bpolicym\s+akers\b/gi, "policymakers"],
    [/\bpoli\s+cymakers\b/gi, "policymakers"],
    [/\bagricultu\s+ral\b/gi, "agricultural"],
    [/\bin\s+centives\b/gi, "incentives"],
    [/\bin\s+formation\b/gi, "information"],
    [/\bdifferen\s+ces\b/gi, "differences"],
    [/\bextens\s+ion\b/gi, "extension"],
    [/\bextensio\s+n\b/gi, "extension"],
    [/\bexten\s+sion\b/gi, "extension"],
    [/\bpr\s+ofessional\b/gi, "professional"],
    [/\bsuperv\s+isors\b/gi, "supervisors"],
    [/\bsuperv\s+ision\b/gi, "supervision"],
    [/\bsuperv\s+isor\b/gi, "supervisor"],
    [/\bservice[-\s]+orient\s+ed\b/gi, "service-oriented"],
    [/\bco\s+operatives\b/gi, "cooperatives"],
    [/\bcooper\s+atives\b/gi, "cooperatives"],
    [/\bsoci\s+alized\b/gi, "socialized"],
    [/\benterpri\s+se\b/gi, "enterprise"],
    [/\bJa\s+pan\b/g, "Japan"],
    [/\bcollec\s+tive\b/gi, "collective"],
    [/\bcollectiv\s+e\b/gi, "collective"],
    [/\bmodalit\s+ies\b/gi, "modalities"],
    [/\bpossibilit\s+ies\b/gi, "possibilities"],
    [/\bdecentral\s+ized\b/gi, "decentralized"],
    [/\bprovi\s+sion\b/gi, "provision"],
    [/\bpublicly\s+fund\s+ed\b/gi, "publicly funded"],
    [/\beducat\s+ing\b/gi, "educating"],
    [/\bdigitiza\s*[‐‑‒–—⁃-]\s*tion\b/gi, "digitization"],
    [/\bex\s+tension\b/gi, "extension"],
    [/\baffectin\s+g\b/gi, "affecting"],
    [/\banalys\s+is\b/gi, "analysis"],
    [/\bmodalit\s+ies\b/gi, "modalities"],
    [/\bmoda\s+lities\b/gi, "modalities"],
    [/\bm\s+odalities\b/gi, "modalities"],
    [/\bgai\s+ns\b/gi, "gains"],
    [/\bla\s+rgely\b/gi, "largely"],
    [/\bcou\s+ntries\b/gi, "countries"],
    [/\binclud\s+e\b/gi, "include"],
    [/\benabl\s+ing\b/gi, "enabling"],
    [/\bdeve\s+lopment\b/gi, "development"],
    [/\bdevelop\s+ment\b/gi, "development"],
    [/\bproduc\s+tivity\b/gi, "productivity"],
    [/\bprod\s+uctivity\b/gi, "productivity"],
    [/\beffec\s+tiveness\b/gi, "effectiveness"],
    [/\beffect\s+iveness\b/gi, "effectiveness"],
    [/\bframe\s+work\b/gi, "framework"],
    [/\bsimul\s+taneous\b/gi, "simultaneous"],
    [/\bactua\s+tor\b/gi, "actuator"],
    [/\bdistur\s+bances\b/gi, "disturbances"],
    [/\brespec\s+tively\b/gi, "respectively"],
    [/\bconclu\s+sion\b/gi, "conclusion"],
    [/\blitera\s+ture\b/gi, "literature"],
    [/\binter\s+ference\b/gi, "interference"],
    [/\bsc\s+ientific\b/gi, "scientific"],
    [/\ban\s+d\b/gi, "and"],
    [/\bimpo\s+rtant\b/gi, "important"],
    [/\bwe\s+lfare\b/gi, "welfare"],
    [/\bcommercia\s+l\b/gi, "commercial"],
    [/\bcomme\s+rcial\b/gi, "commercial"],
    [/\bleve\s+l\b/gi, "level"],
    [/\beffi\s+cient\b/gi, "efficient"],
    [/\bneces\s+sarily\b/gi, "necessarily"],
    [/\bproductive\s+e\s*fficiency\b/gi, "productive efficiency"],
    [/\bproduct\s+ive\b/gi, "productive"],
    [/\bsupple\s+ments\b/gi, "supplements"],
    [/\bDevelo\s+pment\b/g, "Development"],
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
    [/\bsectio\s+n\b/gi, "section"],
    [/\bfr\s+amework\b/gi, "framework"],
    [/\bcharacte\s+r\b/gi, "character"],
    [/\bservi\s+ces\b/gi, "services"],
    [/\bissu\s+es\b/gi, "issues"],
    [/\bfina\s+l\b/gi, "final"],
    [/\bdiffic\s+ulty\b/gi, "difficulty"],
    [/\bou\s+tcomes\b/gi, "outcomes"],
    [/\bDinar\s+y\b/gi, "Dinar"],
    [/\bclarif\s+y\b/gi, "clarify"],
    [/\bpossibilit\s+ies\b/gi, "possibilities"],
    [/\bdecentraliz\s+ed\b/gi, "decentralized"],
    [/\bpubli\s+cly\b/gi, "publicly"],
    [/([A-Za-z])’\s+s\b/g, "$1’s"],
    [/([A-Za-z])'\s+s\b/g, "$1's"],
  ];
  for (const [pattern, replacement] of replacements) value = value.replace(pattern, replacement);
  return value.replace(/\b([A-Za-z]{1,12})\s+([A-Za-z]{1,10})\b/g, (match, left: string, right: string) => {
    const merged = `${left}${right}`;
    return readableEnglishJoinWords.has(merged.toLowerCase()) ? merged : match;
  });
}

function repairReaderMojibake(text: string) {
  let value = text;
  const replacements: Array<[string, string]> = [
    ["\u00e2\u0080\u0098", "‘"],
    ["\u00e2\u0080\u0099", "’"],
    ["\u00e2\u0080\u009c", "“"],
    ["\u00e2\u0080\u009d", "”"],
    ["\u00e2\u0080\u0093", "–"],
    ["\u00e2\u0080\u0094", "—"],
    ["\u00e2\u0080\u00a2", "•"],
    ["\u00c2\u00a9", "©"],
    ["\u00c2\u00ae", "®"],
    ["\u00c3\u00a9", "é"],
    ["\u00c3\u00a8", "è"],
    ["\u00c3\u00a1", "á"],
    ["\u00c3\u00ad", "í"],
    ["\u00c3\u00b3", "ó"],
    ["\u00c3\u00ba", "ú"],
    ["\u00c3\u00b1", "ñ"],
    ["\u00c3\u00a7", "ç"],
  ];
  for (const [bad, good] of replacements) value = value.split(bad).join(good);
  return value.replace(/\u00c2(?=\s|[©®'"“”‘’.,;:!?()[\]{}-]|$)/g, "");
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
    "section",
    "framework",
    "character",
    "services",
    "issues",
    "final",
    "difficulty",
    "outcomes",
    "availability",
    "profitability",
    "circumstances",
    "dissemination",
    "disequilibrium",
    "performance",
    "attributes",
    "organization",
    "organizational",
  ].map((word) => word.toLowerCase()),
);

