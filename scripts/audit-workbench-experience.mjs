import { PrismaClient } from "@prisma/client";
import { isTitleDerivedTopicPaste, normalizeResearchObjectCandidate } from "../src/lib/academic-topic.mjs";

const prisma = new PrismaClient();

const MAX_EXAMPLES = Number(process.argv.find((arg) => arg.startsWith("--examples="))?.split("=")[1] || 12);
const FAIL_ON_ISSUES = process.argv.includes("--strict");

const coreFields = [
  "researchTopic",
  "researchObject",
  "researchMethods",
  "mainArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
];

const optionalButExplainedFields = [
  "dataSources",
  "theoreticalBases",
  "coreVariables",
  "researchHypotheses",
  "innovations",
  "limitations",
];

const explainableCoreFields = new Set(["mainFindings", "academicContribution", "researchGaps", "futureDirections"]);

function clean(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function normalizeLoose(value) {
  return clean(value)
    .replace(/[()[\]{}.,;:，。；：、'"“”‘’!?？!\\/\-\s_]/g, "")
    .toLowerCase();
}

function hasCjk(value) {
  return /[\u4e00-\u9fff]/.test(clean(value));
}

function looksPlaceholder(value) {
  const text = clean(value);
  return (
    !text ||
    /^(未识别|待确认|待复核|待人工确认|暂缺|暂无|未定位|未定位可靠结论|不适用|unknown|null|undefined)([:：。；;]|$)/i.test(text) ||
    /^(需要复核|需要人工|先补|缺少|需补).{0,40}(证据|结论|摘要|原文|字段|方法|理论)/.test(text)
  );
}

function looksBadJudgment(value) {
  const text = clean(value);
  if (!text) return false;
  if (/^(候选观点|待确认观点|原文证据|证据句|AI\s*核验任务|系统从可读原文)[：:]/i.test(text)) return true;
  if (/感谢|致谢|鸣谢|作者简介|通讯作者|基金项目|参考文献|References|DOI[:：]/i.test(text)) return true;
  if (/^\d{4}[,，。]/.test(text)) return true;
  if (text.length > 220 && !/[。！？；.!?;]/.test(text.slice(0, 180))) return true;
  if (/^[A-Za-z][A-Za-z\s,;:.()-]{90,}$/.test(text) && !hasCjk(text)) return true;
  return false;
}

function looksBadEvidenceText(value) {
  const text = clean(value);
  if (!text) return true;
  const words = text.match(/[A-Za-z]+(?:[-'][A-Za-z]+)*/g) || [];
  const isReadableEnglishSentence =
    !hasCjk(text) &&
    words.length >= 8 &&
    /[.!?;]/.test(text) &&
    !/(?:\b\w\b\s+){5,}|(?:[A-Za-z]\s){8,}/.test(text);
  if (isReadableEnglishSentence) return false;
  return looksBadJudgment(text);
}

function titleTextMismatch(paper) {
  const title = clean(paper.title);
  const source = clean([paper.abstract, paper.keywords, paper.extractedText, paper.pdfText].filter(Boolean).join(" "));
  if (!title || title.length < 6 || source.length < 420) return false;
  if (/^(sr proof|proof|download|paper|article|untitled|unknown)/i.test(title)) return false;
  if (normalizeLoose(source).includes(normalizeLoose(title).slice(0, 18))) return false;

  const terms = titleMatchTerms(title);
  if (terms.length < 2) return false;
  const sourceLoose = normalizeLoose(source);
  const matched = terms.filter((term) => {
    const loose = normalizeLoose(term);
    return loose.length >= 2 && sourceLoose.includes(loose);
  });
  if (terms.length >= 5) return matched.length <= 1;
  if (terms.length >= 3) return matched.length === 0;
  return matched.length === 0 && terms.some((term) => normalizeLoose(term).length >= 5);
}

function titleMatchTerms(title) {
  const normalized = clean(title.replace(/\.(pdf|caj)$/i, "").replace(/[—–-].*$/, ""));
  const terms = new Set();
  const knownTerms = [
    "农业社会化服务",
    "农业技术推广",
    "农民增收",
    "农民收入",
    "数字农业",
    "智慧农业",
    "数字乡村",
    "乡村振兴",
    "数字经济",
    "气候变化",
    "绿色全要素生产率",
    "农业绿色全要素生产率",
    "京津冀",
    "城市化强度",
    "生态韧性",
    "生态效率",
    "农业职业经理人",
    "农技推广",
    "高铁开通",
    "双重差分",
    "风险偏好",
  ];
  for (const term of knownTerms) {
    if (normalized.includes(term)) terms.add(term);
  }

  const chineseOnly = normalized.replace(/[^\u4e00-\u9fff]/g, "");
  for (const part of normalized.split(/[，,。；;、\s/|:：()（）]+/)) {
    const value = clean(part)
      .replace(/^(基于|关于|我国|中国|一种|一个)/, "")
      .replace(/(研究|分析|影响|机制|路径|视角|问题|探析|综述|实证|理论|对策|效应|评价|测度)$/g, "");
    if (/^[\u4e00-\u9fff]{2,12}$/.test(value) && !isGenericTitleTerm(value)) terms.add(value);
    if (/^[A-Za-z][A-Za-z-]{4,}$/.test(value) && !englishTitleStopWords.has(value.toLowerCase())) terms.add(value);
  }

  for (const match of normalized.matchAll(/[A-Za-z][A-Za-z-]{4,}/g)) {
    const word = match[0].toLowerCase();
    if (!englishTitleStopWords.has(word)) terms.add(match[0]);
  }

  if (chineseOnly.length >= 8) {
    for (let index = 0; index <= chineseOnly.length - 4; index += 2) {
      const gram = chineseOnly.slice(index, index + 4);
      if (!isGenericTitleTerm(gram)) terms.add(gram);
      if (terms.size >= 10) break;
    }
  }

  return Array.from(terms).filter((term) => normalizeLoose(term).length >= 2).slice(0, 12);
}

const englishTitleStopWords = new Set(["analysis", "based", "china", "effect", "effects", "empirical", "impact", "impacts", "mechanism", "policy", "research", "study", "using"]);

function isGenericTitleTerm(value) {
  return /^(研究|分析|影响|机制|路径|问题|视角|基于|中国|我国|实证|理论|对策|效应|探析|综述|评价|测度|发展|水平|促进|提升)$/.test(value);
}

function paperKeyInfoValue(paper, field) {
  if (field === "researchMethods") return paper.researchMethod;
  return paper[field];
}

function parseExtractionResult(extraction) {
  if (!extraction?.resultJson) return {};
  try {
    return JSON.parse(extraction.resultJson);
  } catch {
    return {};
  }
}

function latestExtraction(paper) {
  return paper.keyInfoExtractions?.[0] || null;
}

function pendingSuggestionForField(paper, field) {
  const extraction = latestExtraction(paper);
  if (!extraction || extraction.status !== "pending") return "";
  const result = parseExtractionResult(extraction);
  return clean(result?.sources?.[field]?.suggestion || result?.sources?.[field]?.provisionalSuggestion || result?.[field] || "");
}

function hasUsablePendingSuggestion(paper, field) {
  const value = pendingSuggestionForField(paper, field);
  return Boolean(value && !looksPlaceholder(value) && !looksBadJudgment(value));
}

function latestFieldSource(paper, field) {
  const extraction = latestExtraction(paper);
  const result = parseExtractionResult(extraction);
  return result?.sources?.[field] || null;
}

function looksLikeUntranslatedEnglish(value) {
  const text = clean(value);
  if (!text || hasCjk(text)) return false;
  if (!/[A-Za-z]{4,}/.test(text)) return false;
  return text.length >= 45;
}

function tooCloseToSource(value, sourceText) {
  const left = normalizeLoose(value);
  const right = normalizeLoose(sourceText);
  if (left.length < 28 || right.length < 28) return false;
  if (left === right) return true;
  return left.length > 40 && right.includes(left.slice(0, Math.min(left.length, 90)));
}

function fieldSourceIssues(paper, field) {
  const value = clean(paperKeyInfoValue(paper, field));
  const source = latestFieldSource(paper, field);
  const issues = [];
  if (field === "researchTopic" && isTitleDerivedTopicPaste(value, paper.title)) issues.push("researchTopic 直接照抄带体例修饰的题名");
  if (field === "researchObject" && value && !looksPlaceholder(value) && !normalizeResearchObjectCandidate(value)) issues.push("researchObject 不是紧凑的研究对象名词短语");
  if (value && looksLikeUntranslatedEnglish(value)) issues.push(`${field} 缺少中文解释`);
  if (value && source?.sourceText && tooCloseToSource(value, source.sourceText)) issues.push(`${field} 疑似直接贴原文`);
  if (source?.suggestion && source?.sourceText && tooCloseToSource(source.suggestion, source.sourceText)) issues.push(`${field} AI建议疑似直接贴原文`);
  const confidence = Number(source?.evidenceConfidence ?? source?.confidence ?? 0);
  if (source?.reviewStatus === "adopted" && confidence > 0 && confidence < 0.55) issues.push(`${field} 低置信建议被采用`);
  if (value && /^(候选观点|待确认观点|原文证据|证据句|AI\s*核验任务|系统从可读原文)[：:]/i.test(value)) issues.push(`${field} 仍含工作流标签`);
  return issues;
}

function missingCoreIsExplained(paper, field) {
  if (!explainableCoreFields.has(field)) return false;
  const source = latestFieldSource(paper, field);
  if (!source) return false;
  const diagnostic = clean(source.diagnostic || source.reason || source.nextAction || source.sourceText);
  const suggestion = clean(source.suggestion);
  const confidence = Number(source.evidenceConfidence ?? source.confidence ?? 0);
  const markedBlocked =
    source.reviewStatus === "blocked" ||
    source.suggestionType === "no_safe_suggestion" ||
    source.fieldStatus === "no_safe_suggestion" ||
    /没有生成建议|没有足够|未找到|缺少|需补证据|证据不足|交叉验证|不应强行|不适用/.test(diagnostic);
  return !suggestion && Boolean(diagnostic) && (markedBlocked || confidence < 0.46);
}

function scoreCompleteness(paper) {
  const sourceMismatch = titleTextMismatch(paper);
  const missing = [];
  const citationGaps = [];
  if (looksPlaceholder(paper.title) || /^(sr proof|proof|download|paper|article)/i.test(clean(paper.title))) missing.push("题名");
  if (!paper.authors.length) missing.push("作者");
  if (looksPlaceholder(paper.journal)) citationGaps.push("期刊");
  if (!paper.year) citationGaps.push("年份");
  if (looksPlaceholder(paper.abstract)) missing.push("摘要");
  if (sourceMismatch) missing.push("title-text mismatch");
  return {
    score: Math.max(0, 100 - missing.length * 14 - citationGaps.length * 8),
    missing,
    citationGaps,
  };
}

function scoreReadable(paper) {
  const text = clean(paper.extractedText || paper.pdfText);
  const pageCount = paper.pageTexts.length;
  const issues = [];
  if (!text || text.length < 800) issues.push("全文文本不足");
  if (pageCount === 0) issues.push("没有按页文本");
  if (paper.ocrStatus === "needs_ocr") issues.push("需要 OCR");
  if (/[�]{2,}|\(cid:\d+\)/.test(text)) issues.push("可读文本含乱码符号");
  const digitRatio = ((text.match(/\d/g) || []).length / Math.max(text.length, 1));
  if (text.length > 1200 && digitRatio > 0.35) issues.push("数字/表格噪声偏多");
  if (titleTextMismatch(paper)) issues.push("title does not match readable text");
  return {
    score: Math.max(0, 100 - issues.length * 18),
    issues,
  };
}

function scoreKeyInfo(paper) {
  const missingCoreRaw = coreFields.filter((field) => looksPlaceholder(paperKeyInfoValue(paper, field)));
  const explainedMissingCore = missingCoreRaw.filter((field) => missingCoreIsExplained(paper, field));
  const missingCore = missingCoreRaw.filter((field) => !explainedMissingCore.includes(field));
  const pendingCore = missingCore.filter((field) => hasUsablePendingSuggestion(paper, field));
  const unresolvedMissingCore = missingCore.filter((field) => !hasUsablePendingSuggestion(paper, field));
  const badCore = coreFields.filter((field) => looksBadJudgment(paperKeyInfoValue(paper, field)));
  const optionalUnresolved = optionalButExplainedFields.filter((field) => looksBadJudgment(paperKeyInfoValue(paper, field)));
  const sourceIssues = [...coreFields, ...optionalButExplainedFields].flatMap((field) => fieldSourceIssues(paper, field));
  const confirmedExtraction = paper.keyInfoExtractions.some((item) => item.status === "confirmed");
  const pendingExtraction = paper.keyInfoExtractions.some((item) => item.status === "pending");
  const score = Math.max(
    0,
    100 -
      unresolvedMissingCore.length * 8 -
      pendingCore.length * 7 -
      explainedMissingCore.length * 1 -
      badCore.length * 16 -
      optionalUnresolved.length * 8 -
      sourceIssues.length * 8 -
      (confirmedExtraction ? 0 : pendingExtraction ? 10 : 18),
  );
  return {
    score,
    missingCore: unresolvedMissingCore,
    explainedMissingCore,
    pendingCore,
    badCore,
    optionalUnresolved,
    sourceIssues,
    confirmedExtraction,
    pendingExtraction,
  };
}

function evidenceRecordIsInactive(item) {
  const marker = clean(
    [item.note, item.tags, item.credibilityNote, item.relevanceNote]
      .filter(Boolean)
      .join(" "),
  );
  return /原文无法定位|不可采用|已失效|已撤销/.test(marker) || /自动候选/.test(clean(item.tags));
}

function scoreEvidence(paper) {
  const activeExcerpts = paper.excerpts.filter((item) => !evidenceRecordIsInactive(item));
  const activeEvidences = paper.evidences.filter((item) => !evidenceRecordIsInactive(item));
  const activeEvidenceLinks = paper.evidenceLinks.filter((item) => !evidenceRecordIsInactive(item));
  const materialCount = activeExcerpts.length;
  const formalEvidenceCount = activeEvidences.length + activeEvidenceLinks.length;
  const evidenceCount = materialCount + formalEvidenceCount;
  const pendingEvidenceSuggestions = paper.aiSuggestions?.length || 0;
  const issues = [];
  if (evidenceCount === 0 && pendingEvidenceSuggestions === 0) issues.push("没有摘录/证据句");
  if (evidenceCount === 0 && pendingEvidenceSuggestions > 0) issues.push("只有候选证据，尚未确认入链");
  if (activeExcerpts.some((item) => looksBadEvidenceText(item.content))) issues.push("摘录疑似低质");
  if (activeEvidences.some((item) => looksBadEvidenceText(item.originalText))) issues.push("证据链疑似低质");
  const candidateBonus = Math.min(pendingEvidenceSuggestions * 2, 6);
  const rawScore = 8 + Math.min(materialCount * 5, 20) + Math.min(formalEvidenceCount * 14, 56) + candidateBonus - issues.length * 10;
  return {
    score: Math.max(0, Math.min(formalEvidenceCount ? 92 : 35, rawScore)),
    evidenceCount,
    materialCount,
    formalEvidenceCount,
    pendingEvidenceSuggestions,
    issues,
  };
}

function scoreKnowledge(paper) {
  const nodeCount = paper.knowledgeNodes.length;
  const confirmed = paper.knowledgeNodes.filter((item) => item.node.confirmedByUser || item.node.status !== "draft").length;
  const completed = paper.knowledgeNodes.filter((item) => item.node.confirmedByUser && item.node.status === "completed").length;
  const issues = [];
  if (nodeCount === 0) issues.push("未进入知识网络");
  if (nodeCount > 0 && confirmed === 0) issues.push("节点仍未确认");
  if (paper.knowledgeNodes.some((item) => looksBadJudgment(item.node.title))) issues.push("节点标题疑似低质");
  const rawScore = 10 + Math.min(confirmed * 10, 50) + Math.min(completed * 15, 30) - issues.length * 12;
  return {
    score: Math.max(0, Math.min(confirmed ? 92 : 35, rawScore)),
    nodeCount,
    confirmed,
    completed,
    issues,
  };
}

function level(score) {
  if (score >= 90) return "优秀";
  if (score >= 80) return "可用";
  if (score >= 70) return "需优化";
  return "影响使用";
}

function weightedScore(parts) {
  return Math.round(
    parts.metadata.score * 0.18 +
      parts.readable.score * 0.2 +
      parts.keyInfo.score * 0.26 +
      parts.evidence.score * 0.18 +
      parts.knowledge.score * 0.18,
  );
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      authors: { include: { author: true } },
      pageTexts: { select: { id: true }, take: 2 },
      excerpts: { select: { content: true, note: true, tags: true }, take: 5 },
      evidences: { select: { originalText: true, credibilityNote: true }, take: 5 },
      evidenceLinks: { select: { originalText: true, relevanceNote: true }, take: 5 },
      keyInfoExtractions: { select: { status: true, resultJson: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 5 },
      aiSuggestions: { where: { type: "evidence_claim", status: "pending" }, select: { id: true }, take: 5 },
      knowledgeNodes: {
        include: {
          node: { select: { title: true, status: true, confirmedByUser: true } },
        },
        take: 8,
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const rows = papers.map((paper) => {
    const parts = {
      metadata: scoreCompleteness(paper),
      readable: scoreReadable(paper),
      keyInfo: scoreKeyInfo(paper),
      evidence: scoreEvidence(paper),
      knowledge: scoreKnowledge(paper),
    };
    const score = weightedScore(parts);
    const issues = [
      ...parts.metadata.missing.map((item) => `基础信息缺失：${item}`),
      ...parts.readable.issues.map((item) => `阅读问题：${item}`),
      ...parts.keyInfo.missingCore.slice(0, 4).map((item) => `精读核心字段缺失：${item}`),
      ...parts.keyInfo.badCore.map((item) => `精读字段疑似低质：${item}`),
      ...parts.keyInfo.sourceIssues.slice(0, 6).map((item) => `精读来源问题：${item}`),
      ...parts.evidence.issues.map((item) => `证据问题：${item}`),
      ...parts.knowledge.issues.map((item) => `知识网络问题：${item}`),
    ];
    const citationTodos = parts.metadata.citationGaps.map((item) => `引用前待补：${item}`);
    return {
      id: paper.id,
      title: clean(paper.title).slice(0, 72),
      score,
      level: level(score),
      parts: {
        metadata: parts.metadata.score,
        readable: parts.readable.score,
        keyInfo: parts.keyInfo.score,
        evidence: parts.evidence.score,
        knowledge: parts.knowledge.score,
      },
      issues,
      citationTodos,
    };
  });

  const average = rows.length ? Math.round(rows.reduce((sum, row) => sum + row.score, 0) / rows.length) : 0;
  const summary = {
    total: rows.length,
    average,
    level: level(average),
    excellent: rows.filter((row) => row.score >= 90).length,
    usable: rows.filter((row) => row.score >= 80).length,
    needsWork: rows.filter((row) => row.score < 80).length,
    citationTodoCount: rows.filter((row) => row.citationTodos.length).length,
    weakestDimensions: dimensionAverages(rows),
  };
  const problemExamples = rows
    .filter((row) => row.issues.length)
    .sort((a, b) => a.score - b.score)
    .slice(0, MAX_EXAMPLES);

  const citationTodoExamples = rows
    .filter((row) => row.citationTodos.length)
    .sort((a, b) => b.citationTodos.length - a.citationTodos.length || a.score - b.score)
    .slice(0, MAX_EXAMPLES)
    .map((row) => ({ id: row.id, title: row.title, score: row.score, citationTodos: row.citationTodos }));

  console.log(JSON.stringify({ summary, problemExamples, citationTodoExamples }, null, 2));

  if (FAIL_ON_ISSUES && summary.average < 80) process.exitCode = 1;
}

function dimensionAverages(rows) {
  const keys = ["metadata", "readable", "keyInfo", "evidence", "knowledge"];
  return keys
    .map((key) => ({
      name: key,
      score: rows.length ? Math.round(rows.reduce((sum, row) => sum + row.parts[key], 0) / rows.length) : 0,
    }))
    .sort((a, b) => a.score - b.score);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
