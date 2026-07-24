const GENERIC_NODE_WORDS = /理论|机制|体系|模式|路径|发展|研究|影响|作用|关系|水平|建设|框架|方法|模型|问题|分析/g;

export function assessKnowledgeEvidenceLink(input = {}) {
  const nodeTitle = cleanLinkText(input.nodeTitle);
  const nodeType = cleanLinkText(input.nodeType).toLowerCase();
  const excerptText = cleanLinkText([input.excerptText, input.tagText, input.comment].filter(Boolean).join(" "));
  const reasons = [];
  if (nodeTitle.length < 2) reasons.push("节点题名过短");
  if (excerptText.length < 24) reasons.push("摘录过短");
  if (/作者简介|基金项目|参考文献|致谢|bibliograph|acknowledg|通讯作者|journal homepage/i.test(excerptText)) reasons.push("摘录疑似元数据、致谢或参考文献");
  if (/[�]{2,}|\(cid:\d+\)/i.test(excerptText)) reasons.push("摘录疑似乱码");
  if (reasons.length) return { ok: false, score: 0, reasons, matchedTerms: [] };

  const titleCompact = compactLinkText(nodeTitle);
  const excerptCompact = compactLinkText(excerptText);
  const coreTitle = compactLinkText(nodeTitle.replace(GENERIC_NODE_WORDS, ""));
  const matchedTerms = [];
  let score = 0;

  if (titleCompact.length >= 3 && excerptCompact.includes(titleCompact)) {
    score += 8;
    matchedTerms.push(nodeTitle);
  } else if (coreTitle.length >= 3 && excerptCompact.includes(coreTitle)) {
    score += 6;
    matchedTerms.push(coreTitle);
  } else {
    const titleBigrams = meaningfulBigrams(coreTitle || titleCompact);
    const matchedBigrams = titleBigrams.filter((item) => excerptCompact.includes(item));
    if (matchedBigrams.length >= 2 && matchedBigrams.length / Math.max(titleBigrams.length, 1) >= 0.45) {
      score += 4 + Math.min(2, matchedBigrams.length - 2);
      matchedTerms.push(...matchedBigrams.slice(0, 4));
    }
  }

  const typeCue = typeCueScore(nodeType, excerptText);
  score += typeCue;
  if (typeCue) matchedTerms.push(`${nodeType || "节点"}语义`);

  const exactSemanticMatch = score - typeCue >= 4;
  if (!exactSemanticMatch) reasons.push("摘录没有明确出现节点题名或核心概念");
  if (score < 5) reasons.push("节点与摘录的语义匹配分不足");

  return {
    ok: exactSemanticMatch && score >= 5,
    score,
    reasons: Array.from(new Set(reasons)),
    matchedTerms: Array.from(new Set(matchedTerms)),
  };
}

/**
 * Paper-to-node support is stricter than general full-text similarity. Topic
 * nodes must be visible in the bibliographic title; typed nodes may also use
 * their dedicated reviewed field. This keeps stale AI topic tags from making
 * unrelated papers look like support in the knowledge network.
 */
export function assessKnowledgePaperSupport(input = {}) {
  const nodeTitle = cleanLinkText(input.nodeTitle);
  const nodeType = cleanLinkText(input.nodeType).toLowerCase();
  const paper = input.paper || {};
  const paperTitle = cleanLinkText(paper.title);
  if (nodeTitle.length < 2 || paperTitle.length < 4) {
    return { ok: false, score: 0, reasons: ["节点或文献题名不足"], matchedField: "" };
  }

  const titleScore = conceptTextMatchScore(nodeTitle, paperTitle);
  const typedField = paperFieldForNodeType(nodeType, paper, nodeTitle);
  const rawFieldScore = typedField ? conceptTextMatchScore(nodeTitle, typedField) : 0;
  const reviewStatus = cleanLinkText(paper.keyInfoReviewStatus).toLowerCase();
  const hasKeyInfoHistory = paper.hasKeyInfoHistory === true || Boolean(reviewStatus);
  const reviewedField = reviewStatus === "confirmed" || !hasKeyInfoHistory;
  const fieldScore = reviewedField ? rawFieldScore : 0;
  const topicLike = ["topic", "subtopic", "concept", "debate", "representative_paper"].includes(nodeType);
  const score = topicLike ? titleScore : Math.max(titleScore, fieldScore);
  const matchedField = titleScore >= fieldScore ? "title" : nodeType;
  const reasons = [];
  if (topicLike && titleScore < 4) reasons.push("题名没有明确出现该主题");
  if (!topicLike && rawFieldScore >= 4 && !reviewedField) reasons.push("对应学术字段仍是待复核 AI 结果");
  if (!topicLike && score < 4) reasons.push("题名或对应学术字段没有明确出现该节点");
  return { ok: score >= 4, score, reasons, matchedField: score >= 4 ? matchedField : "" };
}

export function cleanLinkText(value) {
  return String(value || "")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactLinkText(value) {
  return cleanLinkText(value)
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

function conceptTextMatchScore(nodeTitle, candidateText) {
  const titleCompact = compactLinkText(nodeTitle);
  const candidateCompact = compactLinkText(candidateText);
  const coreTitle = compactLinkText(nodeTitle.replace(GENERIC_NODE_WORDS, ""));
  if (!titleCompact || !candidateCompact) return 0;
  if (titleCompact.length >= 3 && candidateCompact.includes(titleCompact)) return 8;
  if (coreTitle.length >= 3 && candidateCompact.includes(coreTitle)) return 6;
  const titleBigrams = meaningfulBigrams(coreTitle || titleCompact);
  const matchedBigrams = titleBigrams.filter((item) => candidateCompact.includes(item));
  if (matchedBigrams.length >= 2 && matchedBigrams.length / Math.max(titleBigrams.length, 1) >= 0.45) {
    return 4 + Math.min(2, matchedBigrams.length - 2);
  }
  return 0;
}

function paperFieldForNodeType(nodeType, paper, nodeTitle = "") {
  if (nodeType === "theory") return paper.theoreticalBases;
  if (nodeType === "method") return paper.researchMethod;
  if (nodeType === "data") {
    if (paper.dataSources) return paper.dataSources;
    // A reviewed survey/interview/experiment method also establishes the
    // corresponding primary-data type when a separate data-source field is
    // absent. Do not extend this bridge to generic model or regression terms.
    if (/问卷|调查|访谈|实验/.test(cleanLinkText(nodeTitle))) return paper.researchMethod;
    return "";
  }
  if (nodeType === "variable") return paper.coreVariables;
  if (nodeType === "finding") return [paper.mainFindings, paper.mainArguments].filter(Boolean).join(" ");
  if (nodeType === "gap") return [paper.researchGaps, paper.futureDirections].filter(Boolean).join(" ");
  if (nodeType === "quote") return paper.quotableStatements;
  return "";
}

function meaningfulBigrams(value) {
  const text = compactLinkText(value);
  const result = [];
  for (let index = 0; index < text.length - 1; index += 1) {
    const pair = text.slice(index, index + 2);
    if (/^(农业|研究|发展|影响|作用|问题|分析)$/.test(pair)) continue;
    result.push(pair);
  }
  return Array.from(new Set(result));
}

function typeCueScore(type, text) {
  if (type === "theory" && /理论|机制|解释框架|分析框架/.test(text)) return 1;
  if (type === "method" && /方法|模型|回归|检验|估计|识别策略|问卷|访谈|案例/.test(text)) return 1;
  if (type === "variable" && /变量|指标|测度|衡量|中介|调节|被解释变量|核心解释变量/.test(text)) return 1;
  if (type === "data" && /数据|样本|数据库|调查|年鉴|面板/.test(text)) return 1;
  if (type === "finding" && /结果表明|研究发现|显示|显著|结论|提高|降低|促进|抑制/.test(text)) return 1;
  if (type === "gap" && /不足|局限|尚未|缺乏|空白|未来研究|有待/.test(text)) return 1;
  return 0;
}
