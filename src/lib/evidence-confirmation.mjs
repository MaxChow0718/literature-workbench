const BAD_SOURCE_PATTERNS = [
  /[�]{2,}|\(cid:\d+\)/i,
  /(?:\?\s*){6,}|(?:？\s*){6,}/,
  /基金|项目来源|作者简介|通讯作者|参考文献|References|Bibliography|CNKI|中国知网/i,
  /^(?:致谢|Acknowledg(?:e)?ments?)\b/i,
];

const GENERIC_CLAIM_PATTERNS = [
  /^(?:候选观点|待确认观点|候选判断|待判断|未识别|暂无|待补充)(?:[:：]|$)/,
  /(?:的候选判断|需要进一步确认|尚不能形成稳定判断)$/,
];

const TEMPLATE_EXPLANATION_PATTERNS = [
  /这条候选证据来自《.+》/,
  /系统推荐后由用户确认/,
  /正式写作前仍需核对/,
  /根据文献内容生成/,
  /待人工确认/,
  /这句话与.+有关，但还需要你补/,
  /这句话可理解为：文献围绕.+给出了一个研究发现或判断/,
  /适合先作为候选证据/,
];

const EVIDENCE_DECISION_LABELS = {
  support: "支持",
  boundary: "限定",
  counter: "反向",
  exclude: "排除",
};

const EVIDENCE_DECISION_PATTERN = /人工核验\s*[:：]\s*(支持|限定|反向|排除)/;
const EVIDENCE_DECISION_REMOVE_PATTERN = /(?:\s*[,，;；]\s*)?人工核验\s*[:：]\s*(?:支持|限定|反向|排除)/g;
const AI_EVIDENCE_DECISION_PATTERN = /AI预判\s*[:：]\s*(支持|限定|反向|排除)/;
const AI_EVIDENCE_DECISION_REMOVE_PATTERN = /(?:\s*[,，;；]\s*)?AI预判\s*[:：]\s*(?:支持|限定|反向|排除)/g;
const AI_EVIDENCE_CONFIDENCE_PATTERN = /AI预判置信度\s*[:：]\s*(\d{1,3})/;
const AI_EVIDENCE_CONFIDENCE_REMOVE_PATTERN = /(?:\s*[,，;；]\s*)?AI预判置信度\s*[:：]\s*\d{1,3}/g;
const AI_EVIDENCE_REASON_PATTERN = /AI预判理由\s*[:：]\s*([^；;\n]{4,220})/;
const AI_EVIDENCE_REASON_REMOVE_PATTERN = /(?:\s*[,，;；]\s*)?AI预判理由\s*[:：]\s*[^；;\n]{0,220}/g;

export function assessAdoptedEvidenceConfirmation(input = {}) {
  const statement = cleanEvidenceText(input.statement || input.title);
  const supportQuality = assessEvidenceSupportQuality(input);
  const { originalText, explanation } = supportQuality;
  const reasons = [...supportQuality.reasons];

  if (statement.length < 8) reasons.push("观点表述过短");
  if (statement.length > 240) reasons.push("观点表述过长，仍像原文摘录");
  if (GENERIC_CLAIM_PATTERNS.some((pattern) => pattern.test(statement))) reasons.push("观点仍是泛化候选标题");
  if (isBadEvidenceSource(statement, { allowLongMetadata: true })) reasons.push("观点疑似页眉、致谢、参考文献或乱码");

  if (normalizedContains(originalText, statement) && compactText(statement).length >= 32) reasons.push("观点只是原文照抄，尚未形成学术判断");

  return {
    ok: reasons.length === 0,
    reasons: Array.from(new Set(reasons)),
    statement,
    originalText,
    explanation,
  };
}

export function assessEvidenceSupportQuality(input = {}) {
  const originalText = cleanEvidenceText(input.originalText);
  const explanation = cleanEvidenceText(input.explanation);
  const reasons = [];
  if (originalText.length < 24) reasons.push("原文证据少于 24 字");
  if (originalText.length > 2200) reasons.push("原文证据过长，尚未定位到可核对语句");
  if (isBadEvidenceSource(originalText)) reasons.push("原文证据疑似页眉、致谢、参考文献、纯数字或乱码");
  if (explanation.length < 12) reasons.push("中文解释不足");
  if (isBadEvidenceSource(explanation, { allowLongMetadata: true })) reasons.push("中文解释疑似乱码或无有效语义");
  if (TEMPLATE_EXPLANATION_PATTERNS.some((pattern) => pattern.test(explanation))) reasons.push("中文解释仍是系统模板");
  if (normalizedContains(originalText, explanation) && compactText(explanation).length >= 42) reasons.push("中文解释只是原文照抄");
  return { ok: reasons.length === 0, reasons: Array.from(new Set(reasons)), originalText, explanation };
}

export function markEvidenceTagsConfirmed(tags) {
  const originalValues = cleanEvidenceText(tags)
    .split(/[,;，；]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const values = originalValues.filter((item) => !["候选证据", "待复核", "待用户确认", "AI建议", "AI 建议"].includes(item));
  if (!values.includes("用户确认")) values.unshift("用户确认");
  if (originalValues.some((item) => ["候选证据", "AI建议", "AI 建议"].includes(item)) && !values.includes("AI建议已采用")) {
    values.push("AI建议已采用");
  }
  if (!values.includes("待核页码")) values.push("待核页码");
  return Array.from(new Set(values)).join(",");
}

export function assessEvidenceReviewState(tags) {
  const tagSet = new Set(
    cleanEvidenceText(tags)
      .split(/[,;，；]+/)
      .map((item) => item.trim())
      .filter(Boolean),
  );
  const confirmed = tagSet.has("用户确认");
  const pendingTags = ["待复核", "待用户确认", "AI建议", "AI 建议", "候选证据"].filter((tag) => tagSet.has(tag));
  return {
    confirmed,
    pending: !confirmed && pendingTags.length > 0,
    pendingTags,
    contradictory: confirmed && pendingTags.length > 0,
    aiAssisted: tagSet.has("AI建议已采用") || tagSet.has("AI建议") || tagSet.has("AI 建议") || tagSet.has("AI跨文献综合"),
  };
}

export function assessCrossPaperConfirmation(tags, evidenceItems = []) {
  const tagSet = new Set(
    cleanEvidenceText(tags)
      .split(/[,;，；]+/)
      .map((item) => item.trim())
      .filter(Boolean),
  );
  const crossPaper = tagSet.has("AI跨文献综合");
  const hasExplicitDecisions = evidenceItems.some((item) => extractEvidenceDecision(item?.marker) !== "unreviewed");
  const usablePaperIds = new Set(
    evidenceItems
      .filter((item) => cleanEvidenceText(item?.originalText).length >= 24)
      .filter((item) => !/不可采用|AI复核未通过|证据无法定位|原文无法定位/.test(cleanEvidenceText(item?.marker)))
      .filter((item) => !hasExplicitDecisions || extractEvidenceDecision(item?.marker) === "support")
      .map((item) => cleanEvidenceText(item?.paperId))
      .filter(Boolean),
  );
  return {
    crossPaper,
    paperCount: usablePaperIds.size,
    ok: !crossPaper || usablePaperIds.size >= 2,
  };
}

export function normalizeEvidenceDecision(value) {
  return Object.prototype.hasOwnProperty.call(EVIDENCE_DECISION_LABELS, value) ? value : "unreviewed";
}

export function extractEvidenceDecision(marker) {
  const match = cleanEvidenceText(marker).match(EVIDENCE_DECISION_PATTERN);
  if (!match?.[1]) return "unreviewed";
  return Object.entries(EVIDENCE_DECISION_LABELS).find(([, label]) => label === match[1])?.[0] || "unreviewed";
}

export function applyEvidenceDecisionMarker(marker, decision) {
  const normalizedDecision = normalizeEvidenceDecision(decision);
  const cleaned = cleanEvidenceText(marker)
    .replace(EVIDENCE_DECISION_REMOVE_PATTERN, "")
    .replace(/^[,，;；\s]+|[,，;；\s]+$/g, "")
    .replace(/\s*([,，;；])\s*\1+/g, "$1");
  if (normalizedDecision === "unreviewed") return cleaned;
  const decisionMarker = `人工核验:${EVIDENCE_DECISION_LABELS[normalizedDecision]}`;
  return [cleaned, decisionMarker].filter(Boolean).join("；");
}

export function extractAiEvidenceSuggestion(marker) {
  const text = cleanEvidenceText(marker);
  const decisionMatch = text.match(AI_EVIDENCE_DECISION_PATTERN);
  const confidenceMatch = text.match(AI_EVIDENCE_CONFIDENCE_PATTERN);
  const reasonMatch = text.match(AI_EVIDENCE_REASON_PATTERN);
  const decision = decisionMatch?.[1]
    ? Object.entries(EVIDENCE_DECISION_LABELS).find(([, label]) => label === decisionMatch[1])?.[0] || "unreviewed"
    : "unreviewed";
  const confidenceValue = confidenceMatch?.[1] ? Number(confidenceMatch[1]) : null;
  return {
    decision,
    confidence: Number.isFinite(confidenceValue) ? Math.max(0, Math.min(100, Math.round(confidenceValue))) : null,
    reason: cleanEvidenceText(reasonMatch?.[1]),
  };
}

export function applyAiEvidenceSuggestionMarker(marker, suggestion = {}) {
  const decision = normalizeEvidenceDecision(suggestion.decision);
  const confidenceValue = Number(suggestion.confidence);
  const confidence = Number.isFinite(confidenceValue) ? Math.max(0, Math.min(100, Math.round(confidenceValue))) : null;
  const reason = cleanEvidenceText(suggestion.reason).replace(/[；;\n]+/g, "，").slice(0, 220);
  const cleaned = cleanEvidenceText(marker)
    .replace(AI_EVIDENCE_DECISION_REMOVE_PATTERN, "")
    .replace(AI_EVIDENCE_CONFIDENCE_REMOVE_PATTERN, "")
    .replace(AI_EVIDENCE_REASON_REMOVE_PATTERN, "")
    .replace(/^[,，;；\s]+|[,，;；\s]+$/g, "")
    .replace(/\s*([,，;；])\s*\1+/g, "$1");
  if (decision === "unreviewed") return cleaned;
  return [
    cleaned,
    `AI预判:${EVIDENCE_DECISION_LABELS[decision]}`,
    confidence === null ? "" : `AI预判置信度:${confidence}`,
    reason ? `AI预判理由:${reason}` : "",
  ].filter(Boolean).join("；");
}

export function assessEvidenceDecisionSet(items = []) {
  const normalized = (Array.isArray(items) ? items : []).map((item) => ({
    id: cleanEvidenceText(item?.id),
    paperId: cleanEvidenceText(item?.paperId),
    decision: normalizeEvidenceDecision(item?.decision),
  }));
  const supportPaperIds = new Set(
    normalized.filter((item) => item.decision === "support" && item.paperId).map((item) => item.paperId),
  );
  const counts = { support: 0, boundary: 0, counter: 0, exclude: 0, unreviewed: 0 };
  for (const item of normalized) counts[item.decision] += 1;
  const reasons = [];
  if (normalized.length < 2) reasons.push("至少需要核验两条原文证据");
  if (counts.unreviewed) reasons.push(`还有 ${counts.unreviewed} 条证据未判断作用`);
  if (supportPaperIds.size < 2) reasons.push(`目前只有 ${supportPaperIds.size} 篇独立文献被标记为直接支持`);
  return {
    ok: reasons.length === 0,
    reasons,
    reviewedCount: normalized.length - counts.unreviewed,
    supportPaperCount: supportPaperIds.size,
    counts,
  };
}

export function cleanEvidenceText(value) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isBadEvidenceSource(value, options = {}) {
  const text = cleanEvidenceText(value);
  if (!text) return true;
  if (/^\d+(?:\s+\d+){5,}$/.test(text)) return true;
  if ((text.match(/[0-9]/g)?.length ?? 0) > text.length * 0.48) return true;
  if (BAD_SOURCE_PATTERNS.some((pattern) => pattern.test(text)) && (!options.allowLongMetadata || text.length < 160)) return true;
  const semantic = text.match(/[A-Za-z\u3400-\u9fff]/g)?.length ?? 0;
  return semantic < Math.min(10, Math.max(4, Math.round(text.length * 0.18)));
}

function compactText(value) {
  return cleanEvidenceText(value)
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

function normalizedContains(source, candidate) {
  const sourceCompact = compactText(source);
  const candidateCompact = compactText(candidate);
  return candidateCompact.length > 0 && sourceCompact.includes(candidateCompact);
}
