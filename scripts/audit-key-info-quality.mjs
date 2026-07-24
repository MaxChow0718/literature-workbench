import { PrismaClient } from "@prisma/client";
import { isClosedKeyInfoSourceReview } from "../src/lib/key-info-review-state.mjs";
import { keyInfoTextQualityIssue } from "../src/lib/key-info-grounding.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const strict = process.argv.includes("--strict");
const maxExamples = Number(process.argv.find((arg) => arg.startsWith("--examples="))?.split("=")[1] || 40);

const paperFields = [
  "researchTopic",
  "researchObject",
  "researchRegion",
  "dataSources",
  "researchMethod",
  "theoreticalBases",
  "coreVariables",
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "quotableStatements",
  "relevanceToUser",
];

const extractionToPaperField = {
  researchTopic: "researchTopic",
  researchObject: "researchObject",
  researchRegion: "researchRegion",
  dataSources: "dataSources",
  researchMethods: "researchMethod",
  theoreticalBases: "theoreticalBases",
  coreVariables: "coreVariables",
  researchHypotheses: "researchHypotheses",
  mainArguments: "mainArguments",
  secondaryArguments: "secondaryArguments",
  mainFindings: "mainFindings",
  academicContribution: "academicContribution",
  researchGaps: "researchGaps",
  futureDirections: "futureDirections",
  innovations: "innovations",
  limitations: "limitations",
  quotableStatements: "quotableStatements",
  relevanceToUser: "relevanceToUser",
};

const interpretiveFields = new Set([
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
]);

const requiredKeyFields = new Set(["researchTopic", "researchObject", "researchMethod", "mainArguments", "mainFindings"]);

const fieldLabels = {
  researchTopic: "研究主题",
  researchObject: "研究对象",
  researchRegion: "研究区域",
  dataSources: "数据来源",
  researchMethod: "研究方法",
  researchMethods: "研究方法",
  theoreticalBases: "理论基础",
  coreVariables: "核心变量",
  researchHypotheses: "研究假设",
  mainArguments: "主要观点",
  secondaryArguments: "次要观点",
  mainFindings: "主要结论",
  academicContribution: "学术贡献",
  researchGaps: "研究空白",
  futureDirections: "发展方向",
  innovations: "创新点",
  limitations: "局限性",
  quotableStatements: "可引用语句",
  relevanceToUser: "与你研究的关系",
};

function clean(value, max = 1800) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function isPlaceholder(value) {
  const text = clean(value);
  return (
    !text ||
    /^(未识别|待确认|待补充|暂缺|暂无|未知|null|undefined|unknown)$/i.test(text) ||
    /^暂缺[。；;]?/.test(text) ||
    /^没有找到足够/.test(text)
  );
}

function isNotApplicable(value) {
  return /^不适用/.test(clean(value));
}

function isBadText(value) {
  const text = clean(value);
  if (!text) return false;
  if (looksLikeMojibake(text)) return true;
  if (looksLikeMetadataNoise(text)) return true;
  if (looksLikeReferenceOrAcknowledgement(text)) return true;
  if (looksLikeTableOrFormulaFragment(text)) return true;
  if (looksLikeBrokenSentence(text)) return true;
  return false;
}

function isBadSuggestionForField(field, value) {
  const text = clean(value);
  if (!text) return false;
  if (field !== "quotableStatements") return isBadText(text);

  // 可引用原文常含年份、显著性水平和模型统计量，不能沿用“数字较多即表格碎片”的规则。
  return (
    looksLikeMojibake(text) ||
    looksLikeMetadataNoise(text) ||
    looksLikeReferenceOrAcknowledgement(text) ||
    looksLikeBrokenSentence(text) ||
    /经营务提供|具活动的行为|例如体实现路径|见图\s*\d.{0,40}得到如下研究结论/.test(text)
  );
}

function looksLikeMojibake(text) {
  return /锟|�|\(cid:\d+\)|闁|閼|濠|缂|鈥|俙/.test(text);
}

function looksLikeMetadataNoise(text) {
  return (
    /^(DOI|CNKI|中图分类号|文献标识码|收稿日期|作者简介|基金项目|责任编辑|参考文献|References|Keywords?|Abstract)[:：\s]/i.test(text) ||
    // “中国知网”本身可以是 CiteSpace/系统综述的合法数据来源；网址和页脚字段才是元数据噪声。
    /cnki\.net|https?:\/\/|www\.|ISSN|E-mail|通信作者|作者简介|基金项目|收稿日期|中图分类号|文献标识码/.test(text)
  );
}

function looksLikeReferenceOrAcknowledgement(text) {
  return (
    /^(致谢|感谢|鸣谢|Acknowledg(e)?ments?\b)/i.test(text) ||
    /感谢.{0,160}(问卷|访谈|数据|收集|帮助|贡献|协助|支持|资助|项目)/.test(text) ||
    /^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}[）)]?[,，.]/.test(text) ||
    /^[（(]?\d{4}[）)]?[,，.]/.test(text)
  );
}

function looksLikeTableOrFormulaFragment(text) {
  const digitRatio = (text.match(/\d/g) || []).length / Math.max(text.length, 1);
  if (text.length > 60 && digitRatio > 0.42) return true;
  return /公式如下|模型如下|表\s*\d|图\s*\d|[A-Za-z]\w*\s*[=<>]\s*|^\d+(\s+\d+){5,}$/.test(text);
}

function looksLikeBrokenSentence(text) {
  if (text.length < 16) return false;
  if (/^[,，.。;；:：)\]）】\s]+/.test(text)) return true;
  if (text.length > 140 && /[的和与及在为对以将把]$/.test(text)) return true;
  if (/^(和|与|及|并且|同时|因此)[,，、\s]/.test(text)) return true;
  return false;
}

function isMostlyEnglish(value) {
  const text = clean(value);
  if (text.length < 80) return false;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  return latin > 80 && cjk < 8;
}

function missingSignal(field, value) {
  const text = clean(value);
  if (!text || isNotApplicable(text)) return "";
  const checks = {
    academicContribution: /贡献|创新|拓展|补充|弥补|提出|构建|识别|检验|引入|视角|框架|方法|证据|contribution|novel|extend|first/i,
    innovations: /创新|贡献|拓展|补充|弥补|首次|新视角|新框架|新方法|新证据|novel|innovation|contribution/i,
    limitations: /局限|不足|限制|未能|样本|数据|方法|模型|变量|测度|识别|外推|内生|偏误|limitation|limited/i,
    researchGaps: /空白|不足|缺乏|缺少|尚未|较少|有待|未能|gap|underexplored|lack/i,
    futureDirections: /未来|后续|进一步|继续|展望|建议|可以从|需要|future|further|next|recommend/i,
    dataSources: /数据|样本|问卷|调查|普查|访谈|案例|统计|年鉴|资料|面板|数据库|文献|期刊|data|sample|survey|census|case|panel/i,
    researchMethod: /方法|模型|分析|回归|识别|估计|测度|检验|文献|综述|规范|案例|DID|PSM|DEA|SEM|IV|RDD|method|model|regression|analysis/i,
    theoreticalBases: /理论|机制|框架|视角|假说|交易成本|溢出|资源|资本|治理|制度|产教融合|跨学科|人才培养|theory|framework|mechanism/i,
    mainFindings: /结论|判断|发现|结果|表明|显示|证明|影响|促进|抑制|提高|降低|意味着|体现|揭示|需要|conclud|find|found|result|show|suggest|indicate|effect|impact/i,
    mainArguments: /观点|认为|主张|提出|说明|解释|强调|机制|框架|argue|propose|suggest|framework/i,
  };
  const pattern = checks[field];
  return pattern && !pattern.test(text) ? `缺少“${fieldLabels[field] || field}”应有的语义信号` : "";
}

function normalizeForOverlap(value) {
  return clean(value)
    .replace(/^(作者的核心观点可概括为|本文主要判断是|本文主要结论是|本文可靠结论可概括为|可作为次要观点或机制线索的是|可能的学术贡献是|可记录的研究空白是|后续可发展方向是|可能的创新点是|需要复核的局限性是|与用户研究主题的关系是)[:：]\s*/, "")
    .replace(/\[[\d,，\s-]+\]/g, "")
    .replace(/[^\u4e00-\u9fffa-zA-Z0-9]+/g, "")
    .toLowerCase();
}

function textTooCloseToSource(suggestion, sourceText) {
  const left = normalizeForOverlap(suggestion);
  const right = normalizeForOverlap(sourceText);
  if (left.length < 36 || right.length < 36) return false;
  if (right.includes(left) || left.includes(right.slice(0, Math.min(90, right.length)))) return true;
  const leftTokens = new Set(left.match(/[\u4e00-\u9fff]{2,}|[a-zA-Z]{4,}/g) || []);
  const rightTokens = new Set(right.match(/[\u4e00-\u9fff]{2,}|[a-zA-Z]{4,}/g) || []);
  if (leftTokens.size < 6 || rightTokens.size < 6) return false;
  let hits = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) hits += 1;
  return hits / leftTokens.size > 0.82;
}

function evaluatePaperField(field, value) {
  const text = clean(value);
  if (!text) {
    if (requiredKeyFields.has(field)) return { severity: "fatal", reason: `${fieldLabels[field] || field}缺失` };
    return null;
  }
  if (isPlaceholder(text)) {
    if (requiredKeyFields.has(field)) return { severity: "fatal", reason: `${fieldLabels[field] || field}仍是占位值` };
    return null;
  }
  if (isNotApplicable(text)) return null;
  if (isBadSuggestionForField(field, text)) return { severity: "fatal", reason: "疑似乱码、参考文献、致谢、元数据或表格碎片" };
  if (interpretiveFields.has(field) && isMostlyEnglish(text)) return { severity: "warning", reason: "解释性字段仍是英文，建议补中文解释" };
  const signalIssue = missingSignal(field, text);
  if (signalIssue) return { severity: "warning", reason: signalIssue };
  return null;
}

function evaluateSource(field, source) {
  if (!source || typeof source !== "object") return [];
  const issues = [];
  const suggestion = clean(source.suggestion || "");
  const provisionalSuggestion = clean(source.provisionalSuggestion || "");
  const sourceText = clean(source.sourceText || "");
  const hasSuggestion = Boolean(suggestion);
  const noSafe = isClosedKeyInfoSourceReview(source);
  const explicitlyProvisional = source.suggestionType === "provisional_ai_judgment";

  if (hasSuggestion && (noSafe || explicitlyProvisional)) {
    issues.push({ severity: "warning", reason: "来源状态仍标为无安全建议，但实际已有建议文本", fixable: true });
  }
  if (hasSuggestion && isBadSuggestionForField(field, suggestion)) {
    issues.push({ severity: "fatal", reason: "AI建议疑似乱码、致谢、参考文献或元数据", fixable: true });
  }
  if (hasSuggestion && /(?:可以|能够|会)并非|作用于[、，,]|[。！？]{2,}|(?:促进|提升|影响)作用于|经由.{0,90}(?:模型|实证检验).{0,50}传导/.test(suggestion)) {
    issues.push({ severity: "fatal", reason: "AI建议存在明显病句或把方法步骤误写成作用机制", fixable: false });
  }
  const sourceQualityIssue = sourceText ? keyInfoTextQualityIssue(sourceText, { allowStatistics: field === "quotableStatements" }) : "";
  if (sourceQualityIssue) {
    issues.push({ severity: "warning", reason: `来源句质量较低（${sourceQualityIssue}），建议回到阅读页补更稳定证据`, fixable: true });
  }
  if (interpretiveFields.has(field) && hasSuggestion && sourceText && textTooCloseToSource(suggestion, sourceText)) {
    issues.push({ severity: "warning", reason: "AI建议过于接近原文句子，建议改成学术判断 + 原文证据分开展示", fixable: false });
  }
  if (!hasSuggestion && provisionalSuggestion && !noSafe && !explicitlyProvisional) {
    issues.push({ severity: "warning", reason: "候选文本存在，但来源状态没有明确标记为待补证据", fixable: true });
  }
  return issues;
}

function pendingSuggestionCanResolve(parsed, paperField) {
  const extractionField = Object.entries(extractionToPaperField).find(([, mapped]) => mapped === paperField)?.[0];
  if (!extractionField) return false;
  const source = parsed?.sources?.[extractionField];
  const suggestion = clean(source?.suggestion || parsed?.[extractionField]);
  if (!suggestion || !source) return false;
  if (["blocked", "not_applicable"].includes(source.reviewStatus) || ["no_safe_suggestion", "not_applicable", "provisional_ai_judgment"].includes(source.suggestionType)) return false;
  const confidence = Number(source.evidenceConfidence ?? source.confidence ?? 0);
  if (confidence < 0.56 || isBadSuggestionForField(extractionField, suggestion)) return false;
  const result = evaluatePaperField(paperField, suggestion);
  return !result || result.severity !== "fatal";
}

function sourceExplainsAbsence(parsed, paperField) {
  const extractionField = Object.entries(extractionToPaperField).find(([, mapped]) => mapped === paperField)?.[0];
  if (!extractionField) return false;
  const source = parsed?.sources?.[extractionField];
  if (!source || typeof source !== "object") return false;
  const explicitlyBlocked =
    ["blocked", "not_applicable"].includes(source.reviewStatus) ||
    ["no_safe_suggestion", "not_applicable", "provisional_ai_judgment"].includes(source.suggestionType);
  if (!explicitlyBlocked) return false;
  return Boolean(clean(source.diagnostic || source.reason || source.nextAction || source.provisionalReason));
}

function bestEvidenceForPaper(paper) {
  const candidates = [
    ...(paper.excerpts || []).map((item) => item.content),
    ...(paper.evidences || []).map((item) => item.originalText),
    ...(paper.evidenceLinks || []).map((item) => item.originalText),
    paper.abstract,
  ]
    .map((item) => clean(item, 380))
    .filter((item) => item.length >= 18 && !isBadText(item) && !looksLikeMetadataNoise(item));
  return candidates.sort((left, right) => evidenceScore(right) - evidenceScore(left))[0] || "";
}

function evidenceScore(value) {
  const text = clean(value);
  let score = 0;
  if (/研究发现|研究表明|结果表明|结果显示|结论表明|实证结果|回归结果|we find|results show|findings indicate/i.test(text)) score += 6;
  if (/显著|促进|抑制|提高|降低|增加|减少|改善|制约|驱动|影响|机制|路径|不足|瓶颈|挑战/i.test(text)) score += 3;
  if (text.length >= 45 && text.length <= 220) score += 2;
  return score;
}

function ensureSourceForField(parsed, extractionField, paperValue, paper) {
  parsed.sources ||= {};
  const source = parsed.sources[extractionField] || {};
  const value = clean(paperValue);
  if (!value || isPlaceholder(value) || isBadText(value)) return false;
  const evidence = clean(source.sourceText || bestEvidenceForPaper(paper), 360);
  parsed.sources[extractionField] = {
    ...source,
    field: extractionField,
    label: fieldLabels[extractionField] || extractionField,
    suggestion: clean(source.suggestion || value, 900),
    suggestionConfidence: Math.max(Number(source.suggestionConfidence || 0), 0.66),
    sourceText: evidence,
    sourceSection: evidence ? source.sourceSection || "候选原文证据" : "待补证据",
    confidence: Math.max(Number(source.confidence || 0), evidence ? 0.66 : 0.42),
    evidenceConfidence: Math.max(Number(source.evidenceConfidence || 0), evidence ? 0.66 : 0.34),
    evidenceQuality: evidence ? "候选证据，需复核页码" : "缺少可定位原文证据",
    quality: "可复核，需人工确认",
    suggestionType: "ready_for_review",
    reviewStatus: "ready_for_review",
    diagnostic: evidence
      ? "正式字段已有学术判断；系统已补入候选来源，正式写作前请回原文核对页码和语境。"
      : "正式字段已有学术判断，但仍缺少可定位证据；请到阅读页补摘录。",
  };
  return true;
}

function normalizeExtraction(parsed, paper) {
  let changed = false;
  parsed.sources ||= {};
  parsed.sourcePolicy ||= "AI建议必须区分学术判断、中文解释、可写入位置和原文证据；缺少证据时提示用户补证据，不自动编造。";

  for (const [extractionField, paperField] of Object.entries(extractionToPaperField)) {
    const paperValue = paper[paperField];
    const source = parsed.sources?.[extractionField];
    const unsafeSuggestion = source && isBadSuggestionForField(extractionField, source.suggestion);
    if (unsafeSuggestion) {
      const safePaperValue = clean(paperValue);
      const canUsePaperValue =
        safePaperValue &&
        !isPlaceholder(safePaperValue) &&
        !isBadText(safePaperValue) &&
        !isBadSuggestionForField(extractionField, safePaperValue);
      const safeEvidence = clean(source.sourceText) && !isBadText(source.sourceText) ? clean(source.sourceText, 360) : "";

      parsed[extractionField] = canUsePaperValue ? safePaperValue : "";
      parsed.sources[extractionField] = {
        ...source,
        suggestion: canUsePaperValue ? safePaperValue : "",
        suggestionConfidence: canUsePaperValue ? Math.max(Number(source.suggestionConfidence || 0), 0.66) : 0,
        sourceText: safeEvidence,
        sourceSection: safeEvidence ? source.sourceSection || "候选原文证据" : "待补证据",
        confidence: safeEvidence ? Math.max(Number(source.confidence || 0), 0.66) : 0.32,
        evidenceConfidence: safeEvidence ? Math.max(Number(source.evidenceConfidence || 0), 0.66) : 0.32,
        evidenceQuality: safeEvidence ? "候选证据，需复核页码" : "缺少可定位原文证据",
        quality: canUsePaperValue ? "可复核，需人工确认" : "无安全建议",
        suggestionType: canUsePaperValue ? "ready_for_review" : "no_safe_suggestion",
        reviewStatus: canUsePaperValue ? "ready_for_review" : "blocked",
        diagnostic: canUsePaperValue
          ? "旧 AI 建议疑似混入致谢、参考文献、元数据或乱码，已改用现有正式字段并等待重新核对来源。"
          : "旧 AI 建议疑似混入致谢、参考文献、元数据或乱码，系统已撤销该建议；没有可靠原文前不会写入正式字段。",
        reason: "自动质量审计已撤销不安全的历史建议。",
        nextAction: safeEvidence
          ? "打开原文核对候选证据；确认支持当前判断后再采用。"
          : "回到阅读页定位摘要、结果或结论段，保存原文摘录后重新生成。",
      };
      changed = true;
      continue;
    }
    const sourceIssues = evaluateSource(extractionField, source);
    const shouldSyncSource = sourceIssues.some((issue) => issue.fixable) || (!source && clean(paperValue) && !isPlaceholder(paperValue));
    if (shouldSyncSource) {
      changed = ensureSourceForField(parsed, extractionField, paperValue, paper) || changed;
    }
  }

  return { parsed, changed };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      excerpts: { select: { content: true }, take: 5, orderBy: { createdAt: "desc" } },
      evidences: { select: { originalText: true }, take: 5, orderBy: { createdAt: "desc" } },
      evidenceLinks: { select: { originalText: true }, take: 5, orderBy: { createdAt: "desc" } },
      keyInfoExtractions: {
        where: { status: { notIn: ["superseded", "rejected"] } },
        select: { id: true, resultJson: true, status: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  const fatalIssues = [];
  const warnings = [];
  const fixedExtractions = [];

  for (const paper of papers) {
    const paperFatal = [];
    const paperWarnings = [];
    const extraction = paper.keyInfoExtractions[0];
    const parsed = extraction ? parseJson(extraction.resultJson) : {};

    for (const field of paperFields) {
      const result = evaluatePaperField(field, paper[field]);
      if (!result) continue;
      const issue = { field, label: fieldLabels[field] || field, reason: result.reason };
      if (result.severity === "fatal" && pendingSuggestionCanResolve(parsed, field)) {
        paperWarnings.push({ ...issue, reason: `${fieldLabels[field] || field}已有可核对 AI 建议，等待用户确认后写入正式字段` });
      } else if (result.severity === "fatal" && sourceExplainsAbsence(parsed, field)) {
        paperWarnings.push({
          ...issue,
          reason: `${fieldLabels[field] || field}尚无足够原文依据；系统已说明原因并给出补证据路径`,
        });
      } else if (result.severity === "fatal") paperFatal.push(issue);
      else paperWarnings.push(issue);
    }

    if (!extraction) {
      paperWarnings.push({ field: "keyInfoExtraction", label: "精读记录", reason: "没有可复核的AI精读记录" });
    } else {
      if (!parsed || typeof parsed !== "object") {
        paperFatal.push({ field: "resultJson", label: "精读记录", reason: "精读JSON无法解析" });
      } else {
        for (const extractionField of Object.keys(extractionToPaperField)) {
          const sourceIssues = evaluateSource(extractionField, parsed.sources?.[extractionField]);
          for (const issue of sourceIssues) {
            const next = { field: extractionField, label: fieldLabels[extractionField] || extractionField, reason: issue.reason };
            if (issue.severity === "fatal") paperFatal.push(next);
            else paperWarnings.push(next);
          }
        }

        if (shouldFix) {
          const normalized = normalizeExtraction(parsed, paper);
          if (normalized.changed) {
            await prisma.keyInfoExtraction.update({
              where: { id: extraction.id },
              data: { resultJson: JSON.stringify(normalized.parsed) },
            });
            fixedExtractions.push({ id: extraction.id, paperId: paper.id, title: paper.title });
          }
        }
      }
    }

    if (paperFatal.length) fatalIssues.push({ id: paper.id, title: paper.title, issues: paperFatal });
    if (paperWarnings.length) warnings.push({ id: paper.id, title: paper.title, issues: paperWarnings });
  }

  const summary = {
    mode: shouldFix ? "fix" : "audit",
    totalPapers: papers.length,
    fatalPaperCount: fatalIssues.length,
    warningPaperCount: warnings.length,
    fixedExtractionCount: fixedExtractions.length,
    fatalIssueCount: fatalIssues.reduce((sum, item) => sum + item.issues.length, 0),
    warningIssueCount: warnings.reduce((sum, item) => sum + item.issues.length, 0),
    fatalReasonCounts: fatalIssues.flatMap((item) => item.issues).reduce((counts, issue) => {
      counts[issue.reason] = (counts[issue.reason] || 0) + 1;
      return counts;
    }, {}),
    warningReasonCounts: warnings.flatMap((item) => item.issues).reduce((counts, issue) => {
      counts[issue.reason] = (counts[issue.reason] || 0) + 1;
      return counts;
    }, {}),
    strict,
  };

  console.log(
    JSON.stringify(
      {
        summary,
        fatalIssues: fatalIssues.slice(0, maxExamples),
        warnings: warnings.slice(0, maxExamples),
        fixedExtractions: fixedExtractions.slice(0, maxExamples),
      },
      null,
      2,
    ),
  );

  if (summary.fatalIssueCount || (strict && summary.warningIssueCount)) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
