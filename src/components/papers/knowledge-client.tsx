"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, FileCheck2, Link2, Plus, Sparkles } from "lucide-react";
import { Badge, Button, Field, Input, PageHeader, Panel, PanelHeader, Select, Textarea } from "@/components/ui";
import type { Paper } from "@/components/papers/types";
import { analyzeClaimTrust } from "@/lib/research-intelligence";

type Claim = {
  id: string;
  title: string;
  topic: string;
  statement: string;
  explanation?: string | null;
  tags?: string | null;
  applicableSection?: string | null;
  evidenceLinks: {
    id: string;
    originalText: string;
    chineseExplanation?: string | null;
    paperPosition?: string | null;
    relevanceNote?: string | null;
    pageNumber?: number | null;
    excerpt?: { id: string; content?: string | null; pageNumber?: number | null } | null;
    paper: Paper;
  }[];
  evidences?: {
    id: string;
    originalText: string;
    explanationZh?: string | null;
    explanationEn?: string | null;
    pageNumber?: number | null;
    writingUse?: string | null;
    credibilityNote?: string | null;
    relationToTopic?: string | null;
    userNote?: string | null;
    excerpt?: { id: string; content?: string | null; pageNumber?: number | null } | null;
    paper: Paper;
  }[];
};

type AiSuggestion = {
  id: string;
  type: string;
  content: string;
  reason?: string | null;
  paperId?: string | null;
  paper?: Paper | null;
};

type EvidencePayload = {
  title?: string;
  topic?: string;
  originalText?: string;
  explanationZh?: string;
  writingUse?: string;
  sourceKind?: string;
  credibilityNote?: string;
};

type SimilarClaimGroup = {
  id: string;
  label: string;
  claims: Claim[];
  evidenceCount: number;
  paperCount: number;
  reason: string;
};

type OrganizePlan = {
  topic: string;
  title: string;
  statement: string;
  explanation: string;
  applicableSection: string;
  tags: string;
  evidenceLinks: {
    paperId: string;
    originalText: string;
    chineseExplanation?: string | null;
    paperPosition?: string | null;
    relevanceNote?: string | null;
  }[];
};

type ClaimMaterialQuality = {
  canDraft: boolean;
  label: string;
  tone: "green" | "amber" | "red";
  reasons: string[];
  nextAction: string;
  usableEvidenceCount: number;
};

type EvidenceFilter = "all" | "strong" | "usable" | "weak" | "merge";

type EvidenceOutputFocus = {
  state: "suggestions" | "merge" | "draft" | "polish" | "collect" | "empty";
  tone: "green" | "amber" | "neutral";
  badge: string;
  title: string;
  summary: string;
  actionLabel: string;
  href: string;
  bullets: string[];
  claim?: Claim;
  profile?: ClaimEvidenceProfile;
};

export function KnowledgeClient() {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [papers, setPapers] = useState<Paper[]>([]);
  const [suggestions, setSuggestions] = useState<AiSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [topicFilter, setTopicFilter] = useState(() => getInitialSearchParam("topic"));
  const [evidenceFilter, setEvidenceFilter] = useState<EvidenceFilter>("all");
  const [acceptedClaimId, setAcceptedClaimId] = useState("");
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  const [showAllClaims, setShowAllClaims] = useState(false);
  const suggestionPanelRef = useRef<HTMLDetailsElement | null>(null);
  const claimsPanelRef = useRef<HTMLDivElement | null>(null);

  const parsedSuggestionItems = useMemo(
    () =>
      suggestions.map((suggestion) => ({
        suggestion,
        payload: normalizePayload(parseSuggestion(suggestion.content)),
      })),
    [suggestions],
  );
  const parsedSuggestions = parsedSuggestionItems.filter((item) => isUsefulPayload(item.payload, item.suggestion.paper?.title));
  const hiddenSuggestionCount = parsedSuggestionItems.length - parsedSuggestions.length;
  const visibleSuggestions = showAllSuggestions ? parsedSuggestions : parsedSuggestions.slice(0, 3);
  const foldedSuggestionCount = Math.max(parsedSuggestions.length - visibleSuggestions.length, 0);

  const topicMatchedClaims = useMemo(() => filterClaimsByTopic(claims, topicFilter), [claims, topicFilter]);
  const similarClaimGroups = useMemo(() => findSimilarClaimGroups(topicMatchedClaims), [topicMatchedClaims]);
  const mergeClaimIds = useMemo(() => new Set(similarClaimGroups.flatMap((group) => group.claims.map((claim) => claim.id))), [similarClaimGroups]);
  const visibleClaims = useMemo(() => filterClaimsByEvidenceStatus(topicMatchedClaims, evidenceFilter, mergeClaimIds), [topicMatchedClaims, evidenceFilter, mergeClaimIds]);
  const visibleClaimCards = useMemo(() => (showAllClaims ? visibleClaims : visibleClaims.slice(0, 12)), [showAllClaims, visibleClaims]);
  const foldedClaimCount = Math.max(visibleClaims.length - visibleClaimCards.length, 0);
  const evidenceCount = topicMatchedClaims.reduce((sum, claim) => sum + getClaimEvidenceItems(claim).length, 0);
  const supportedPaperCount = new Set(topicMatchedClaims.flatMap((claim) => getClaimEvidenceItems(claim).map((link) => link.paper.id))).size;
  const strongClaimCount = topicMatchedClaims.filter((claim) => buildClaimEvidenceProfile(claim).canDraft).length;
  const usableClaimCount = topicMatchedClaims.filter((claim) => getClaimEvidenceItems(claim).length > 0).length;
  const weakClaimCount = topicMatchedClaims.filter((claim) => getClaimEvidenceItems(claim).length === 0).length;
  const mergeClaimCount = mergeClaimIds.size;
  const outputFocus = useMemo(
    () =>
      buildEvidenceOutputFocus({
        claims: topicMatchedClaims,
        suggestionCount: parsedSuggestions.length,
        mergeGroupCount: similarClaimGroups.length,
      }),
    [topicMatchedClaims, parsedSuggestions.length, similarClaimGroups.length],
  );

  async function load() {
    const [claimRes, paperRes, suggestionRes] = await Promise.all([
      fetch("/api/claims"),
      fetch("/api/papers"),
      fetch("/api/ai-suggestions?type=evidence_claim&status=pending"),
    ]);
    setClaims((await claimRes.json()).claims ?? []);
    setPapers((await paperRes.json()).papers ?? []);
    setSuggestions((await suggestionRes.json()).suggestions ?? []);
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetch("/api/claims"), fetch("/api/papers"), fetch("/api/ai-suggestions?type=evidence_claim&status=pending")]).then(
      async ([claimRes, paperRes, suggestionRes]) => {
        if (cancelled) return;
        setClaims((await claimRes.json()).claims ?? []);
        setPapers((await paperRes.json()).papers ?? []);
        setSuggestions((await suggestionRes.json()).suggestions ?? []);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function generateSuggestions() {
    setBusy(true);
    setMessage("正在从已解析文献和摘录里寻找可用证据...");
    const response = await fetch("/api/evidence/suggestions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ limit: 18, targetCreated: 8 }),
    });
    const result = await response.json();
    await load();
    setBusy(false);
    const aiCount = Number(result.createdAiCount ?? result.aiEnhancedCount ?? 0);
    const fallbackCount = Number(result.createdFallbackCount ?? result.fallbackCount ?? 0);
    const skippedCount = Number(result.skippedCount ?? 0);
    const createdCount = Number(result.createdCount ?? 0);
    const hiddenLowQualityCount = Number(result.hiddenLowQualityCount ?? 0);
    const baseMessage =
      result.message ||
      (createdCount > 0
        ? aiCount
          ? `已生成 ${createdCount} 条候选观点，其中 ${aiCount} 条来自真实 AI 精读，${fallbackCount} 条由本地规则兜底。`
          : `已生成 ${createdCount} 条候选观点，当前主要由本地规则兜底。`
        : `没有生成新的候选观点：系统跳过了 ${skippedCount} 条重复或低质量候选，清理了 ${hiddenLowQualityCount} 条不可展示建议。`);
    setMessage(`${baseMessage} 页面已跳到“待确认建议”；请先点“采用这条建议”，再补页码和语境。`);
    requestAnimationFrame(() => suggestionPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function strengthenFromKnowledgeNetwork() {
    setBusy(true);
    setMessage("正在从已完成知识节点中提炼跨文献强证据链...");
    try {
      const response = await fetch("/api/claims/strengthen", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ limit: 6 }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "强证据链生成失败");
      await load();
      setMessage(result.message || "已从知识网络生成强证据链。");
      requestAnimationFrame(() => claimsPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "强证据链生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function createClaim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const paperId = form.get("paperId")?.toString();
    const evidenceLinks = paperId
      ? [
          {
            paperId,
            originalText: form.get("originalText"),
            chineseExplanation: form.get("chineseExplanation"),
            explanationEn: form.get("explanationEn"),
            pageNumber: form.get("pageNumber"),
            paperPosition: form.get("paperPosition"),
            credibilityNote: form.get("credibilityNote"),
            relevanceNote: form.get("relevanceNote"),
            userNote: form.get("userNote"),
          },
        ]
      : [];
    setBusy(true);
    const response = await fetch("/api/claims", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic: form.get("topic"),
        title: form.get("title"),
        statement: form.get("statement"),
        explanation: form.get("explanation"),
        tags: form.get("tags"),
        applicableSection: form.get("applicableSection"),
        evidenceLinks,
      }),
    });
    setBusy(false);
    if (response.ok) {
      formElement.reset();
      setMessage("证据链已保存。");
      await load();
    }
  }

  async function acceptSuggestion(suggestion: AiSuggestion, payload: EvidencePayload) {
    if (!suggestion.paperId || !payload.originalText) return;
    setBusy(true);
    const claimResponse = await fetch("/api/claims", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic: payload.topic || topicFromPaperTitle(suggestion.paper?.title),
        title: payload.title || makeClaimTitle(payload.originalText),
        statement: payload.title || makeClaimTitle(payload.originalText),
        explanation: payload.explanationZh || "由系统推荐并经用户确认加入。正式写作前仍需核对页码和语境。",
        applicableSection: payload.writingUse || "文献综述",
        tags: "用户确认,需核页码",
        evidenceLinks: [
          {
            paperId: suggestion.paperId,
            originalText: payload.originalText,
            chineseExplanation: payload.explanationZh || "",
            paperPosition: payload.writingUse || "文献综述",
            relevanceNote: "系统推荐后由用户确认加入，仍需核对原文页码。",
          },
        ],
      }),
    });
    const created = await claimResponse.json().catch(() => ({}));
    await fetch("/api/ai-suggestions", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: suggestion.id, status: "accepted" }),
    });
    setBusy(false);
    const nextClaimId = String(created?.claim?.id || "");
    setAcceptedClaimId(nextClaimId);
    setEvidenceFilter("all");
    setMessage("已采用建议，并生成正式证据链卡片。请在下方核对原文、补页码，再决定能否写入综述。");
    await load();
    requestAnimationFrame(() => {
      const target = nextClaimId ? document.getElementById(`claim-${nextClaimId}`) : null;
      if (nextClaimId) window.history.replaceState(null, "", `#claim-${nextClaimId}`);
      (target || claimsPanelRef.current)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  async function acceptVisibleSuggestions() {
    const suggestionIds = visibleSuggestions.map((item) => item.suggestion.id);
    if (!suggestionIds.length) return;
    setBusy(true);
    setMessage(`正在把 ${suggestionIds.length} 条高质量候选证据转成正式证据链卡片...`);
    const response = await fetch("/api/claims/from-suggestions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ suggestionIds }),
    });
    const result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(result?.error || "批量采用失败，请稍后再试。");
      return;
    }
    const firstClaimId = String(result.created?.[0]?.id || "");
    setAcceptedClaimId(firstClaimId);
    setEvidenceFilter("all");
    setMessage(result.message || "已生成证据链卡片。下一步请核对原文页码和语境。");
    await load();
    requestAnimationFrame(() => {
      const target = firstClaimId ? document.getElementById(`claim-${firstClaimId}`) : null;
      if (firstClaimId) window.history.replaceState(null, "", `#claim-${firstClaimId}`);
      (target || claimsPanelRef.current)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  async function confirmOrganizedGroup(group: SimilarClaimGroup, plan: OrganizePlan) {
    setBusy(true);
    setMessage("正在生成上位观点，并把这一组原文证据挂上去...");
    const response = await fetch("/api/claims", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(plan),
    });
    const result = await response.json();
    setBusy(false);

    if (!response.ok) {
      setMessage(result?.error || "整理失败，请稍后再试。");
      return null;
    }

    const nextClaimId = String(result.claim?.id || "");
    setAcceptedClaimId(nextClaimId);
    updateTopicFilter(plan.topic);
    setEvidenceFilter("all");
    setMessage(`已整理成上位观点：“${result.claim?.title || plan.title}”。页面已跳到新证据链卡片，原有观点和原文证据都已保留。`);
    await load();
    requestAnimationFrame(() => {
      const target = nextClaimId ? document.getElementById(`claim-${nextClaimId}`) : null;
      if (nextClaimId) window.history.replaceState(null, "", `#claim-${nextClaimId}`);
      (target || claimsPanelRef.current)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return { id: result.claim?.id as string | undefined, title: result.claim?.title as string | undefined };
  }

  function updateTopicFilter(next: string) {
    setTopicFilter(next);
    setShowAllClaims(false);
  }

  function updateEvidenceFilter(next: EvidenceFilter) {
    setEvidenceFilter(next);
    setShowAllClaims(false);
  }

  return (
    <>
      <PageHeader
        eyebrow="观点证据链"
        title="把原文证据变成综述材料"
        description="这里把摘录整理成“观点、原文、中文解释、来源文献、适用位置”。AI 只能生成候选观点，你确认后才进入正式证据链和综述素材。"
        actions={
          <>
            <a href="/api/export/evidence">
              <Button variant="secondary">
                <Download className="h-4 w-4" aria-hidden />
                Markdown
              </Button>
            </a>
            <a href="/api/export/evidence?format=csv">
              <Button variant="secondary">
                <Download className="h-4 w-4" aria-hidden />
                CSV
              </Button>
            </a>
            <Button onClick={generateSuggestions} disabled={busy || !papers.length}>
              <Sparkles className="h-4 w-4" aria-hidden />
              {busy ? "正在精读" : "AI 精读推荐"}
            </Button>
            <Button onClick={strengthenFromKnowledgeNetwork} disabled={busy} variant="secondary">
              <Link2 className="h-4 w-4" aria-hidden />
              从知识网络生成强证据链
            </Button>
          </>
        }
      />

      <EvidenceCommandBar
        suggestionCount={parsedSuggestions.length}
        strongClaimCount={strongClaimCount}
        usableClaimCount={usableClaimCount}
        weakClaimCount={weakClaimCount}
        mergeGroupCount={similarClaimGroups.length}
        evidenceCount={evidenceCount}
        busy={busy}
        onGenerate={generateSuggestions}
      />

      <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-5">
          <Panel className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18212f]">
              <FileCheck2 className="h-4 w-4 text-[#0f766e]" aria-hidden />
              这个页面只做两件事
            </div>
            <p className="mt-2 text-sm leading-6 text-[#667085]">
              先确认一条“观点-原文-来源”，再决定它能不能写进引言、文献综述、理论机制或讨论。没有原文支撑的观点先不要进入正式材料。
            </p>
          </Panel>

          <Panel className="p-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <MiniStat label="观点" value={topicMatchedClaims.length} />
              <MiniStat label="证据" value={evidenceCount} />
              <MiniStat label="文献" value={supportedPaperCount} />
            </div>
            <div className="mt-4 rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 text-sm leading-6 text-[#667085]">
              建议流程：先生成推荐证据，确认可靠的原文句，再补充页码、解释和写作用途。
            </div>
          </Panel>

          <Panel className="p-4">
            <div className="text-sm font-semibold text-[#18212f]">先处理哪一类</div>
            <p className="mt-1 text-xs leading-5 text-[#667085]">准备写综述时看“可写综述”；整理材料时看“待补证据”和“可合并”。</p>
            <div className="mt-3 grid gap-2">
              <EvidenceFilterButton active={evidenceFilter === "all"} label="全部观点" count={topicMatchedClaims.length} onClick={() => updateEvidenceFilter("all")} />
              <EvidenceFilterButton active={evidenceFilter === "strong"} label="可写综述" count={strongClaimCount} onClick={() => updateEvidenceFilter("strong")} />
              <EvidenceFilterButton active={evidenceFilter === "usable"} label="有证据待打磨" count={Math.max(usableClaimCount - strongClaimCount, 0)} onClick={() => updateEvidenceFilter("usable")} />
              <EvidenceFilterButton active={evidenceFilter === "weak"} label="待补证据" count={weakClaimCount} onClick={() => updateEvidenceFilter("weak")} />
              <EvidenceFilterButton active={evidenceFilter === "merge"} label="可合并观点" count={mergeClaimCount} onClick={() => updateEvidenceFilter("merge")} />
            </div>
          </Panel>

          <details className="rounded-md border border-[#d9ded7] bg-white">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">手动新建证据链（高级）</summary>
            <form onSubmit={createClaim} className="space-y-3 border-t border-[#e4e7e2] p-4">
              <Field label="研究主题">
                <Input name="topic" required placeholder="数字经济与知识溢出" />
              </Field>
              <Field label="观点标题">
                <Input name="title" required placeholder="数字经济降低知识传播成本" />
              </Field>
              <Field label="观点">
                <Textarea name="statement" required rows={3} />
              </Field>
              <Field label="支撑文献">
                <Select name="paperId">
                  <option value="">暂不关联</option>
                  {papers.map((paper) => (
                    <option key={paper.id} value={paper.id}>
                      {paper.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="原文语句">
                <Textarea name="originalText" rows={4} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="适用位置">
                  <Select name="applicableSection" defaultValue="文献综述">
                    <option>引言</option>
                    <option>理论机制</option>
                    <option>文献综述</option>
                    <option>方法说明</option>
                    <option>讨论部分</option>
                  </Select>
                </Field>
                <Field label="页码">
                  <Input name="pageNumber" type="number" />
                </Field>
              </div>
              <Field label="中文解释">
                <Textarea name="chineseExplanation" rows={3} />
              </Field>
              <details className="rounded-md border border-[#e4e7e2]">
                <summary className="cursor-pointer px-3 py-2 text-sm text-[#475467]">补充信息</summary>
                <div className="space-y-3 border-t border-[#e4e7e2] p-3">
                  <Field label="观点解释">
                    <Textarea name="explanation" rows={3} />
                  </Field>
                  <Field label="标签">
                    <Input name="tags" />
                  </Field>
                  <Field label="写作用途">
                    <Input name="paperPosition" placeholder="引言 / 文献综述" />
                  </Field>
                  <Field label="与研究主题的关系">
                    <Input name="relevanceNote" />
                  </Field>
                  <Field label="可信度备注">
                    <Input name="credibilityNote" />
                  </Field>
                  <Field label="英文解释">
                    <Textarea name="explanationEn" rows={3} />
                  </Field>
                  <Field label="用户笔记">
                    <Textarea name="userNote" rows={3} />
                  </Field>
                </div>
              </details>
              <Button disabled={busy} className="w-full">
                <Plus className="h-4 w-4" aria-hidden />
                保存证据链
              </Button>
            </form>
          </details>
        </aside>

        <main className="space-y-5">
          <Panel className="p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm text-[#667085]">
              <Badge tone="green">待确认 {parsedSuggestions.length}</Badge>
              {hiddenSuggestionCount > 0 ? <Badge tone="amber">已隐藏低质量推荐 {hiddenSuggestionCount}</Badge> : null}
              {message ? <span>{message}</span> : <span>推荐只会作为候选，确认前不会写入正式证据链。</span>}
            </div>
          </Panel>

          <EvidenceWorkbenchPanel
            claimCount={visibleClaims.length}
            evidenceCount={evidenceCount}
            strongClaimCount={strongClaimCount}
            usableClaimCount={usableClaimCount}
            weakClaimCount={weakClaimCount}
            mergeGroupCount={similarClaimGroups.length}
            activeFilter={evidenceFilter}
          />

          <EvidenceOutputPreviewPanel focus={outputFocus} />

          {similarClaimGroups.length ? <SimilarClaimsPanel groups={similarClaimGroups} busy={busy} onConfirm={confirmOrganizedGroup} /> : null}

          <details id="evidence-suggestions" ref={suggestionPanelRef} className="scroll-mt-6 rounded-md border border-[#d9ded7] bg-white" open={!visibleClaims.length}>
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">
              推荐证据收件箱
              <span className="ml-2 rounded bg-[#fff1c2] px-2 py-0.5 text-xs text-[#92400e]">{parsedSuggestions.length} 条候选</span>
            </summary>
            <div className="border-t border-[#e4e7e2]">
              <Panel className="border-0 shadow-none">
              <PanelHeader
                title="第 1 步：确认系统推荐的可用证据"
                action={
                  <div className="flex flex-wrap gap-2">
                    {visibleSuggestions.length ? (
                      <Button type="button" onClick={acceptVisibleSuggestions} disabled={busy}>
                        <Check className="h-4 w-4" aria-hidden />
                        批量采用当前可见
                      </Button>
                    ) : null}
                    {foldedSuggestionCount || showAllSuggestions ? (
                      <Button type="button" variant="secondary" onClick={() => setShowAllSuggestions((value) => !value)}>
                        {showAllSuggestions ? "收起候选" : `展开其余 ${foldedSuggestionCount} 条`}
                      </Button>
                    ) : null}
                  </div>
                }
              />
            <div className="mx-4 mt-4 rounded-md border border-[#d7eee7] bg-[#f3fbf8] p-3 text-sm leading-6 text-[#0f766e]">
              <div className="font-semibold text-[#18212f]">这一栏只做一件事：把候选证据变成可追溯材料</div>
              <p className="mt-1">
                先看“建议观点”和“AI 概括”是否像一个学术判断；再点“先打开原文核对”查看语境；确认无误后点“确认并生成证据链卡片”。确认前不会进入正式证据链，也不会影响综述素材。
              </p>
            </div>
            <div className="grid gap-3 p-4 lg:grid-cols-2">
              {visibleSuggestions.map(({ suggestion, payload }) => (
                <SuggestionCard
                  key={suggestion.id}
                  suggestion={suggestion}
                  payload={payload}
                  busy={busy}
                  onAccept={() => acceptSuggestion(suggestion, payload)}
                />
              ))}
              {!parsedSuggestions.length ? (
                <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-5 text-sm leading-6 text-[#667085] lg:col-span-2">
                  暂无可用推荐。点击“AI 精读推荐”，系统会优先调用真实 AI 生成“学术判断 + 原文证据 + 中文解释”，模型不可用时才使用本地规则兜底。
                </div>
              ) : null}
            </div>
              </Panel>
            </div>
          </details>

          <div id="evidence-claims" ref={claimsPanelRef} className="scroll-mt-6 space-y-4">
            {topicFilter ? (
              <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold text-[#18212f]">正在整理：{topicFilter}</div>
                  <p className="mt-1 text-xs leading-5 text-[#667085]">只显示与这个主题、观点或证据文本相关的证据链。当前筛选：{evidenceFilterLabel(evidenceFilter)}。</p>
                </div>
                <Button type="button" variant="secondary" onClick={() => updateTopicFilter("")}>
                  显示全部
                </Button>
              </Panel>
            ) : null}
            {visibleClaims.length > 12 ? (
              <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold text-[#18212f]">当前筛选共有 {visibleClaims.length} 条证据链</div>
                  <p className="mt-1 text-xs leading-5 text-[#667085]">
                    默认先显示 12 条，避免一屏塞满。建议先处理可写综述、可合并观点和待补证据，再展开全部。
                  </p>
                </div>
                <Button type="button" variant="secondary" onClick={() => setShowAllClaims((value) => !value)}>
                  {showAllClaims ? "收起证据链" : `展开其余 ${foldedClaimCount} 条`}
                </Button>
              </Panel>
            ) : null}
            {visibleClaimCards.map((claim) => (
              <ClaimCard key={claim.id} claim={claim} highlight={acceptedClaimId === claim.id} />
            ))}
            {visibleClaims.length === 0 ? (
              <Panel className="p-8 text-sm leading-6 text-[#667085]">
                {topicFilter
                  ? `没有找到与“${topicFilter}”和“${evidenceFilterLabel(evidenceFilter)}”同时匹配的证据链。可以切回“全部观点”，或从阅读页保存关键句。`
                  : `当前筛选“${evidenceFilterLabel(evidenceFilter)}”下没有卡片。建议切回“全部观点”，或先生成推荐证据。确认后这里会生成可编辑综述段落，并提供复制段落入口。`}
              </Panel>
            ) : null}
          </div>
        </main>
      </div>
    </>
  );
}

function getInitialSearchParam(name: string) {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get(name) ?? "";
}

function filterClaimsByTopic(claims: Claim[], topic: string) {
  const query = topic.trim().toLowerCase();
  if (!query) return claims;
  return claims.filter((claim) =>
    [claim.topic, claim.title, claim.statement, claim.explanation, claim.tags, claim.applicableSection, ...getClaimEvidenceItems(claim).flatMap((link) => [link.originalText, link.chineseExplanation, link.paper.title])]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query)),
  );
}

function filterClaimsByEvidenceStatus(claims: Claim[], filter: EvidenceFilter, mergeClaimIds: Set<string>) {
  if (filter === "all") return claims;
  return claims.filter((claim) => {
    const profile = buildClaimEvidenceProfile(claim);
    if (filter === "strong") return profile.canDraft;
    if (filter === "usable") return profile.items.length > 0 && !profile.canDraft;
    if (filter === "weak") return profile.items.length === 0;
    if (filter === "merge") return mergeClaimIds.has(claim.id);
    return true;
  });
}

function evidenceFilterLabel(filter: EvidenceFilter) {
  const labels: Record<EvidenceFilter, string> = {
    all: "全部观点",
    strong: "可写综述",
    usable: "有证据待打磨",
    weak: "待补证据",
    merge: "可合并观点",
  };
  return labels[filter];
}

function EvidenceCommandBar({
  suggestionCount,
  strongClaimCount,
  usableClaimCount,
  weakClaimCount,
  mergeGroupCount,
  evidenceCount,
  busy,
  onGenerate,
}: {
  suggestionCount: number;
  strongClaimCount: number;
  usableClaimCount: number;
  weakClaimCount: number;
  mergeGroupCount: number;
  evidenceCount: number;
  busy: boolean;
  onGenerate: () => void;
}) {
  const state =
    strongClaimCount > 0
      ? {
          badge: "可以写素材",
          title: `${strongClaimCount} 条观点已经具备强证据基础`,
          text: suggestionCount
            ? `先使用已确认的强证据观点；${suggestionCount} 条候选推荐已放进收件箱，稍后再确认。`
            : "可以先复制综述素材草稿，但正式写入论文前仍要回原文核对页码和语境。",
          actionLabel: "看可写观点",
          href: "#evidence-claims",
          tone: "green" as const,
        }
      : usableClaimCount > 0
        ? {
            badge: "继续打磨",
            title: `${usableClaimCount} 条观点已有证据，但还不够稳`,
            text: suggestionCount
              ? `先补页码、中文解释和第二篇文献支撑；${suggestionCount} 条候选推荐可以稍后再处理。`
              : "优先补页码、中文解释和第二篇文献支撑，再进入综述素材。",
            actionLabel: "去打磨证据",
            href: "#evidence-claims",
            tone: "amber" as const,
          }
        : mergeGroupCount > 0
        ? {
            badge: "先整理重复",
            title: `有 ${mergeGroupCount} 组相似观点可以收束`,
            text: "先把重复或相近观点整理成上位观点，避免综述里同一个意思重复出现。",
            actionLabel: "看合并方案",
            href: "#evidence-claims",
            tone: "amber" as const,
          }
        : suggestionCount > 0
          ? {
              badge: "先确认推荐",
              title: `有 ${suggestionCount} 条候选证据等你判断`,
              text: "先看 AI 概括、原文证据和中文解释。确认后才会进入正式证据链；不确定的先不要采用。",
              actionLabel: "去确认推荐",
              href: "#evidence-suggestions",
              tone: "amber" as const,
            }
          : weakClaimCount > 0
              ? {
                  badge: "先补原文",
                  title: `${weakClaimCount} 条观点缺少原文证据`,
                  text: "这些观点不能直接写进综述。先回阅读页选中完整原文句，保存为摘录。",
                  actionLabel: "去阅读摘证",
                  href: "/reader",
                  tone: "amber" as const,
                }
              : {
                  badge: "先生成候选",
                  title: "还没有可整理的证据链",
                  text: "先让系统从已上传文献和摘录里找候选观点。真实 AI 不可用时会明确提示本地兜底。",
                  actionLabel: "AI 精读推荐",
                  href: "",
                  tone: "neutral" as const,
                };

  return (
    <Panel className="mb-5 border-[#bfe8d8] bg-[#f7fffb] p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={state.tone}>{state.badge}</Badge>
            <Badge>{evidenceCount} 条原文证据</Badge>
          </div>
          <h2 className="mt-2 text-lg font-semibold text-[#18212f]">{state.title}</h2>
          <p className="mt-1 max-w-4xl text-sm leading-6 text-[#667085]">{state.text}</p>
        </div>
        {state.href ? (
          <a href={state.href} className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
            {state.actionLabel}
          </a>
        ) : (
          <Button type="button" disabled={busy} onClick={onGenerate}>
            <Sparkles className="h-4 w-4" aria-hidden />
            {busy ? "正在生成" : state.actionLabel}
          </Button>
        )}
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-4">
        <MiniStat label="候选推荐" value={suggestionCount} />
        <MiniStat label="可写观点" value={strongClaimCount} />
        <MiniStat label="待打磨" value={Math.max(usableClaimCount - strongClaimCount, 0)} />
        <MiniStat label="待补证据" value={weakClaimCount} />
      </div>
    </Panel>
  );
}

function buildEvidenceWorkbenchNextAction({
  strongClaimCount,
  weakClaimCount,
  mergeGroupCount,
  activeFilter,
}: {
  strongClaimCount: number;
  weakClaimCount: number;
  mergeGroupCount: number;
  activeFilter: EvidenceFilter;
}) {
  if (activeFilter === "strong" && strongClaimCount > 0) return "打开可写观点卡片，复制综述素材前先回原文核验页码。";
  if (activeFilter === "merge" && mergeGroupCount > 0) return "先看整理方案，确认后生成上位观点，原证据会保留。";
  if (activeFilter === "weak" && weakClaimCount > 0) return "从阅读页选中完整原文句，补页码和中文解释。";
  if (mergeGroupCount > 0) return "优先整理相似观点，减少重复卡片对综述判断的干扰。";
  if (strongClaimCount > 0) return "优先把强证据观点复制到综述素材，再逐条核对原文。";
  return "先生成推荐证据，或从阅读页保存关键句。";
}

function EvidenceFilterButton({ active, label, count, onClick }: { active: boolean; label: string; count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-sm transition ${
        active ? "border-[#8fd8c4] bg-[#e8f7f2] text-[#0f766e]" : "border-[#e4e7e2] bg-white text-[#344054] hover:bg-[#f8faf7]"
      }`}
    >
      <span className="font-medium">{label}</span>
      <span className="rounded bg-[#f2f4ef] px-2 py-0.5 text-xs text-[#667085]">{count}</span>
    </button>
  );
}

function EvidenceWorkbenchPanel({
  claimCount,
  evidenceCount,
  strongClaimCount,
  usableClaimCount,
  weakClaimCount,
  mergeGroupCount,
  activeFilter,
}: {
  claimCount: number;
  evidenceCount: number;
  strongClaimCount: number;
  usableClaimCount: number;
  weakClaimCount: number;
  mergeGroupCount: number;
  activeFilter: EvidenceFilter;
}) {
  const readiness = claimCount ? Math.round(((usableClaimCount * 0.45 + strongClaimCount * 0.35 + Math.min(evidenceCount, claimCount * 3) / Math.max(claimCount * 3, 1) * claimCount * 0.2) / claimCount) * 100) : 0;
  const tone = readiness >= 75 ? "green" : readiness >= 45 ? "amber" : "red";
  const nextAction = buildEvidenceWorkbenchNextAction({ strongClaimCount, weakClaimCount, mergeGroupCount, activeFilter });
  return (
    <Panel className="p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[#18212f]">证据链现在能帮你写什么？</h2>
            <Badge tone={tone}>可用度 {readiness}</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">
            证据链不是收藏夹。它应该告诉你：哪些观点已有足够支撑，哪些只能作为待验证想法，哪些相似观点需要合并成一个上位观点。
          </p>
          <p className="mt-2 text-sm leading-6 text-[#667085]">
            加入证据后，每条观点都会出现“可编辑综述段落”和“复制段落”，方便直接进入文献综述草稿。
          </p>
          <div className="mt-3 rounded-md border border-[#d7eee7] bg-[#f3fbf8] px-3 py-2 text-sm leading-6 text-[#0f766e]">
            当前模式：{evidenceFilterLabel(activeFilter)}。下一步：{nextAction}
          </div>
        </div>
        <div className="grid min-w-[260px] grid-cols-3 gap-2 text-center">
          <MiniStat label="可用观点" value={usableClaimCount} />
          <MiniStat label="强证据" value={strongClaimCount} />
          <MiniStat label="待补证" value={weakClaimCount} />
        </div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <EvidencePlanBlock
          title="可以先写入综述"
          value={strongClaimCount ? `${strongClaimCount} 条观点已有 3 条及以上证据，适合整理成综述段落的主干。` : "暂时还没有强证据观点，先确认推荐证据或从阅读页补摘录。"}
        />
        <EvidencePlanBlock
          title="需要继续补证据"
          value={weakClaimCount ? `${weakClaimCount} 条观点还没有原文证据，不建议写成确定结论。` : "所有观点至少已有一条来源证据，可以继续提高证据密度。"}
        />
        <EvidencePlanBlock
          title="需要整理合并"
          value={mergeGroupCount ? `${mergeGroupCount} 组观点可能重复，可合并成上位观点，再保留不同文献的证据。` : "暂未发现明显重复观点，结构比较清楚。"}
        />
      </div>
    </Panel>
  );
}

function EvidenceOutputPreviewPanel({ focus }: { focus: EvidenceOutputFocus }) {
  const preview = focus.claim ? buildClaimReviewParagraph(focus.claim) : "";
  return (
    <Panel className="border-[#cfe5df] bg-[#fbfffd] p-4">
      <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={focus.tone}>{focus.badge}</Badge>
            {focus.profile ? <Badge tone={focus.profile.tone}>{focus.profile.label}</Badge> : null}
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[#18212f]">整理完以后能得到什么？</h2>
          <p className="mt-2 text-sm leading-6 text-[#667085]">
            证据链的最终用途不是多存几个句子，而是把“观点、原文、解释、来源、写作位置”压成一条可复核的综述素材。系统现在会先挑出最值得处理的一项。
          </p>
          <div className="mt-4 rounded-md border border-[#d7eee7] bg-white p-3">
            <h3 className="text-base font-semibold text-[#18212f]">{focus.title}</h3>
            <p className="mt-2 text-sm leading-6 text-[#344054]">{focus.summary}</p>
            <ul className="mt-3 space-y-1 text-sm leading-6 text-[#667085]">
              {focus.bullets.map((item) => (
                <li key={item}>- {item}</li>
              ))}
            </ul>
            <Link href={focus.href} className="mt-4 inline-flex min-h-10 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
              {focus.actionLabel}
            </Link>
          </div>
        </div>

        <div className="rounded-md border border-[#e4e7e2] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#18212f]">可交付物预览</h3>
              <p className="mt-1 text-xs leading-5 text-[#667085]">只有证据足够的观点才会显示综述段落；证据不足时只显示下一步处理清单。</p>
            </div>
            {focus.profile ? (
              <div className="grid grid-cols-3 gap-2 text-center">
                <MiniStat label="证据" value={focus.profile.items.length} />
                <MiniStat label="文献" value={focus.profile.paperCount} />
                <MiniStat label="用途" value={focus.profile.canDraft ? 1 : 0} />
              </div>
            ) : null}
          </div>
          {preview ? (
            <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 text-sm leading-6 text-[#344054]">
              {preview}
            </pre>
          ) : (
            <div className="mt-3 rounded-md border border-[#f0d698] bg-[#fffaf0] p-3 text-sm leading-6 text-[#92400e]">
              当前还没有足够的正式证据链。请先确认 AI 推荐、从阅读页保存原文句，或整理重复观点。系统不会把缺证据的内容伪装成综述结论。
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}

function buildEvidenceOutputFocus({
  claims,
  suggestionCount,
  mergeGroupCount,
}: {
  claims: Claim[];
  suggestionCount: number;
  mergeGroupCount: number;
}): EvidenceOutputFocus {
  const profiled = claims
    .map((claim) => ({ claim, profile: buildClaimEvidenceProfile(claim) }))
    .sort((left, right) => Number(right.profile.canDraft) - Number(left.profile.canDraft) || right.profile.items.length - left.profile.items.length || right.profile.paperCount - left.profile.paperCount);
  const draftable = profiled.find((item) => item.profile.canDraft);
  const usable = profiled.find((item) => item.profile.items.length > 0);
  const weak = profiled.find((item) => item.profile.items.length === 0);

  if (draftable) {
    return {
      state: "draft",
      tone: "green",
      badge: "可产出素材",
      title: `可以先写：${displayClaimTitle(draftable.claim)}`,
      summary: `这条观点已有 ${draftable.profile.items.length} 条证据，涉及 ${draftable.profile.paperCount} 篇文献，适合先生成一段可复核的综述素材。${suggestionCount ? `另外还有 ${suggestionCount} 条候选推荐，已放入收件箱，稍后再确认。` : ""}`,
      actionLabel: "打开这条观点卡",
      href: `#claim-${draftable.claim.id}`,
      claim: draftable.claim,
      profile: draftable.profile,
      bullets: buildEvidenceFocusBullets(draftable.claim, draftable.profile),
    };
  }

  if (mergeGroupCount > 0) {
    return {
      state: "merge",
      tone: "amber",
      badge: `${mergeGroupCount} 组待整理`,
      title: "先把重复观点收束成上位观点",
      summary: "多条相近观点会让综述变散。建议先合并为一个上位判断，再保留每篇文献的原文证据。",
      actionLabel: "去整理相似观点",
      href: "#similar-claims",
      bullets: ["合并不会删除原观点和原证据。", "合并后会形成更适合写综述的小论点。", "正式写作前仍需逐条核对页码和语境。"],
    };
  }

  if (usable) {
    return {
      state: "polish",
      tone: "amber",
      badge: "待打磨",
      title: `先核验：${displayClaimTitle(usable.claim)}`,
      summary: "这条观点已经有原文来源，但证据密度、页码、解释或观点标题还不够稳，暂时不建议写成确定综述结论。",
      actionLabel: "打开待核验观点",
      href: `#claim-${usable.claim.id}`,
      claim: usable.claim,
      profile: usable.profile,
      bullets: buildEvidenceFocusBullets(usable.claim, usable.profile),
    };
  }

  if (suggestionCount > 0) {
    return {
      state: "suggestions",
      tone: "amber",
      badge: `${suggestionCount} 条候选`,
      title: "先把候选证据变成正式证据链",
      summary: "系统已经从文献或摘录里找到了候选观点。确认前它们不会进入正式证据链，也不会进入综述素材。",
      actionLabel: "去确认候选证据",
      href: "#evidence-suggestions",
      bullets: ["先看 AI 概括是否像一个学术判断。", "再检查原文证据是否完整、是否能回到 PDF。", "确认后会生成观点卡，并保留来源文献。"],
    };
  }

  if (weak) {
    return {
      state: "collect",
      tone: "amber",
      badge: "缺原文",
      title: `先补证据：${displayClaimTitle(weak.claim)}`,
      summary: "这条观点目前只是一个想法或标签，没有原文句支撑。它可以保留为线索，但不能进入正式综述材料。",
      actionLabel: "去阅读页补摘录",
      href: "/reader",
      claim: weak.claim,
      profile: weak.profile,
      bullets: buildEvidenceFocusBullets(weak.claim, weak.profile),
    };
  }

  return {
    state: "empty",
    tone: "neutral",
    badge: "从阅读开始",
    title: "还没有证据链素材",
    summary: "请先上传并阅读文献，在阅读页选中一段关键原文，保存为摘录或候选证据。",
    actionLabel: "去阅读文献",
    href: "/library",
    bullets: ["先不要急着生成综述。", "先保存能说明观点的原文句。", "证据链会把原文、解释、来源和用途连起来。"],
  };
}

function buildEvidenceFocusBullets(claim: Claim, profile: ClaimEvidenceProfile) {
  const section = claim.applicableSection || profile.mainUse || "文献综述";
  const sourceHint = profile.items.length ? `支撑来源：${profile.items.length} 条原文证据，${profile.paperCount} 篇文献。` : "支撑来源：尚缺原文证据。";
  const useHint = `写作位置：优先用于“${section}”。`;
  const actionHint = `下一步：${profile.nextAction}`;
  return [sourceHint, useHint, actionHint];
}

function SimilarClaimsPanel({
  groups,
  busy,
  onConfirm,
}: {
  groups: SimilarClaimGroup[];
  busy: boolean;
  onConfirm: (group: SimilarClaimGroup, plan: OrganizePlan) => Promise<{ id?: string; title?: string } | null>;
}) {
  const [openGroupId, setOpenGroupId] = useState("");
  const [done, setDone] = useState<Record<string, { id?: string; title?: string }>>({});

  return (
    <Panel id="similar-claims" className="scroll-mt-6 p-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[#18212f]">相似观点整理台</h2>
          <p className="mt-1 text-sm leading-6 text-[#667085]">
            这里专门解决“观点太多、意思重复、不知道怎么写综述”的问题。先生成整理预览，看系统准备把哪些观点收束成一个上位判断；确认后才会新增上位观点，原观点和原证据不会被删除。
          </p>
        </div>
        <Badge tone="amber">{groups.length} 组待整理</Badge>
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {groups.map((group) => {
          const plan = buildOrganizePlan(group);
          const isOpen = openGroupId === group.id;
          const doneResult = done[group.id];
          return (
            <div key={group.id} className={`rounded-md border p-3 ${doneResult ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f0d698] bg-[#fffaf0]"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={doneResult ? "green" : "amber"}>{doneResult ? "已整理" : "建议合并"}</Badge>
                <Badge>{group.paperCount} 篇文献</Badge>
                <Badge>{group.evidenceCount} 条证据</Badge>
              </div>
              <h3 className="mt-2 line-clamp-2 text-sm font-semibold text-[#18212f]">{group.label}</h3>
              <p className="mt-1 text-xs leading-5 text-[#667085]">{group.reason}</p>
              <div className="mt-3 space-y-2">
                {group.claims.slice(0, 3).map((claim) => (
                  <div key={claim.id} className="rounded bg-white px-3 py-2 text-xs leading-5 text-[#475467]">
                    <span className="font-semibold text-[#18212f]">{displayClaimTitle(claim)}</span>
                    <span className="block">
                      {getClaimEvidenceItems(claim).length} 条证据 · {claim.applicableSection || "用途待补"}
                    </span>
                  </div>
                ))}
              </div>

              {isOpen ? (
                <div className="mt-3 rounded-md border border-[#d9ded7] bg-white p-3 text-xs leading-5 text-[#475467]">
                  <div className="font-semibold text-[#18212f]">第 1 步：整理结果预览</div>
                  <div className="mt-2 rounded-md bg-[#f8faf7] px-3 py-2">
                    <div className="font-semibold text-[#0f766e]">{plan.title}</div>
                    <p className="mt-1">{plan.statement}</p>
                  </div>
                  <div className="mt-2 rounded-md border border-[#d7eee7] bg-[#f3fbf8] px-3 py-2">
                    <div className="font-semibold text-[#18212f]">整理成什么</div>
                    <p className="mt-1">{buildOrganizeResultExplanation(group, plan)}</p>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <MiniStat label="将合并观点" value={group.claims.length} />
                    <MiniStat label="保留证据" value={plan.evidenceLinks.length} />
                    <MiniStat label="支持文献" value={group.paperCount} />
                  </div>
                  <p className="mt-2">{plan.explanation}</p>
                  <div className="mt-2 rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2">
                    <div className="font-semibold text-[#18212f]">第 2 步：确认后会发生什么</div>
                    <p className="mt-1">新增一条“上位观点”证据链，把这一组证据复制为来源；原来的观点、摘录和文献不会删除。</p>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <Button
                      type="button"
                      disabled={busy || !plan.evidenceLinks.length}
                      onClick={async () => {
                        const result = await onConfirm(group, plan);
                        if (result) setDone((current) => ({ ...current, [group.id]: result }));
                      }}
                    >
                      <Check className="h-4 w-4" aria-hidden />
                      确认生成上位观点
                    </Button>
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => setOpenGroupId("")}>
                      先不整理
                    </Button>
                  </div>
                </div>
              ) : null}

              {doneResult ? (
                <div className="mt-3 rounded-md border border-[#bfe8d8] bg-white p-3 text-xs leading-5 text-[#0f766e]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="green">已完成</Badge>
                    <span className="font-semibold">已生成上位观点：{doneResult.title || plan.title}</span>
                  </div>
                  <p className="mt-2">{buildOrganizeDoneExplanation(plan)}</p>
                  <p className="mt-1 text-[#344054]">下一步：打开新观点卡，逐条核对原文证据的页码和语境；确认后再复制到综述素材。这一步的意义是把零散观点变成可以写进综述的小论点。</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {doneResult.id ? (
                      <Link href={`/evidence?topic=${encodeURIComponent(plan.topic)}#claim-${doneResult.id}`} className="rounded-md border border-[#b7e2d4] bg-[#eefaf5] px-3 py-1.5 font-semibold text-[#0f766e]">
                        查看新观点卡
                      </Link>
                    ) : null}
                    <Link href={`/review?q=${encodeURIComponent(plan.topic)}`} className="rounded-md border border-[#d9ded7] bg-white px-3 py-1.5 font-semibold text-[#344054]">
                      去综述素材核对
                    </Link>
                  </div>
                </div>
              ) : (
                <Button type="button" className="mt-3 w-full" onClick={() => setOpenGroupId(isOpen ? "" : group.id)}>
                  {isOpen ? "收起预览" : "1. 生成整理预览"}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function SuggestionCard({
  suggestion,
  payload,
  busy,
  onAccept,
}: {
  suggestion: AiSuggestion;
  payload: EvidencePayload;
  busy: boolean;
  onAccept: () => void;
}) {
  const paperLabel = suggestion.paper ? displayPaperSource(suggestion.paper) : "来源文献待确认";
  const title = payload.title || makeClaimTitle(payload.originalText || "");
  const rawExplanation = cleanText(payload.explanationZh, 260);
  const explanation = rawExplanation && !looksLikeSystemTemplate(rawExplanation) ? rawExplanation : buildChineseEvidenceExplanation(payload.originalText, payload.topic || topicFromPaperTitle(suggestion.paper?.title));
  const writingUse = payload.writingUse || "文献综述";
  const credibilityNote = payload.credibilityNote || (payload.sourceKind === "真实 AI 精读" ? "AI 已完成初步精读，但仍需核对原文页码和上下文。" : "本地规则推荐，建议人工核对后再采用。");
  const evidenceQuery = cleanText(payload.originalText, 120);
  const readerParams = new URLSearchParams();
  if (suggestion.paperId) readerParams.set("paperId", suggestion.paperId);
  if (evidenceQuery) readerParams.set("q", evidenceQuery);
  readerParams.set("source", "evidence-suggestion");
  readerParams.set("use", writingUse);
  const readerHref = suggestion.paperId ? `/reader?${readerParams.toString()}` : "";
  const isAiReading = payload.sourceKind === "真实 AI 精读";
  return (
    <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-4">
      <div className="mb-2 flex flex-wrap gap-2">
        <Badge tone="amber">AI 推荐，待你确认</Badge>
        {payload.sourceKind ? <Badge>{payload.sourceKind}</Badge> : null}
        <Badge>{paperLabel.slice(0, 32)}</Badge>
      </div>
      <div className="text-base font-semibold leading-6 text-[#18212f]">建议观点：{title.replace(/^候选观点[:：]\s*/, "")}</div>
      <div className="mt-3 grid gap-3">
        <div className="rounded-md border border-[#f5dfae] bg-white px-3 py-2">
          <div className="text-xs font-semibold text-[#92400e]">AI 概括</div>
          <p className="mt-1 text-sm leading-6 text-[#344054]">{explanation}</p>
        </div>
      {payload.originalText ? (
          <div className="rounded-md border border-[#e4e7e2] bg-white px-3 py-2">
            <div className="text-xs font-semibold text-[#475467]">原文证据</div>
            <blockquote className="mt-1 border-l-2 border-[#0f766e] pl-3 text-sm leading-6 text-[#344054]">{payload.originalText}</blockquote>
          </div>
      ) : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Badge tone="green">{payload.topic || topicFromPaperTitle(suggestion.paper?.title)}</Badge>
        <Badge tone="neutral">可用于：{writingUse}</Badge>
        <Badge tone={isAiReading ? "green" : "amber"}>{isAiReading ? "AI 已精读" : "规则兜底"}</Badge>
      </div>
      <div className="mt-3 rounded-md border border-[#f0d698] bg-white px-3 py-2 text-xs leading-5 text-[#92400e]">
        <span className="font-semibold">可信度与核验：</span>
        {credibilityNote}
      </div>
      <div className="mt-3 rounded-md border border-[#e4e7e2] bg-white p-3">
        <div className="text-xs font-semibold text-[#18212f]">确认后会发生什么</div>
        <div className="mt-2 grid gap-2 text-xs leading-5 text-[#667085] md:grid-cols-3">
          <div className="rounded bg-[#f7faf8] px-2 py-2">
            <span className="font-semibold text-[#0f766e]">1. 生成卡片</span>
            <br />
            变成正式证据链，不再只是临时建议。
          </div>
          <div className="rounded bg-[#f7faf8] px-2 py-2">
            <span className="font-semibold text-[#0f766e]">2. 保留来源</span>
            <br />
            原文句子、文献和用途会一起保存。
          </div>
          <div className="rounded bg-[#f7faf8] px-2 py-2">
            <span className="font-semibold text-[#0f766e]">3. 后续核验</span>
            <br />
            再补页码和语境，达标后进入综述素材。
          </div>
        </div>
        <p className="mt-2 text-xs leading-5 text-[#667085]">
          这一步不会替你生成最终论文结论；它只是把“AI 判断-原文证据-来源文献”整理成可追溯材料。
        </p>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {readerHref ? (
          <Link href={readerHref} className="inline-flex min-h-10 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
            先打开原文核对
          </Link>
        ) : null}
        <Button className="w-full" variant="secondary" onClick={onAccept} disabled={busy || !suggestion.paperId || !payload.originalText}>
          <Check className="h-4 w-4" aria-hidden />
          确认并生成证据链卡片
        </Button>
      </div>
    </div>
  );
}

function findSimilarClaimGroups(claims: Claim[]) {
  const groups: SimilarClaimGroup[] = [];
  const used = new Set<string>();
  const organizedUpperClaims = claims.filter(isOrganizedUpperClaim);
  const candidateClaims = claims.filter((claim) => !isOrganizedUpperClaim(claim));

  for (const claim of candidateClaims) {
    if (used.has(claim.id)) continue;
    const similar = candidateClaims
      .filter((other) => other.id !== claim.id && !used.has(other.id))
      .map((other) => ({ claim: other, score: claimSimilarity(claim, other) }))
      .filter((item) => item.score >= 0.34)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    if (!similar.length) continue;
    const groupClaims = [claim, ...similar.map((item) => item.claim)];
    if (hasExistingOrganizedUpperClaim(groupClaims, organizedUpperClaims)) continue;
    groupClaims.forEach((item) => used.add(item.id));
    const papers = new Set(groupClaims.flatMap((item) => getClaimEvidenceItems(item).map((link) => link.paper.id)));
    const evidenceCount = groupClaims.reduce((sum, item) => sum + getClaimEvidenceItems(item).length, 0);
    groups.push({
      id: groupClaims.map((item) => item.id).join("-"),
      label: bestGroupLabel(groupClaims),
      claims: groupClaims,
      evidenceCount,
      paperCount: papers.size,
      reason: `这些观点共享相近主题词或证据表达，可整理成一个上位观点，再保留各自的原文证据。最高相似度 ${Math.round(similar[0].score * 100)}%。`,
    });
  }

  return groups.sort((a, b) => b.evidenceCount - a.evidenceCount || b.paperCount - a.paperCount).slice(0, 4);
}

function isOrganizedUpperClaim(claim: Claim) {
  const tags = String(claim.tags || "");
  return /合并整理|上位观点/.test(tags);
}

function hasExistingOrganizedUpperClaim(groupClaims: Claim[], organizedUpperClaims: Claim[]) {
  if (!organizedUpperClaims.length) return false;
  const groupEvidenceKeys = new Set(groupClaims.flatMap((claim) => getClaimEvidenceItems(claim).map(evidenceKeyForClaimItem)));
  const groupTopics = new Set(groupClaims.map((claim) => cleanDisplayClaimText(claim.topic, 60)).filter(Boolean));
  return organizedUpperClaims.some((upper) => {
    const upperKeys = getClaimEvidenceItems(upper).map(evidenceKeyForClaimItem);
    const overlap = upperKeys.filter((key) => groupEvidenceKeys.has(key)).length;
    if (overlap >= Math.min(2, Math.max(1, groupEvidenceKeys.size))) return true;
    const upperTopic = cleanDisplayClaimText(upper.topic, 60);
    return Boolean(upperTopic && groupTopics.has(upperTopic) && getClaimEvidenceItems(upper).length >= 2);
  });
}

function evidenceKeyForClaimItem(item: ClaimEvidenceItem) {
  return `${item.paper.id}:${normalizeForDisplayCompare(item.originalText).slice(0, 120)}`;
}

function claimSimilarity(a: Claim, b: Claim) {
  const left = claimTokens(a);
  const right = claimTokens(b);
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  left.forEach((token) => {
    if (right.has(token)) overlap += 1;
  });
  return overlap / Math.min(left.size, right.size);
}

function claimTokens(claim: Claim) {
  const text = `${claim.topic} ${claim.title} ${claim.statement} ${claim.explanation || ""} ${getClaimEvidenceItems(claim)
    .map((link) => link.originalText)
    .join(" ")}`.toLowerCase();
  const tokens = new Set<string>();
  const parts = text.match(/[a-z]{3,}|[\u4e00-\u9fff]{2,}/g) ?? [];
  parts.forEach((part) => {
    if (claimStopWords.has(part)) return;
    tokens.add(part);
    if (/^[\u4e00-\u9fff]+$/.test(part) && part.length >= 4) {
      for (let index = 0; index < part.length - 1; index += 1) tokens.add(part.slice(index, index + 2));
    }
  });
  return tokens;
}

function bestGroupLabel(claims: Claim[]) {
  const topic = claims.map((claim) => cleanDisplayClaimText(claim.topic, 40)).find((value) => value && value.length <= 28);
  return topic || displayClaimTitle(claims[0]) || "相似观点组";
}

function buildOrganizePlan(group: SimilarClaimGroup): OrganizePlan {
  const representativeClaims = group.claims
    .slice()
    .sort((left, right) => right.evidenceLinks.length - left.evidenceLinks.length)
    .slice(0, 3);
  const representativeTitles = representativeClaims.map(displayClaimTitle).filter(Boolean);
  const topic = cleanDisplayClaimText(group.label, 60) || "待整理主题";
  const title = buildUpperClaimTitle(topic, representativeClaims);
  const applicableSection = mostCommonValue(group.claims.map((claim) => claim.applicableSection).filter(Boolean) as string[]) || "文献综述";
  const evidenceLinks = uniqueGroupEvidenceLinks(group);
  const statement = buildUpperClaimStatement(topic, representativeTitles, evidenceLinks);
  const paperNames = Array.from(new Set(evidenceLinks.map((link) => link.relevanceNote?.replace(/^来源：/, "")).filter(Boolean))).slice(0, 4);

  return {
    topic,
    title,
    statement,
    explanation: `这条上位观点由 ${group.claims.length} 条相似观点整理而来，保留 ${evidenceLinks.length} 条原文证据，涉及 ${group.paperCount} 篇文献。适合先放在“${applicableSection}”中作为综述材料；正式写作前仍需回到原文核对语境。${paperNames.length ? ` 来源包括：${paperNames.join("；")}。` : ""}`,
    applicableSection,
    tags: "合并整理,上位观点,需核页码",
    evidenceLinks,
  };
}

function buildOrganizeResultExplanation(group: SimilarClaimGroup, plan: OrganizePlan) {
  const support = plan.evidenceLinks.length >= 3 ? "证据量已经可以支撑一个候选综述段落" : "证据仍偏薄，适合作为候选观点继续补证";
  const paperScope = group.paperCount >= 2 ? `涉及 ${group.paperCount} 篇文献，可比较不同来源是否支持同一判断` : "目前主要来自单篇文献，不能写成领域共识";
  return `系统会新增一条“上位观点”，把重复或相近观点收束为一个可复核判断；${support}；${paperScope}。原观点不会删除，原文证据会保留在新观点下，方便回到 PDF 核对。`;
}

function buildOrganizeDoneExplanation(plan: OrganizePlan) {
  const evidence = plan.evidenceLinks.length ? `已保留 ${plan.evidenceLinks.length} 条原文证据` : "尚缺原文证据";
  return `${evidence}，并生成了一条带有“上位观点/合并整理”标记的新证据链。刷新后这组重复观点不会继续作为待整理项出现。下一步先打开新卡片核对每条证据的页码和语境，再把它关联到知识网络；如果证据来自两篇以上文献，才适合进入综述素材。`;
}

function buildUpperClaimTitle(topic: string, claims: Claim[]) {
  const titles = claims.map(displayClaimTitle).map((title) => cleanClaimForWriting(title, 80)).filter(Boolean);
  const cleanTopic = cleanClaimForWriting(topic, 60) || "相似观点";
  const verbSignals = titles.join("；");
  if (/促进|提升|提高|驱动|推动/.test(verbSignals)) return `${cleanTopic}的促进作用`;
  if (/制约|抑制|降低|阻碍|困境|风险/.test(verbSignals)) return `${cleanTopic}的制约机制`;
  if (/机制|路径|渠道/.test(verbSignals)) return `${cleanTopic}的作用机制`;
  return `${cleanTopic}的共同观点`;
}

function buildUpperClaimStatement(topic: string, titles: string[], evidenceLinks: OrganizePlan["evidenceLinks"]) {
  const cleanTopic = cleanClaimForWriting(topic, 80) || "该主题";
  const cleanTitles = titles.map((title) => cleanClaimForWriting(title, 90)).filter(Boolean).slice(0, 3);
  const evidenceHints = evidenceLinks
    .map((link) => cleanEvidenceForSynthesis(link.originalText, 120))
    .filter(Boolean)
    .slice(0, 2);

  const titlePart = cleanTitles.length ? `已有观点主要集中在：${cleanTitles.join("；")}。` : "";
  const judgment = synthesizeUpperClaimJudgment(cleanTopic, cleanTitles, evidenceHints);
  const evidencePart = evidenceHints.length ? `原文句已保留在证据区，用于核对这个判断的来源。` : "仍需补充可追溯原文句。";
  return `围绕“${cleanTopic}”，这一组相似观点可以先整理为一个上位学术判断：${judgment}${titlePart}${evidencePart} 正式写作前需要核对每条证据的页码和语境。`;
}

function synthesizeUpperClaimJudgment(topic: string, titles: string[], evidenceHints: string[]) {
  const source = `${titles.join("；")}；${evidenceHints.join("；")}`;
  if (/促进|提升|提高|驱动|推动|增强|改善/.test(source)) {
    return `相关文献共同提示，“${topic}”可能通过资源配置、能力提升或制度改进产生促进作用，但其适用条件仍需结合具体文献核对。`;
  }
  if (/制约|抑制|降低|阻碍|困境|风险|不足|缺乏|难以|未能/.test(source)) {
    return `相关文献共同提示，“${topic}”存在制约机制或风险条件，需要进一步比较不同文献指出的阻碍因素及其证据来源。`;
  }
  if (/机制|路径|渠道|作用|影响/.test(source)) {
    return `相关文献围绕“${topic}”提供了相近的机制或路径线索，适合进一步整理为“理论机制-原文证据-适用情境”的证据链。`;
  }
  return `相关文献围绕“${topic}”形成了若干相近判断，但目前更适合作为候选综述素材，仍需通过原文证据确认具体论断。`;
}

function uniqueGroupEvidenceLinks(group: SimilarClaimGroup): OrganizePlan["evidenceLinks"] {
  const seen = new Set<string>();
  const links: OrganizePlan["evidenceLinks"] = [];
  for (const claim of group.claims) {
    for (const evidence of getClaimEvidenceItems(claim)) {
      const originalText = cleanEvidenceForSynthesis(evidence.originalText, 800);
      if (!evidence.paper?.id || !originalText) continue;
      const key = `${evidence.paper.id}:${originalText.slice(0, 120)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({
        paperId: evidence.paper.id,
        originalText,
        chineseExplanation: normalizeChineseExplanation(evidence.chineseExplanation || claim.explanation || claim.statement || "", cleanDisplayClaimText(claim.topic, 60) || "相似观点"),
        paperPosition: evidence.paperPosition || claim.applicableSection || "文献综述",
        relevanceNote: `来源：${displayPaperSource(evidence.paper)}；原观点：${displayClaimTitle(claim)}`,
      });
    }
  }
  return links.slice(0, 12);
}

function mostCommonValue(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return Array.from(counts.entries()).sort((left, right) => right[1] - left[1])[0]?.[0] || "";
}

const claimStopWords = new Set(["研究", "本文", "分析", "指出", "认为", "结果", "发现", "影响", "机制", "based", "using", "study", "paper"]);

type ClaimEvidenceItem = {
  id: string;
  originalText: string;
  chineseExplanation?: string | null;
  pageNumber?: number | null;
  paperPosition?: string | null;
  relevanceNote?: string | null;
  credibilityNote?: string | null;
  paper: Paper;
};

type ClaimEvidenceProfile = {
  trust: ReturnType<typeof analyzeClaimTrust>;
  materialQuality: ClaimMaterialQuality;
  items: ClaimEvidenceItem[];
  title: string;
  topic: string;
  mainUse: string;
  paperCount: number;
  label: string;
  tone: "green" | "amber" | "red";
  shortStatus: string;
  canDraft: boolean;
  nextAction: string;
};

function ClaimCard({ claim, highlight = false }: { claim: Claim; highlight?: boolean }) {
  const profile = buildClaimEvidenceProfile(claim);
  const reviewMaterial = buildClaimReviewMaterial(claim);
  const [paragraphDraft, setParagraphDraft] = useState(() => buildClaimReviewParagraph(claim));
  const academicJudgment = buildAcademicJudgment(claim, profile);
  const plainExplanation = buildPlainChineseClaimExplanation(claim, profile);
  const sourceSummary = buildEvidenceSourceSummary(profile);
  const firstEvidence = profile.items[0];

  return (
    <Panel id={`claim-${claim.id}`} className={`overflow-hidden ${highlight ? "ring-2 ring-[#0f766e] ring-offset-2" : ""}`}>
      <div className="border-b border-[#e4e7e2] bg-[#fbfcfa] p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge tone="green">{profile.topic}</Badge>
              <Badge>{profile.items.length} 条原文证据</Badge>
              <Badge>{profile.paperCount} 篇文献</Badge>
              <Badge tone={profile.tone}>{profile.label}</Badge>
              {highlight ? <Badge tone="violet">刚采用</Badge> : null}
            </div>
            <h2 className="text-lg font-semibold leading-7 text-[#18212f]">{profile.title}</h2>
            <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">
              这一张卡只回答三件事：这个观点能不能用、证据来自哪里、下一步该补什么。
            </p>
          </div>
          <Button type="button" variant="secondary" onClick={() => copyText(profile.canDraft ? paragraphDraft : reviewMaterial)} disabled={!profile.items.length}>
            <Copy className="h-4 w-4" aria-hidden />
            {profile.canDraft ? "复制综述草稿" : "复制核验清单"}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 p-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <EvidencePlanBlock title="AI 概括出的学术判断" value={academicJudgment} />
            <EvidencePlanBlock title="中文解释" value={plainExplanation} />
            <EvidencePlanBlock title="可写入位置" value={`${profile.mainUse}。${profile.canDraft ? "可先作为素材草稿。" : "暂不建议进入正文。"}`} />
          </div>

          <div className="rounded-md border border-[#d9ded7] bg-white">
            <div className="border-b border-[#e4e7e2] px-4 py-3">
              <div className="text-sm font-semibold text-[#18212f]">原文证据与来源</div>
              <p className="mt-1 text-xs leading-5 text-[#667085]">先看这里：每条证据都应该能回到原文。没有页码或解释时，它只能作为待核验材料。</p>
            </div>
            <div className="divide-y divide-[#e4e7e2]">
              {profile.items.length ? (
                profile.items.slice(0, 5).map((item, index) => <EvidenceSourceRow key={item.id} item={item} index={index} topic={profile.topic} />)
              ) : (
                <div className="p-4 text-sm leading-6 text-[#92400e]">这条观点还没有原文证据。请先从阅读页选中一句完整原文，保存为摘录，再加入证据链。</div>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className={`rounded-md border p-4 ${profile.canDraft ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f0d698] bg-[#fffaf0]"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[#18212f]">观点可用性判断</h3>
              <Badge tone={profile.tone}>{profile.shortStatus}</Badge>
              <Badge tone={profile.trust.hasTraceableQuote ? "green" : "amber"}>{profile.trust.hasTraceableQuote ? "有原文句" : "缺原文句"}</Badge>
            </div>
            <p className="mt-2 text-sm leading-6 text-[#475467]">{sourceSummary}</p>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <MiniStat label="证据" value={profile.trust.supportCount} />
              <MiniStat label="文献" value={profile.trust.paperCount} />
              <MiniStat label="方法" value={profile.trust.methodCount} />
            </div>
            <div className="mt-3 rounded-md bg-white px-3 py-2 text-sm leading-6 text-[#344054]">
              <span className="font-semibold">下一步：</span>
              {profile.nextAction}
            </div>
          </div>

          {profile.canDraft ? (
            <div className="rounded-md border border-[#d9ded7] bg-white p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#18212f]">可编辑综述素材</h3>
                  <p className="mt-1 text-xs leading-5 text-[#667085]">这里只生成“素材段”，不会替你编造引用；写入论文前仍要核页码和语境。</p>
                </div>
                <Button type="button" variant="secondary" onClick={() => setParagraphDraft(buildClaimReviewParagraph(claim))}>
                  重新整理
                </Button>
              </div>
              <Textarea value={paragraphDraft} onChange={(event) => setParagraphDraft(event.target.value)} rows={7} className="mt-3 leading-7" />
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Button type="button" onClick={() => copyText(paragraphDraft)}>
                  <Copy className="h-4 w-4" aria-hidden />
                  复制段落
                </Button>
                {firstEvidence ? (
                  <Link href={`/reader?paperId=${firstEvidence.paper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                    回原文核验
                  </Link>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-4">
              <h3 className="text-sm font-semibold text-[#18212f]">为什么暂不生成综述段落</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-[#92400e]">
                {profile.materialQuality.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
              <div className="mt-3 rounded-md border border-[#f0d698] bg-white px-3 py-2 text-sm leading-6 text-[#344054]">{profile.materialQuality.nextAction}</div>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-3">
            {firstEvidence ? (
              <Link href={`/reader?paperId=${firstEvidence.paper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
                打开原文
              </Link>
            ) : null}
            <Link href={`/library?q=${encodeURIComponent(profile.topic || profile.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
              找相似文献
            </Link>
            <Link href="/knowledge" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
              关联知识网络
            </Link>
          </div>
        </div>
      </div>
    </Panel>
  );
}

function EvidenceSourceRow({ item, index, topic }: { item: ClaimEvidenceItem; index: number; topic: string }) {
  const original = cleanEvidenceForSynthesis(item.originalText, 460);
  const explanation = cleanEvidenceExplanation(item.chineseExplanation, { id: "", title: topic, topic, statement: topic, evidenceLinks: [] }, 240) || buildChineseEvidenceExplanation(original, topic);
  const issues = evidenceTextIssues(original, item.chineseExplanation || "");
  const page = item.pageNumber ? `第 ${item.pageNumber} 页` : "页码待补";
  return (
    <div className="p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-center gap-2 text-sm font-medium text-[#0f766e]">
          <Link2 className="h-4 w-4" aria-hidden />
          <Link href={`/papers/${item.paper.id}`} className="hover:underline">
            证据 {index + 1}：{displayPaperSource(item.paper)}
          </Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={issues.length ? "amber" : "green"}>{issues.length ? "需核验" : "可核验"}</Badge>
          <Badge>{page}</Badge>
          {item.paperPosition ? <Badge>用于：{item.paperPosition}</Badge> : null}
        </div>
      </div>
      <blockquote className="mt-3 border-l-2 border-[#0f766e] bg-[#f8faf7] px-3 py-2 text-sm leading-6 text-[#344054]">{original || "原文证据待补充"}</blockquote>
      <div className="mt-3 rounded-md border border-[#e4e7e2] bg-white px-3 py-2">
        <div className="text-xs font-semibold text-[#475467]">中文解释</div>
        <p className="mt-1 text-sm leading-6 text-[#344054]">{explanation}</p>
      </div>
      {issues.length ? (
        <div className="mt-2 rounded-md border border-[#f0d698] bg-[#fffaf0] px-3 py-2 text-xs leading-5 text-[#92400e]">
          需要处理：{issues.join("；")}
        </div>
      ) : null}
    </div>
  );
}

function buildClaimEvidenceProfile(claim: Claim): ClaimEvidenceProfile {
  const trust = analyzeClaimTrust(claim);
  const materialQuality = assessClaimMaterialQuality(claim);
  const items = getClaimEvidenceItems(claim);
  const topic = cleanDisplayClaimText(claim.topic, 60) || "待命名主题";
  const title = displayReviewTitle(claim, materialQuality);
  const mainUse = claim.applicableSection || items.find((item) => item.paperPosition)?.paperPosition || "文献综述";
  const paperCount = new Set(items.map((item) => item.paper.id)).size;
  const issueCount = items.reduce((sum, item) => sum + evidenceTextIssues(cleanEvidenceForReview(item.originalText, 520), item.chineseExplanation || "").length, 0);
  const hasPage = items.some((item) => item.pageNumber);
  const hasExplanation = items.some((item) => cleanEvidenceExplanation(item.chineseExplanation, claim, 120));

  let label = "证据不足";
  let tone: ClaimEvidenceProfile["tone"] = "red";
  let shortStatus = "不能写入";
  let nextAction = "先去阅读页选中完整原文句，保存为摘录，再回到这里建立证据链。";

  if (items.length) {
    label = "待核验证据";
    tone = "amber";
    shortStatus = "可留存，待核验";
    nextAction = "补充页码和中文解释，并至少再找一篇文献交叉支撑。";
  }
  if (items.length && !issueCount && hasExplanation) {
    label = "可用证据";
    tone = "amber";
    shortStatus = "可做候选素材";
    nextAction = hasPage ? "可以先生成综述素材，再回原文核对语境。" : "先补页码，再复制综述素材。";
  }
  if (items.length >= 3 && paperCount >= 2 && !issueCount && hasExplanation) {
    label = "强证据";
    tone = "green";
    shortStatus = "可进入综述主干";
    nextAction = "把这条观点关联到知识网络，并和相似观点合并成上位观点。";
  }

  return {
    trust,
    materialQuality,
    items,
    title,
    topic,
    mainUse,
    paperCount,
    label,
    tone,
    shortStatus,
    canDraft: materialQuality.canDraft && items.length > 0 && issueCount === 0 && paperCount >= 2,
    nextAction,
  };
}

function getClaimEvidenceItems(claim: Claim): ClaimEvidenceItem[] {
  const byKey = new Map<string, ClaimEvidenceItem>();
  const add = (item: ClaimEvidenceItem) => {
    const original = cleanEvidenceForReview(item.originalText, 500);
    if (!item.paper?.id || !original) return;
    const key = `${item.paper.id}:${normalizeForDisplayCompare(original).slice(0, 120)}`;
    const previous = byKey.get(key);
    if (!previous || (!previous.pageNumber && item.pageNumber) || (!previous.chineseExplanation && item.chineseExplanation)) {
      byKey.set(key, { ...item, originalText: original });
    }
  };

  claim.evidenceLinks.forEach((link) =>
    add({
      id: `link-${link.id}`,
      originalText: link.originalText,
      chineseExplanation: link.chineseExplanation,
      pageNumber: link.pageNumber || link.excerpt?.pageNumber || null,
      paperPosition: link.paperPosition,
      relevanceNote: link.relevanceNote,
      paper: link.paper,
    }),
  );

  (claim.evidences || []).forEach((evidence) =>
    add({
      id: `evidence-${evidence.id}`,
      originalText: evidence.originalText,
      chineseExplanation: evidence.explanationZh,
      pageNumber: evidence.pageNumber || evidence.excerpt?.pageNumber || null,
      paperPosition: evidence.writingUse,
      relevanceNote: evidence.relationToTopic,
      credibilityNote: evidence.credibilityNote,
      paper: evidence.paper,
    }),
  );

  return Array.from(byKey.values()).sort((left, right) => Number(Boolean(right.pageNumber)) - Number(Boolean(left.pageNumber)));
}

function buildAcademicJudgment(claim: Claim, profile: ClaimEvidenceProfile) {
  const statement = cleanClaimForWriting(claim.statement || claim.title, 220);
  const explanation = cleanDisplayClaimText(claim.explanation, 220);
  const firstExplanation = profile.items
    .map((item) => cleanEvidenceExplanation(item.chineseExplanation, claim, 220))
    .find(Boolean);

  if (explanation && !looksLikeSystemTemplate(explanation) && !looksLikeUnsafeClaimSummary(explanation)) return ensureEvidenceJudgment(explanation, profile.topic);
  if (statement && !looksLikeRawEvidenceAsJudgment(statement) && !looksLikeUnsafeClaimSummary(statement)) return ensureEvidenceJudgment(statement, profile.topic);
  if (firstExplanation && !looksLikeUnsafeClaimSummary(firstExplanation)) return ensureEvidenceJudgment(firstExplanation, profile.topic);
  const synthesized = synthesizeClaimJudgmentFromEvidence(claim, profile);
  if (synthesized) return synthesized;
  if (profile.items.length) {
    return `围绕“${profile.topic}”，现有原文证据提示存在一个可继续核验的学术判断；在没有补齐解释和页码前，先不要把它写成确定结论。`;
  }
  return `“${profile.topic}”下还没有形成可用学术判断，因为缺少原文证据。`;
}

function buildPlainChineseClaimExplanation(claim: Claim, profile: ClaimEvidenceProfile) {
  const first = profile.items[0];
  const direct = first ? cleanEvidenceExplanation(first.chineseExplanation, claim, 220) : "";
  if (direct) return normalizeChineseExplanation(direct, profile.topic);
  if (first?.originalText) return buildChineseEvidenceExplanation(first.originalText, profile.topic);
  return "这条卡片目前只是一个观点占位，还需要原文句来说明它为什么成立。";
}

function buildEvidenceSourceSummary(profile: ClaimEvidenceProfile) {
  if (!profile.items.length) return "当前没有可追溯来源，因此不能进入综述、矩阵或知识网络。";
  const sources = Array.from(new Set(profile.items.map((item) => displayPaperSource(item.paper)).filter(Boolean))).slice(0, 3);
  const pageHint = profile.items.some((item) => item.pageNumber) ? "已有部分页码" : "页码仍需补充";
  return `当前观点由 ${profile.items.length} 条原文证据支撑，涉及 ${profile.paperCount} 篇文献${sources.length ? `（${sources.join("；")}）` : ""}，${pageHint}。${profile.trust.writingAdvice}`;
}

function buildChineseEvidenceExplanation(originalText?: string | null, topic = "该主题") {
  const original = cleanEvidenceForSynthesis(originalText, 220);
  if (!original) return "还没有可解释的原文证据。";
  if (looksMostlyEnglish(original)) {
    return `这条英文证据的作用是为“${topic}”提供来源支持；建议先用翻译功能精译，再确认它具体支持的是研究问题、理论机制、方法还是结论。`;
  }
  if (/研究表明|结果表明|研究发现|显示|指出|认为/.test(original)) {
    return `这句话可理解为：文献围绕“${topic}”给出了一个研究发现或判断，适合先作为候选证据，正式使用前需要核对页码和上下文。`;
  }
  return `这句话与“${topic}”有关，但还需要你补一句中文解释：它支持什么观点、能写在论文哪个位置。`;
}

function inferAcademicJudgmentFromEvidence(evidence: string, topic: string) {
  const text = cleanEvidenceForSynthesis(evidence, 180).replace(/[。；;]+$/, "");
  if (!text) return `围绕“${topic}”，当前还没有形成可写入的学术判断。`;
  if (/促进|提高|提升|增强|推动|改善|显著正向|正向影响/.test(text)) {
    return `围绕“${topic}”，现有证据倾向于表明它可能具有促进或提升作用，但仍需要结合研究对象、方法和情境来限定结论。`;
  }
  if (/抑制|降低|削弱|阻碍|负向|不利|约束|制约|风险|不足/.test(text)) {
    return `围绕“${topic}”，现有证据提示其效果受到约束条件影响，相关负向作用或实施障碍需要在综述中单独讨论。`;
  }
  if (/异质性|差异|地区|群体|分化|阶段|门槛/.test(text)) {
    return `围绕“${topic}”，现有证据提示不同地区、群体或发展阶段之间可能存在异质性，综述时不宜作单一结论。`;
  }
  if (/机制|路径|通过|中介|调节|渠道/.test(text)) {
    return `围绕“${topic}”，现有证据可以整理为一个机制判断：相关因素可能通过特定路径影响研究对象，但机制链条仍需更多证据支撑。`;
  }
  if (/方法|模型|DID|双重差分|固定效应|面板|回归|问卷|访谈/i.test(text)) {
    return `围绕“${topic}”，这条证据更适合说明研究方法或识别策略，而不是直接作为结论使用。`;
  }
  return `围绕“${topic}”，这条证据可以先整理为待核验判断：${text}。`;
}

function normalizeChineseExplanation(value: string, topic: string) {
  const text = cleanEvidenceForSynthesis(value, 220)
    .replace(/^这句话的作用是[:：]?\s*/, "")
    .replace(/^中文解释[:：]?\s*/, "")
    .replace(/^证据说明[:：]?\s*/, "")
    .trim();
  if (!text) return `这条证据还没有形成清晰解释，需要说明它如何支撑“${topic}”。`;
  if (looksMostlyEnglish(text)) return `这条证据仍主要是英文原文，需要先翻译并判断它具体支撑“${topic}”的哪一类观点。`;
  if (looksLikeUnsafeClaimSummary(text) || looksLikeSystemTemplate(text)) return `这条证据暂时不能直接使用，需要重新概括它与“${topic}”的关系。`;
  return /[。！？.!?]$/.test(text) ? text : `${text}。`;
}

function looksLikeRawEvidenceAsJudgment(value: string) {
  if (value.length > 150) return true;
  if (/^(研究表明|结果表明|研究发现|本文|作者|调查发现|数据显示)/.test(value)) return true;
  if (/[,，;；:]$/.test(value)) return true;
  return looksLikeSplicedEvidence(value);
}

function looksLikeSystemTemplate(value?: string | null) {
  return /系统从可读原文|这是一条候选证据|请核对原文|系统推荐后由用户确认|正式写作前/.test(String(value || ""));
}

function looksLikeUnsafeClaimSummary(value?: string | null) {
  const text = cleanDisplayClaimText(value, 260);
  if (!text) return true;
  if (/感谢|致谢|资助|基金|作者简介|通讯作者|参考文献|中图分类号|文献标志码|DOI|journal homepage/i.test(text)) return true;
  if (/^[(（]?(19|20)\d{2}[)）]?[，,、：:\s]/.test(text)) return true;
  if (/针对复合型人才|高校增设交叉|革虽然|推”比例|各领与|合力训/.test(text)) return true;
  if (/[,，;；:]$/.test(text)) return true;
  if (looksLikeEncodedMojibake(text) || looksLikeSplicedEvidence(text)) return true;
  const citations = text.match(/(?:[A-Za-z][A-Za-z\s]{1,24}\s+等|et\s+al\.?|[（(]?\d{4}[）)]?)/gi)?.length ?? 0;
  if (citations >= 3 && text.length < 180) return true;
  const digits = text.match(/\d/g)?.length ?? 0;
  if (text.length > 40 && digits / Math.max(text.length, 1) > 0.28) return true;
  if (/^[^。！？.!?]{80,}$/.test(text) && !/(表明|发现|认为|指出|说明|导致|促进|抑制|提高|降低|改善|揭示|支持|反映|shows?|finds?|suggests?|indicates?)/i.test(text)) return true;
  return false;
}

function ensureEvidenceJudgment(value: string, topic: string) {
  const text = cleanClaimForWriting(value, 220).replace(/[。；;]+$/, "");
  if (!text) return `围绕“${topic}”，当前还没有形成可写入的学术判断。`;
  if (/^(围绕|关于|在|从|作者|本文|研究|结果|证据)/.test(text)) return `${text}。`;
  return `围绕“${topic}”，可以形成的学术判断是：${text}。`;
}

function synthesizeClaimJudgmentFromEvidence(claim: Claim, profile: ClaimEvidenceProfile) {
  const title = cleanClaimForWriting(claim.title || claim.statement, 90);
  const usefulEvidence = profile.items
    .map((item) => cleanEvidenceForSynthesis(item.originalText, 180))
    .filter((text) => text && isUsableEvidenceSentence(text));
  const findingLike = usefulEvidence.find((text) => /(表明|发现|认为|指出|说明|导致|促进|抑制|提高|降低|改善|揭示|支持)/.test(text));
  if (findingLike) {
    return inferAcademicJudgmentFromEvidence(findingLike, profile.topic);
  }
  if (title && !looksLikeUnsafeClaimSummary(title)) {
    return `围绕“${profile.topic}”，可以把“${title.replace(/^候选观点[:：]\s*/i, "")}”暂存为候选观点；目前证据还不足以生成确定综述结论。`;
  }
  return "";
}

function buildClaimReviewMaterial(claim: Claim) {
  const profile = buildClaimEvidenceProfile(claim);
  const quality = profile.materialQuality;
  const title = profile.title;
  const topic = profile.topic;
  const mainUse = profile.mainUse;
  const papers = profile.items.map((link) => displayPaperSource(link.paper)).filter(Boolean);
  const uniquePapers = Array.from(new Set(papers));
  const evidenceLines = profile.items.slice(0, 5).map((link, index) => {
    const source = displayPaperSource(link.paper);
    const evidence = cleanEvidenceForSynthesis(link.originalText, 260);
    const explanation = cleanEvidenceExplanation(link.chineseExplanation, claim, 180);
    const page = link.pageNumber ? `，第 ${link.pageNumber} 页` : "，页码待补";
    return `${index + 1}. ${source}${page}：${evidence || "待重新选择原文句"}${explanation ? `\n   证据说明：${normalizeChineseExplanation(explanation, topic)}` : ""}`;
  });

  if (!quality.canDraft) {
    return [
      `### ${title}`,
      "",
      "状态：暂不能生成可靠综述段落",
      "",
      "原因：",
      ...quality.reasons.map((reason) => `- ${reason}`),
      "",
      `建议操作：${quality.nextAction}`,
      "",
      `主题：${topic}`,
      `适用位置：${mainUse}`,
      `涉及文献：${uniquePapers.length ? uniquePapers.join("；") : "待补充"}`,
      "",
      "待核验原文：",
      ...(evidenceLines.length ? evidenceLines : ["1. 待补充原文证据。"]),
    ].join("\n");
  }

  return [
    `### ${title}`,
    "",
    `- 主题：${topic}`,
    `- 适用位置：${mainUse}`,
    `- 支撑文献：${uniquePapers.length ? uniquePapers.join("；") : "待补充"}`,
      `- 证据强度：${profile.label}（${profile.shortStatus}）`,
      "",
      `AI 概括出的学术判断：${buildAcademicJudgment(claim, profile)}`,
      "",
      `中文解释：${buildPlainChineseClaimExplanation(claim, profile)}`,
      "",
      "原文证据：",
      ...(evidenceLines.length ? evidenceLines : ["1. 待补充原文证据。"]),
    "",
    "写作提醒：以上内容是综述素材，不是最终论文表述；正式写作前需要回到原文确认语境、页码和引用格式。",
  ].join("\n");
}

function buildClaimReviewParagraph(claim: Claim) {
  const profile = buildClaimEvidenceProfile(claim);
  const quality = profile.materialQuality;
  const title = profile.title.replace(/^候选观点[:：]/, "").replace(/^待确认观点[:：]/, "");
  const topic = profile.topic || "相关主题";
  const mainUse = profile.mainUse;
  const statement = buildAcademicJudgment(claim, profile);
  const evidenceCount = profile.items.length;
  const usableLinks = profile.items
    .map((link) => ({
      source: displayPaperSource(link.paper),
      original: cleanEvidenceForSynthesis(link.originalText, 180),
      explanation: cleanEvidenceExplanation(link.chineseExplanation, claim, 180),
      use: link.paperPosition || claim.applicableSection || mainUse,
      page: link.pageNumber,
    }))
    .filter((link) => link.original && isUsableEvidenceSentence(link.original));
  const paperSources = Array.from(new Set(usableLinks.map((link) => link.source).filter(Boolean))).slice(0, 4);

  if (!evidenceCount) {
    return `围绕“${topic}”，可以先将“${title}”作为待验证观点记录下来，但当前还没有可追溯的原文证据，因此不建议直接写入${mainUse}。下一步应回到相关文献中保存原文句，并补充页码、解释和适用场景。`;
  }

  if (!quality.canDraft) {
    return `暂不能生成可靠综述段落。原因：${quality.reasons.join("；")}。建议：${quality.nextAction}`;
  }

  const strength = evidenceCount >= 3 && profile.paperCount >= 2 ? "已有多篇文献和多条原文证据交叉支撑" : "目前只有初步原文证据支撑";
  const sourceText = paperSources.length ? `支撑文献包括${paperSources.join("、")}` : "来源文献待补充";
  const evidenceSentence = buildEvidenceSynthesisSentence(usableLinks, topic);
  const writingUse = evidenceCount >= 3 && profile.paperCount >= 2 ? "可以作为综述段落中的一个支撑判断" : "更适合作为单篇证据或候选观点";
  return [
    `【学术判断】${statement}`,
    `【为什么这样判断】${evidenceSentence}`,
    `【支撑来源】${strength}，${sourceText}。`,
    `【可写入位置】${writingUse}，建议放在“${mainUse}”部分；正式写作时再补作者、年份、页码和引用格式。`,
    "【使用边界】这是可编辑的综述素材，不是最终论文正文；如果证据只有一篇或缺页码，不要写成“已有研究普遍认为”。",
  ].join("\n\n");
}

function buildEvidenceSynthesisSentence(links: Array<{ source: string; original: string; explanation: string; use: string; page?: number | null }>, topic: string) {
  const usable = links.filter((link) => isUsableEvidenceSentence(link.original)).slice(0, 2);
  if (!usable.length) return "相关原文证据仍需进一步补充解释。";
  if (usable.length === 1) {
    const item = usable[0];
    const page = item.page ? `第 ${item.page} 页` : "页码待补";
    const explanation = normalizeChineseExplanation(item.explanation || inferAcademicJudgmentFromEvidence(item.original, topic), topic);
    return `${item.source || "其中一篇文献"}（${page}）提供了关键证据，主要说明：${explanation}`;
  }
  const [first, second] = usable;
  const firstPage = first.page ? `第 ${first.page} 页` : "页码待补";
  const secondPage = second.page ? `第 ${second.page} 页` : "页码待补";
  const firstExplanation = normalizeChineseExplanation(first.explanation || inferAcademicJudgmentFromEvidence(first.original, topic), topic);
  const secondExplanation = normalizeChineseExplanation(second.explanation || inferAcademicJudgmentFromEvidence(second.original, topic), topic);
  return `${first.source || "一篇文献"}（${firstPage}）说明：${firstExplanation}；${second.source || "另一篇文献"}（${secondPage}）提供了相近证据：${secondExplanation}`;
}

function displayClaimTitle(claim?: Claim) {
  if (!claim) return "未命名观点";
  return cleanClaimForWriting(claim.title || claim.statement, 120) || "未命名观点";
}

function displayReviewTitle(claim: Claim, quality?: ClaimMaterialQuality) {
  const title = displayClaimTitle(claim);
  if (quality && !quality.canDraft && /^(候选观点|待确认观点)[:：]/.test(String(claim.title || claim.statement || ""))) {
    const topic = cleanDisplayClaimText(claim.topic, 60);
    return `待核验观点：${topic || "需要重选原文句"}`;
  }
  return title;
}

function assessClaimMaterialQuality(claim: Claim): ClaimMaterialQuality {
  const reasons = new Set<string>();
  const links = getClaimEvidenceItems(claim);
  const usableLinks = links.filter((link) => {
    const text = cleanEvidenceForSynthesis(link.originalText, 500);
    const explanation = cleanEvidenceExplanation(link.chineseExplanation, claim, 240);
    const issues = evidenceTextIssues(text, link.chineseExplanation || "");
    issues.forEach((issue) => reasons.add(issue));
    if (!explanation) reasons.add("证据解释还是系统默认模板，尚未说明这句话到底支持什么观点。");
    return issues.length === 0 && text.length >= 28;
  });

  if (!links.length) reasons.add("没有可追溯原文证据。");
  if (links.length && !usableLinks.length) reasons.add("当前证据句存在残片、拼接或解释不足，不能直接写成综述素材。");
  if (links.length === 1) reasons.add("目前只有 1 条证据，只能作为候选材料，不能写成稳定综述结论。");
  if (links.length && !links.some((link) => link.pageNumber)) reasons.add("还没有页码信息，正式引用前无法快速回到原文核验。");
  if (/AI建议|待复核/.test(claim.tags || "")) reasons.add("这条观点仍标记为 AI 建议/待复核，说明尚未经过人工确认。");
  if (/^(候选观点|待确认观点)[:：]/.test(String(claim.title || claim.statement || ""))) reasons.add("观点标题仍是机器候选句，没有改写成清晰学术观点。");

  const canDraft = usableLinks.length >= 2 && links.length >= 2 && !/AI建议|待复核/.test(claim.tags || "") && !/^(候选观点|待确认观点)[:：]/.test(String(claim.title || claim.statement || ""));
  const uniqueReasons = Array.from(reasons).slice(0, 5);
  const nextAction =
    uniqueReasons.length > 0
      ? "请打开原文，重新选取一个完整、单一、可追溯的原文句；把观点标题改成自己的学术表述，并补充中文解释和页码后再生成综述。"
      : "可以生成草稿，但正式写作前仍需核对原文语境、页码和引用格式。";

  return {
    canDraft,
    label: canDraft ? "可生成草稿" : links.length ? "待核验" : "证据不足",
    tone: canDraft ? "green" : links.length ? "amber" : "red",
    reasons: uniqueReasons.length ? uniqueReasons : ["材料基本可用，但仍需人工复核。"],
    nextAction,
    usableEvidenceCount: usableLinks.length,
  };
}

function evidenceTextIssues(text: string, rawExplanation: string) {
  const issues: string[] = [];
  if (looksLikeEncodedMojibake(text) || looksLikeEncodedMojibake(rawExplanation)) issues.push("原文证据或解释存在编码乱码，不能作为综述素材。");
  if (!text) {
    issues.push("原文证据为空。");
    return issues;
  }
  if (text.length < 28) issues.push("原文证据过短，无法支撑一个综述观点。");
  if (text.length > 260) issues.push("原文证据过长，可能混入多句或跨段内容。");
  if (/系统从可读原文|这是一条候选证据|请核对原文|该原文句来自|可用于支撑|正式写作前/.test(text)) issues.push("原文位置混入了系统提示，不是文献原文。");
  if (/系统从可读原文|这是一条候选证据|请核对原文|该原文句来自|可用于支撑|正式写作前/.test(rawExplanation)) issues.push("证据解释还是系统默认模板，尚未说明这句话到底支持什么观点。");
  if (looksLikeUnsafeClaimSummary(rawExplanation)) issues.push("证据解释像原文残片或截图文字，尚未形成可理解的中文判断。");
  if (looksLikeSplicedEvidence(text)) issues.push("原文证据疑似由双栏或跨段文本拼接而成，语义不连贯。");
  if (/[,，;；:]$/.test(text)) issues.push("原文证据像半句话，结尾不完整。");
  if (/^(虽然|但|而|并|与|及|为|对|从|在)[^。！？.!?]{0,20}$/.test(text)) issues.push("原文证据像残片，不是完整句。");
  if (/候选观点[:：]/.test(text)) issues.push("原文证据中仍含候选标签，需要清理。");
  return Array.from(new Set(issues));
}

function looksLikeSplicedEvidence(text: string) {
  const compact = text.replace(/\s+/g, "");
  if (/革虽然|推”比例|农业大的闭环|部成为|各领与/.test(compact)) return true;
  if (/研究表明.{0,80}(针对复合型人才|高校增设|基金项目|作者简介)/.test(text)) return true;
  if (/虽然.{0,20}虽然/.test(text)) return true;
  if (/(19|20)\d{2}.{0,30}(广服务|无法达到).{0,80}(比例由|提高到)/.test(text)) return true;
  const findingMarkers = (text.match(/研究表明|结果表明|研究发现|结论|首先|其次|另一方面|此外/g) || []).length;
  return findingMarkers >= 3 && text.length > 120;
}

function looksLikeEncodedMojibake(value?: string | null) {
  const compact = String(value || "").replace(/\s+/g, "");
  if (!compact) return false;
  const mojibakeHits =
    compact.match(/(?:锟|閿|鑴|闁|閻|缂|鐎|闂|濞|濡|脙|脗|芒鈧|氓聠|莽職|忙聵|猫碌|茅芦|盲赂|Ã|Â|â|ï¼|ã|å|æ|ç|è|é|ð|þ)/g)?.length ?? 0;
  const cjk = compact.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const latin = compact.match(/[A-Za-z]/g)?.length ?? 0;
  return mojibakeHits >= 3 && (cjk < mojibakeHits * 2 || mojibakeHits / Math.max(compact.length, 1) > 0.04) && latin < compact.length * 0.7;
}

function cleanEvidenceForReview(value?: string | null, max = 220) {
  return cleanClaimForWriting(value, max)
    .replace(/^原文[:：]\s*/i, "")
    .replace(/^证据[:：]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanEvidenceForSynthesis(value?: string | null, max = 220) {
  const cleaned = cleanEvidenceForReview(value, Math.max(max + 160, 360))
    .replace(/该原文句来自《[^》]+》[^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/可用于支撑[^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/正式写作前[^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/系统从可读原文[^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/系统推荐后由用户确认[^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/这是一条候选证据[^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/来源说明[:：][^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/解释[:：]\s*/g, "")
    .replace(/候选观点[:：]\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleanText(cleaned, max).trim();
}

function isUsableEvidenceSentence(value?: string | null) {
  const text = cleanEvidenceForSynthesis(value, 260);
  if (!text || text.length < 18) return false;
  if (looksLikeSystemTemplate(text) || looksLikeEncodedMojibake(text) || looksLikeSplicedEvidence(text)) return false;
  if (/该原文句来自|可用于支撑|正式写作前|请核对原文|系统从可读原文/.test(text)) return false;
  if (/感谢|致谢|作者简介|基金项目|中图分类号|文献标志码|参考文献|DOI|journal homepage/i.test(text)) return false;
  if (/[,，;；:]$/.test(text)) return false;
  const digits = text.match(/\d/g)?.length ?? 0;
  if (text.length > 40 && digits / Math.max(text.length, 1) > 0.32) return false;
  return true;
}

function cleanEvidenceExplanation(value: string | null | undefined, claim: Claim, max = 180) {
  const cleaned = cleanEvidenceForSynthesis(value, max);
  if (!cleaned) return "";
  if (/系统从可读原文|这是一条候选证据|请核对原文|系统推荐后由用户确认|该原文句来自|可用于支撑|正式写作前/.test(cleaned)) return "";
  if (looksLikeUnsafeClaimSummary(cleaned) || looksLikeRawEvidenceAsJudgment(cleaned)) return "";
  const statement = cleanClaimForWriting(claim.statement || claim.title, 120);
  if (statement && normalizeForDisplayCompare(cleaned) === normalizeForDisplayCompare(statement)) return "";
  return cleaned;
}

function cleanDisplayClaimText(value?: string | null, max = 180) {
  const text = cleanText(value, max)
    .replace(/^候选观点[:：]\s*[。；;,.，、\s]*/i, "候选观点：")
    .replace(/^待确认观点[:：]\s*[。；;,.，、\s]*/i, "待确认观点：")
    .replace(/^[。；;,.，、\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.replace(/^(候选观点[:：]|待确认观点[:：])$/, "").trim();
}

function cleanClaimForWriting(value?: string | null, max = 180) {
  return cleanDisplayClaimText(value, max)
    .replace(/^(候选观点|待确认观点)[:：]\s*/i, "")
    .replace(/^(观点|可写作观点)[:：]\s*/i, "")
    .trim();
}

function normalizeForDisplayCompare(value?: string | null) {
  return String(value || "").replace(/\s+/g, "").replace(/[，。！？；：:,.!?;]/g, "");
}

function displayPaperSource(paper: Paper) {
  const author = paper.authorNames?.[0] || "";
  const year = paper.year ? ` (${paper.year})` : "";
  return `${author || paper.title}${year}`;
}

function EvidencePlanBlock({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
      <div className="text-xs font-medium text-[#667085]">{title}</div>
      <p className="mt-1 text-sm leading-6 text-[#344054]">{value}</p>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-2 py-3">
      <div className="text-lg font-semibold text-[#18212f]">{value}</div>
      <div className="mt-1 text-xs text-[#667085]">{label}</div>
    </div>
  );
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    window.prompt("复制失败，可以手动复制这段内容：", text);
  }
}

function parseSuggestion(content: string): EvidencePayload {
  try {
    return JSON.parse(content) as EvidencePayload;
  } catch {
    return {};
  }
}

function normalizePayload(payload: EvidencePayload): EvidencePayload {
  const topic = cleanText(payload.topic);
  return {
    ...payload,
    title: cleanClaimTitle(payload.title, payload.originalText),
    topic: isBadTopic(topic) ? "" : topic,
    originalText: cleanEvidenceText(payload.originalText),
    explanationZh: cleanText(payload.explanationZh, 260),
    writingUse: cleanText(payload.writingUse, 24),
    sourceKind: cleanText(payload.sourceKind, 40),
  };
}

function isUsefulPayload(payload: EvidencePayload, paperTitle?: string | null) {
  const text = payload.originalText || "";
  if (!text || text.length < 18 || text.length > 280) return false;
  if (looksLikeEncodedMojibake(text) || looksLikeEncodedMojibake(payload.title) || looksLikeEncodedMojibake(payload.topic)) return false;
  if (looksLikeSplicedEvidence(text)) return false;
  if (looksLikeTemplateEvidence(payload.explanationZh) || looksLikeUnsafeClaimSummary(payload.title)) return false;
  if (/未可靠识别|待人工确认|需要 OCR|文本质量不足|Get-rid-of|Study\s*&\s*Exploration|Ｓｔｕｄｙ|E-GOVERNMENT|北京工商大学|作者简介|基金项目|DOI|参考文献|journal homepage/i.test(text)) {
    return false;
  }
  if (/^党的.*报告指出|要致富，?先修路|^近年来[，,]|^随着|^在.*背景下|^本文以.*为例/i.test(text)) return false;
  if (looksLikeChinese(paperTitle) && looksMostlyEnglish(text)) return false;
  if (tooNumeric(text)) return false;
  if (!/[。！？.!?]$/.test(text) && /[,，;；:]$/.test(text)) return false;
  if (/^和政策含义如下|^中国社会科学院|^中国现代农业经|^提出更高要求|通过对短视频创/.test(text)) return false;
  return true;
}

function looksLikeTemplateEvidence(value?: string | null) {
  return /系统从可读原文中提取|这是一条候选证据|请确认页码|请核对原文位置|上传解析后识别/.test(String(value || ""));
}

function cleanClaimTitle(title?: string | number | null, fallback?: string | number | null) {
  const cleaned = cleanText(title, 120)
    .replace(/^待确认观点[:：]\s*/i, "")
    .replace(/^候选观点[:：]\s*/i, "")
    .replace(/^摘\s*要\s*[:：]\s*/i, "")
    .trim();
  if (cleaned && !isBadTopic(cleaned)) return `候选观点：${cleaned.length > 42 ? `${cleaned.slice(0, 42)}...` : cleaned}`;
  return makeClaimTitle(String(fallback || ""));
}

function cleanEvidenceText(value?: string | number | null, max = 320) {
  return cleanText(value, max)
    .replace(/^摘\s*要\s*[:：]\s*/i, "")
    .replace(/^Abstract\s*[:：]\s*/i, "")
    .replace(/^待确认观点[:：]\s*/i, "")
    .trim();
}

function cleanText(value?: string | number | null, max = 180) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, max);
}

function makeClaimTitle(text: string) {
  const cleaned = cleanEvidenceText(text, 80).replace(/[“”"']/g, "");
  return cleaned ? `候选观点：${cleaned.length > 42 ? `${cleaned.slice(0, 42)}...` : cleaned}` : "待确认观点";
}

function topicFromPaperTitle(title?: string | null) {
  const cleaned = cleanText(title, 80)
    .replace(/[_＿].*$/, "")
    .replace(/[：:——-].*$/, "")
    .trim();
  if (!cleaned || /大学|学院|Study\s*&\s*Exploration|E-GOVERNMENT/i.test(cleaned)) return "待命名主题";
  return cleaned;
}

function isBadTopic(value?: string | null) {
  return /大学|学院|研究中心|作者简介|基金项目|Study\s*&\s*Exploration|Ｓｔｕｄｙ|E-GOVERNMENT|电子政务|^\d+$|^指标$|^变量$/i.test(String(value || ""));
}

function tooNumeric(text: string) {
  const compact = text.replace(/\s/g, "");
  const digits = compact.match(/\p{N}/gu)?.length ?? 0;
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  return compact.length > 24 && digits / Math.max(compact.length, 1) > 0.34 && letters < digits;
}

function looksLikeChinese(value?: string | null) {
  return /[\u4e00-\u9fff]/.test(String(value || ""));
}

function looksMostlyEnglish(value?: string | null) {
  const text = String(value || "");
  const chinese = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  return letters >= 24 && chinese < 4;
}
