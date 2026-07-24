import { doesEvidenceSupportField } from "./key-info-grounding.mjs";
import { synthesisSignalFamilies } from "./claim-synthesis-quality.mjs";

const GENERIC_CHINESE = new Set(["本文", "研究", "结果", "发现", "作者", "认为", "指出", "表明", "影响", "作用", "关系", "机制", "农业", "农户", "可以", "能够"]);

export function assessClaimEvidenceSupport({ claimTitle, originalText, topic } = {}) {
  const title = clean(claimTitle, 500);
  const evidence = clean(originalText, 1600);
  if (title.length < 6 || evidence.length < 18) return { ok: false, score: 0, reason: "观点或原文证据不完整" };

  const claimedNumbers = title.replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || [];
  const evidenceNumbers = new Set(evidence.replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || []);
  if (claimedNumbers.some((number) => !evidenceNumbers.has(number))) {
    return { ok: false, score: 0.2, reason: "观点包含原文中没有的统计数字" };
  }
  const claimFamilies = synthesisSignalFamilies(title);
  const evidenceFamilies = synthesisSignalFamilies(evidence);
  const missingFamilies = claimFamilies.filter((family) => !evidenceFamilies.includes(family));
  if (missingFamilies.length) {
    return { ok: false, score: 0.25, reason: `原文没有支撑观点中的核心维度：${missingFamilies.join("、")}` };
  }
  if (hasDirectionalConflict(title, evidence)) {
    return { ok: false, score: 0.15, reason: "观点的作用方向与原文相反" };
  }

  const groundedJudgment =
    doesEvidenceSupportField("mainArguments", title, evidence) ||
    doesEvidenceSupportField("mainFindings", title, evidence) ||
    doesEvidenceSupportField("secondaryArguments", title, evidence);
  if (groundedJudgment) return { ok: true, score: 0.9, reason: "观点对象、作用维度和原文判断相符" };

  const overlap = meaningfulOverlap(title, evidence);
  const topicFamilies = synthesisSignalFamilies(topic);
  const topicAligned = !topicFamilies.length || topicFamilies.some((family) => evidenceFamilies.includes(family));
  if (overlap >= 0.5 && topicAligned) return { ok: true, score: Number((0.55 + overlap * 0.3).toFixed(2)), reason: "观点与原文共享足够的具体概念" };

  return { ok: false, score: Number((overlap * 0.5).toFixed(2)), reason: "原文虽然存在于 PDF，但不足以推出这条观点" };
}

function clean(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function hasDirectionalConflict(claim, evidence) {
  const positive = /提高|增加|促进|增强|改善|扩大|上升|正向|higher|increase|improve|promot|enhanc|positive/i;
  const negative = /降低|减少|抑制|削弱|恶化|缩小|下降|负向|lower|decrease|reduce|inhibit|weaken|negative/i;
  return (positive.test(claim) && negative.test(evidence) && !positive.test(evidence)) ||
    (negative.test(claim) && positive.test(evidence) && !negative.test(evidence));
}

function meaningfulOverlap(claim, evidence) {
  const tokens = semanticTokens(claim);
  if (!tokens.length) return 0;
  const normalizedEvidence = evidence.toLowerCase();
  const matched = tokens.filter((token) => normalizedEvidence.includes(token.toLowerCase()));
  return matched.length / tokens.length;
}

function semanticTokens(value) {
  const tokens = new Set();
  for (const token of value.toLowerCase().match(/[a-z][a-z-]{3,}/g) || []) tokens.add(token);
  for (const chunk of value.match(/[\u4e00-\u9fff]{2,}/g) || []) {
    if (chunk.length <= 6 && !GENERIC_CHINESE.has(chunk)) tokens.add(chunk);
    for (let size = Math.min(6, chunk.length); size >= 3 && tokens.size < 18; size -= 1) {
      for (let index = 0; index + size <= chunk.length && tokens.size < 18; index += Math.max(1, size - 2)) {
        const token = chunk.slice(index, index + size);
        if (!GENERIC_CHINESE.has(token)) tokens.add(token);
      }
    }
  }
  return Array.from(tokens).slice(0, 18);
}
