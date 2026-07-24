import {
  assessAdoptedEvidenceConfirmation,
  assessEvidenceDecisionSet,
  assessEvidenceSupportQuality,
  cleanEvidenceText,
  extractAiEvidenceSuggestion,
  extractEvidenceDecision,
} from "./evidence-confirmation.mjs";
import { canonicalPaperKey } from "./paper-identity.mjs";
import { hasExactTag } from "./tag-state.mjs";

const UNUSABLE_MARKER = /不可采用|AI复核未通过|证据无法定位|原文无法定位/;
const PENDING_TITLE = /^(?:候选观点|待确认观点|候选判断|待判断)(?:[:：]|$)/;

export function assessCrossPaperStatementCoherence(value) {
  const statement = cleanEvidenceText(value);
  const reasons = [];
  const bundlesReportedAndUnreportedResults =
    /不仅.{0,100}(?:还|也).{0,140}(?:未报告|尚未报告|没有报告|未给出|尚未给出|仅涉及|只涉及|方向(?:不明|待核|尚不明确))/;
  const claimsUnsupportedDirection =
    /(?:显著|明显|有效).{0,45}(?:提升|降低|促进|抑制|扩大|缩小|改善).{0,120}(?:未报告|尚未报告|没有报告|未检验|尚未检验).{0,35}(?:影响|效应|结果|方向|结论)/;

  if (bundlesReportedAndUnreportedResults.test(statement)) {
    reasons.push("判断把已报告结果和只提供研究设计、尚未报告方向的材料合并成了同一结论，请拆成“已有结果”和“方向待核”两部分");
  }
  if (claimsUnsupportedDirection.test(statement)) {
    reasons.push("判断先给出了明确效应方向，随后又承认原文未报告或未检验该效应，逻辑边界不一致");
  }
  return { ok: reasons.length === 0, reasons };
}

export function buildCrossPaperSynthesis(claims = [], allowedPaperIds = []) {
  const allowed = new Set((Array.isArray(allowedPaperIds) ? allowedPaperIds : []).filter(Boolean));
  const items = (Array.isArray(claims) ? claims : [])
    .map((claim) => buildSynthesisItem(claim, allowed))
    .filter((item) => item !== null)
    .sort(compareSynthesisItems);
  const confirmed = items.filter((item) => item.status === "confirmed");
  const pending = items.filter((item) => item.status === "pending");
  return {
    confirmed,
    pending,
    confirmedCount: confirmed.length,
    pendingCount: pending.length,
    verifiedParagraphCount: confirmed.filter((item) => item.paragraph).length,
    supportedPaperCount: new Set(confirmed.flatMap((item) => item.evidence.map((source) => source.paperKey))).size,
    summary: confirmed.length
      ? `已有 ${confirmed.length} 条经过用户确认的跨文献判断，可进入可编辑综述草稿；另有 ${pending.length} 条只作为核验任务。`
      : pending.length
        ? `已找到 ${pending.length} 条跨文献候选判断，但尚未经过用户确认，因此不会写成领域共识。`
        : "当前还没有获得至少两篇独立文献支撑的跨文献判断。",
    nextAction: pending[0]?.verificationHref
      ? `先核验“${pending[0].title}”，确认判断、原文和来源是否一致。`
      : confirmed.length
        ? "逐条核对已确认判断的页码、样本和方法边界，再改写为论文语言。"
        : "先在证据链中把两篇以上文献的相近发现整理为同一观点。",
  };
}

function buildSynthesisItem(claim, allowed) {
  if (!claim?.id || UNUSABLE_MARKER.test(cleanEvidenceText(claim.tags))) return null;
  const evidence = collectEvidence(claim, allowed);
  const paperCount = new Set(evidence.map((item) => item.paperKey)).size;
  if (paperCount < 2 || evidence.length < 2) return null;
  const hasExplicitVerification = evidence.some((item) => item.decision !== "unreviewed");
  const decisionAudit = assessEvidenceDecisionSet(
    evidence.map((item) => ({ id: item.id, paperId: item.paperKey, decision: item.decision })),
  );

  const title = cleanEvidenceText(claim.title || claim.statement || "跨文献候选判断");
  const statement = cleanEvidenceText(claim.statement || claim.title);
  const explanation = cleanEvidenceText(claim.explanation);
  const firstSource = evidence[0];
  const statementAudit = assessAdoptedEvidenceConfirmation({
    statement,
    originalText: firstSource.originalText,
    // The claim explanation also stores scope and page-review reminders. Evidence
    // quality must be judged from the evidence-specific explanation instead.
    explanation: firstSource.explanation,
  });
  const coherenceAudit = assessCrossPaperStatementCoherence(statement);
  const userConfirmed = hasExactTag(claim.tags, "用户确认");
  const reasons = [];
  if (!userConfirmed) reasons.push("尚未由用户确认这条跨文献判断");
  if (!statementAudit.ok) reasons.push(...statementAudit.reasons);
  if (!coherenceAudit.ok) reasons.push(...coherenceAudit.reasons);
  if (PENDING_TITLE.test(title)) reasons.push("标题仍是候选表述，需要改成清晰的学术判断");
  if (hasExplicitVerification && !decisionAudit.ok) reasons.push(...decisionAudit.reasons);
  const missingPageCount = evidence.filter((item) => !item.pageNumber).length;
  if (missingPageCount) reasons.push(`${missingPageCount} 条证据还缺页码`);

  const canDraft =
    userConfirmed &&
    statementAudit.ok &&
    coherenceAudit.ok &&
    !PENDING_TITLE.test(title) &&
    (!hasExplicitVerification || decisionAudit.ok);
  const paragraphParts = canDraft
    ? composeVerifiedParagraphParts({ title, topic: claim.topic, statement, explanation, evidence })
    : { judgment: "", evidence: "", interpretation: "", boundary: "" };
  return {
    id: claim.id,
    title,
    topic: cleanEvidenceText(claim.topic) || "跨文献主题",
    statement,
    explanation,
    applicableSection: cleanEvidenceText(claim.applicableSection) || "文献综述",
    tags: cleanEvidenceText(claim.tags),
    status: canDraft ? "confirmed" : "pending",
    userConfirmed,
    coherent: coherenceAudit.ok,
    paperCount,
    evidenceCount: evidence.length,
    supportEvidenceCount: hasExplicitVerification ? decisionAudit.counts.support : evidence.length,
    boundaryEvidenceCount: decisionAudit.counts.boundary,
    counterEvidenceCount: decisionAudit.counts.counter,
    reviewedEvidenceCount: hasExplicitVerification ? decisionAudit.reviewedCount : 0,
    supportPaperCount: hasExplicitVerification ? decisionAudit.supportPaperCount : paperCount,
    hasExplicitVerification,
    evidence: evidence.slice(0, 8),
    reasons: Array.from(new Set(reasons)).slice(0, 5),
    paragraphParts,
    paragraph: canDraft ? Object.values(paragraphParts).filter(Boolean).join("") : "",
    boundary: composeEvidenceBoundary(evidence, paperCount),
    verificationHref: `/evidence?claimId=${encodeURIComponent(claim.id)}&mode=review#claim-${encodeURIComponent(claim.id)}`,
  };
}

function collectEvidence(claim, allowed) {
  const byKey = new Map();
  const add = (source) => {
    if (!source?.paper?.id || (allowed.size && !allowed.has(source.paper.id))) return;
    const marker = cleanEvidenceText(source.marker);
    if (UNUSABLE_MARKER.test(marker)) return;
    const decision = extractEvidenceDecision(marker);
    const aiSuggestion = extractAiEvidenceSuggestion(marker);
    if (decision === "exclude") return;
    const originalText = cleanEvidenceText(source.originalText);
    const pageNumber = Number(source.pageNumber || 0) || null;
    const explanation = synchronizeEvidencePageStatus(
      cleanEvidenceText(source.explanation || claim.explanation),
      pageNumber,
    );
    const support = assessEvidenceSupportQuality({ originalText, explanation });
    if (!support.ok) return;
    const paperKey = canonicalPaperKey(source.paper);
    const normalizedText = normalizeText(originalText).slice(0, 220);
    if (!normalizedText) return;
    const key = `${paperKey}:${normalizedText}`;
    const item = {
      id: cleanEvidenceText(source.id),
      paperId: source.paper.id,
      paperKey,
      paperTitle: cleanEvidenceText(source.paper.title) || "未命名文献",
      authors: formatAuthors(source.paper),
      year: source.paper.year ? String(source.paper.year) : "年份待核",
      journal: cleanEvidenceText(source.paper.journal) || "期刊待核",
      pageNumber,
      originalText,
      explanation,
      writingUse: cleanEvidenceText(source.writingUse || claim.applicableSection) || "文献综述",
      decision,
      suggestedDecision: aiSuggestion.decision,
      suggestionReason: aiSuggestion.reason,
      suggestionConfidence: aiSuggestion.confidence,
    };
    const previous = byKey.get(key);
    if (!previous || (!previous.pageNumber && item.pageNumber)) byKey.set(key, item);
  };

  for (const item of claim.evidences || []) {
    add({
      id: `evidence:${item.id}`,
      paper: item.paper,
      originalText: item.originalText,
      explanation: item.explanationZh,
      pageNumber: item.pageNumber || item.excerpt?.pageNumber,
      writingUse: item.writingUse,
      marker: `${item.tags || ""}；${item.credibilityNote || ""}`,
    });
  }
  for (const item of claim.evidenceLinks || []) {
    add({
      id: `claim_link:${item.id}`,
      paper: item.paper,
      originalText: item.originalText,
      explanation: item.chineseExplanation,
      pageNumber: item.excerpt?.pageNumber,
      writingUse: item.paperPosition,
      marker: item.relevanceNote,
    });
  }
  const collected = Array.from(byKey.values());
  return collected.sort((left, right) =>
    left.paperTitle.localeCompare(right.paperTitle, "zh-CN"),
  );
}

function synchronizeEvidencePageStatus(text, pageNumber) {
  if (!pageNumber) return text;
  return text.replace(/(?:来源)?页码(?:待核对|待核|待补)/g, `第 ${pageNumber} 页`);
}

function composeVerifiedParagraphParts(input) {
  const supportEvidence = input.evidence.filter((source) => source.decision === "support" || source.decision === "unreviewed");
  const qualificationEvidence = input.evidence.filter((source) => source.decision === "boundary" || source.decision === "counter");
  const sources = supportEvidence.slice(0, 4).map((source) => {
    const page = source.pageNumber ? `，第 ${source.pageNumber} 页` : "，页码待核";
    return `${source.paperTitle}（${source.year}${page}）提供支持：${trimSentence(source.explanation, 100)}`;
  });
  const topic = cleanEvidenceText(input.topic) || input.title;
  const explanation = trimSentence(input.explanation, 180);
  const interpretation = explanation && normalizeText(explanation) !== normalizeText(input.statement)
    ? `中文解释：${ensureSentence(explanation)}`
    : "中文解释：这些材料在不同研究情境中为同一判断提供了交叉参照。";
  const qualification = qualificationEvidence.length
    ? `限定与反向证据：${qualificationEvidence
        .slice(0, 3)
        .map((source) => `${source.paperTitle}提示${source.decision === "counter" ? "相反结果" : "适用边界"}：${trimSentence(source.explanation, 90)}`)
        .join("；")}。`
    : "";
  const paperCount = new Set(input.evidence.map((item) => item.paperKey)).size;
  return {
    judgment: `学术判断：围绕“${topic}”，现有已核验证据支持：${ensureSentence(input.statement)}`,
    evidence: `交叉证据：${sources.join("；")}。`,
    interpretation: `${interpretation}${qualification}`,
    boundary: `适用边界：当前判断只覆盖上述 ${paperCount} 篇本地文献，正式写作仍需说明样本、方法、研究情境与反向证据。`,
  };
}

function composeEvidenceBoundary(evidence, paperCount) {
  const pageReady = evidence.filter((item) => item.pageNumber).length;
  const verifiedPageReady = evidence.filter((item) => item.pageNumber && item.decision !== "unreviewed").length;
  const methodsPending = evidence.some((item) => /期刊待核|年份待核/.test(`${item.journal} ${item.year}`));
  const supportCount = evidence.filter((item) => item.decision === "support").length;
  const qualificationCount = evidence.filter((item) => item.decision === "boundary" || item.decision === "counter").length;
  const decisionDetail = evidence.some((item) => item.decision !== "unreviewed")
    ? `；人工核验为 ${supportCount} 条直接支持、${qualificationCount} 条限定或反向证据`
    : "";
  return `当前由 ${paperCount} 篇独立文献、${evidence.length} 条可解释原文组成${decisionDetail}；${pageReady}/${evidence.length} 条已自动定位页码，其中 ${verifiedPageReady}/${evidence.length} 条经过人工核对${methodsPending ? "，部分题录仍待补齐" : ""}。这只能证明本地材料中的交叉支撑，不能自动代表整个领域共识。`;
}

function formatAuthors(paper) {
  if (typeof paper?.authors === "string") return cleanEvidenceText(paper.authors);
  if (!Array.isArray(paper?.authors)) return "作者待核";
  const names = paper.authors
    .map((item) => cleanEvidenceText(item?.author?.name || item?.name))
    .filter(Boolean);
  return names.join("、") || "作者待核";
}

function compareSynthesisItems(left, right) {
  return Number(right.status === "confirmed") - Number(left.status === "confirmed") || right.paperCount - left.paperCount || right.evidenceCount - left.evidenceCount;
}

function ensureSentence(value) {
  const text = cleanEvidenceText(value);
  return /[。！？!?]$/.test(text) ? text : `${text}。`;
}

function trimSentence(value, max) {
  const text = cleanEvidenceText(value).replace(/[。；;]+$/g, "");
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/[，、；;\s]+$/g, "")}…`;
}

function normalizeText(value) {
  return cleanEvidenceText(value).toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}
