import { extractEvidenceDecision } from "./evidence-confirmation.mjs";

const MIN_SOURCE_TEXT_LENGTH = 18;

export function buildClaimEvidenceTrace(claim = {}) {
  const claimId = cleanText(claim.id);
  const statement = cleanText(claim.statement || claim.title);
  const sources = dedupeEvidenceSources([
    ...(Array.isArray(claim.evidences) ? claim.evidences.map((item) => ({ ...item, recordType: "evidence" })) : []),
    ...(Array.isArray(claim.evidenceLinks) ? claim.evidenceLinks.map((item) => ({ ...item, recordType: "evidenceLink" })) : []),
  ])
    .map((source, index) => buildSourceTrace({ claimId, statement, source, index }))
    .sort(compareTraceSources);

  const completeCount = sources.filter((source) => source.status === "complete").length;
  const usableCount = sources.filter((source) => source.status !== "blocked").length;
  const paperCount = new Set(sources.map((source) => source.paperId).filter(Boolean)).size;
  const pageCoveredCount = sources.filter((source) => source.pageNumber).length;
  const sourceTextCoveredCount = sources.filter((source) => source.originalText.length >= MIN_SOURCE_TEXT_LENGTH).length;
  const readerLocatorCoveredCount = sources.filter((source) => source.readerHref && source.locatorType !== "none").length;
  const averageScore = sources.length
    ? Math.round(sources.reduce((sum, source) => sum + source.score, 0) / sources.length)
    : 0;
  const missing = aggregateMissing(sources);
  const status =
    sources.length > 0 && completeCount === sources.length
      ? "complete"
      : usableCount > 0
        ? "partial"
        : "blocked";

  return {
    claimId,
    statement,
    status,
    score: averageScore,
    sourceCount: sources.length,
    usableCount,
    completeCount,
    paperCount,
    pageCoverage: ratio(pageCoveredCount, sources.length),
    sourceTextCoverage: ratio(sourceTextCoveredCount, sources.length),
    readerLocatorCoverage: ratio(readerLocatorCoveredCount, sources.length),
    missing,
    sources,
    summary:
      status === "complete"
        ? `${sources.length} 条证据均可回到原文与页码核验。`
        : status === "partial"
          ? `${usableCount}/${sources.length} 条证据可用；${formatMissing(missing)}。`
          : sources.length
            ? `当前证据不足以追溯主张；${formatMissing(missing)}。`
            : "当前观点还没有绑定任何原文证据。",
    nextAction:
      status === "complete"
        ? "可以进入跨文献比较；正式写作前仍需核对语境、样本和方法边界。"
        : firstRepairAction(sources, missing),
  };
}

export function buildSourceTrace({ claimId = "", statement = "", source = {}, index = 0 } = {}) {
  const paper = source.paper && typeof source.paper === "object" ? source.paper : {};
  const excerpt = source.excerpt && typeof source.excerpt === "object" ? source.excerpt : {};
  const paperId = cleanText(source.paperId || paper.id);
  const evidenceId = cleanText(source.id);
  const excerptId = cleanText(source.excerptId || excerpt.id);
  const paperTitle = cleanText(paper.title);
  const originalText = cleanText(source.originalText || excerpt.content);
  const pageNumber = positiveInteger(source.pageNumber || excerpt.pageNumber);
  const sourceSection = cleanText(excerpt.sourceSection || source.sourceSection || source.paperPosition || source.writingUse);
  const explanation = cleanText(source.explanationZh || source.chineseExplanation || excerpt.comment);
  const decision = extractEvidenceDecision(
    [source.tags, source.credibilityNote, source.relevanceNote, source.userNote]
      .map(cleanText)
      .filter(Boolean)
      .join("；"),
  ) || "unreviewed";
  const missing = [];

  if (!statement) missing.push("claim");
  if (!paperId || !paperTitle) missing.push("paper");
  if (originalText.length < MIN_SOURCE_TEXT_LENGTH) missing.push("sourceText");
  if (!pageNumber) missing.push("pageNumber");
  if (!excerptId) missing.push("excerptAnchor");

  const score = traceabilityScore({
    statement,
    paperId,
    paperTitle,
    originalText,
    pageNumber,
    excerptId,
    sourceSection,
    doi: paper.doi,
    year: paper.year,
    authors: paper.authors,
  });
  const mandatoryMissing = missing.some((item) => ["claim", "paper", "sourceText", "pageNumber"].includes(item));
  const status = !mandatoryMissing
    ? "complete"
    : score >= 58 && paperId && originalText.length >= MIN_SOURCE_TEXT_LENGTH
      ? "usable"
      : "blocked";
  const query = originalText.slice(0, 160) || statement.slice(0, 160);
  const readerParams = new URLSearchParams();
  if (paperId) readerParams.set("paperId", paperId);
  if (pageNumber) readerParams.set("page", String(pageNumber));
  if (query) readerParams.set("q", query);
  if (claimId) readerParams.set("claimId", claimId);
  if (evidenceId) readerParams.set("evidenceId", evidenceId);
  const readerHref = paperId ? `/reader?${readerParams.toString()}` : "";
  const locatorType = excerptId
    ? "excerpt"
    : pageNumber && query
      ? "page_text_query"
      : pageNumber
        ? "page"
        : query && paperId
          ? "text_query"
          : "none";

  return {
    traceId: `${claimId || "claim"}:${evidenceId || excerptId || paperId || index}`,
    recordType: source.recordType || "evidence",
    evidenceId,
    excerptId,
    paperId,
    paperTitle,
    journal: cleanText(paper.journal),
    year: positiveInteger(paper.year),
    doi: normalizeDoi(paper.doi),
    authors: normalizeAuthors(paper.authors),
    originalText,
    explanation,
    pageNumber,
    sourceSection,
    decision,
    score,
    status,
    missing,
    readerHref,
    locatorType,
    locatorLabel: pageNumber ? `第 ${pageNumber} 页${sourceSection ? ` · ${sourceSection}` : ""}` : sourceSection || "页码待补",
  };
}

function traceabilityScore(input) {
  let score = 0;
  if (cleanText(input.statement)) score += 12;
  if (cleanText(input.paperId) && cleanText(input.paperTitle)) score += 16;
  if (cleanText(input.originalText).length >= MIN_SOURCE_TEXT_LENGTH) score += 28;
  if (positiveInteger(input.pageNumber)) score += 22;
  if (cleanText(input.excerptId)) score += 10;
  else if (positiveInteger(input.pageNumber) && cleanText(input.originalText).length >= MIN_SOURCE_TEXT_LENGTH) score += 8;
  if (cleanText(input.sourceSection)) score += 4;
  if (normalizeDoi(input.doi)) score += 3;
  if (positiveInteger(input.year)) score += 2;
  if (normalizeAuthors(input.authors).length) score += 3;
  return Math.min(100, score);
}

function dedupeEvidenceSources(items) {
  const chosen = new Map();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const excerptId = cleanText(item.excerptId || item.excerpt?.id);
    const paperId = cleanText(item.paperId || item.paper?.id);
    const originalText = normalizeKey(item.originalText || item.excerpt?.content);
    const key = excerptId ? `excerpt:${excerptId}` : `${paperId}:${originalText.slice(0, 180)}`;
    if (!key || key === ":") continue;
    const current = chosen.get(key);
    if (!current || evidenceRichness(item) > evidenceRichness(current)) chosen.set(key, item);
  }
  return Array.from(chosen.values());
}

function evidenceRichness(item) {
  return [
    item.pageNumber || item.excerpt?.pageNumber,
    item.excerptId || item.excerpt?.id,
    item.originalText || item.excerpt?.content,
    item.explanationZh || item.chineseExplanation,
    item.paper?.doi,
  ].filter(Boolean).length + (item.recordType === "evidence" ? 1 : 0);
}

function compareTraceSources(left, right) {
  if (left.status !== right.status) return statusRank(right.status) - statusRank(left.status);
  if (left.score !== right.score) return right.score - left.score;
  return left.paperTitle.localeCompare(right.paperTitle, "zh-CN");
}

function statusRank(status) {
  return ({ complete: 3, usable: 2, blocked: 1 })[status] || 0;
}

function aggregateMissing(sources) {
  const counts = {};
  for (const source of sources) {
    for (const item of source.missing) counts[item] = (counts[item] || 0) + 1;
  }
  return Object.entries(counts)
    .map(([field, count]) => ({ field, label: missingLabel(field), count }))
    .sort((left, right) => right.count - left.count);
}

function firstRepairAction(sources, missing) {
  if (!sources.length) return "先从阅读页保存一条能够直接支撑该观点的原文摘录。";
  const fields = new Set(missing.map((item) => item.field));
  if (fields.has("sourceText")) return "先打开原文，重新选择完整证据句，避免仅保存标题、残句或解释。";
  if (fields.has("pageNumber")) return "先打开原文定位页码；没有页码的材料不会进入可投稿综述。";
  if (fields.has("paper")) return "先修复来源文献关系和题名，再继续综合。";
  if (fields.has("excerptAnchor")) return "建议把证据保存为摘录锚点，后续可直接跳回原文。";
  return "核对证据与观点的语义关系，并标记为直接支持、边界条件或反向证据。";
}

function formatMissing(missing) {
  if (!missing.length) return "仍需核对证据语境";
  return missing.slice(0, 3).map((item) => `${item.label} ${item.count} 条`).join("、");
}

function missingLabel(field) {
  return ({
    claim: "主张缺失",
    paper: "来源文献缺失",
    sourceText: "原文证据不足",
    pageNumber: "页码缺失",
    excerptAnchor: "摘录锚点缺失",
  })[field] || field;
}

function ratio(value, total) {
  return total ? Math.round((value / total) * 100) : 0;
}

function normalizeAuthors(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => cleanText(item?.author?.name || item?.name || item))
      .filter(Boolean);
  }
  return cleanText(value)
    .split(/[;；、]/)
    .map(cleanText)
    .filter(Boolean);
}

function normalizeDoi(value) {
  return cleanText(value)
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi\s*[:：]\s*/i, "")
    .replace(/[),.;，。]+$/, "")
    .trim();
}

function normalizeKey(value) {
  return cleanText(value).toLowerCase().replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "");
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function cleanText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}
