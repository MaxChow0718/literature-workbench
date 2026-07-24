const invalidTitlePatterns = [
  /[\uFFFD锟�]|(?:Ã|Â|â){2,}/i,
  /大学|学院|研究所|研究中心|实验室|课题组|作者简介|通讯作者|基金项目/,
  /学报|编辑部|电子政务|Study\s*&\s*Exploration|Journal\s+homepage|ScienceDirect/i,
  /摘要|关键词|中图分类号|文献标识码|文章编号|参考文献|References|Abstract|Keywords/i,
  /感谢|致谢|鸣谢|问卷设计|数据收集|作者贡献|基金资助|Acknowledg|funding|author contributions?/i,
  /https?\s*[:/]|www\.|\.(?:com|net|org|cn)\b/i,
  /^(?:研究|论文|文章|综述|分析|指标|变量|方法|理论|研究主题|未识别|待识别)$/i,
  /^(?:个(?:试点|案例|组织)|现有材料显示|然而|并借助|以识别)/,
];

const genericFragments = /^(?:产出|投入|影响|作用|路径|机制|结构|发展|水平|地区|样本|数据|指标|因素|结果|结论|问题)$/i;
const dataSourceSignals = /数据|样本|调查|问卷|访谈|年鉴|数据库|统计局|普查|遥感|气象站|监测站|文献库|文献资料|政策(?:文本|文件)|案例材料|CNKI|CSSCI|Web\s*of\s*Science|Scopus|CFPS|CHFS|CHARLS|CGSS|CLDS|dataset|survey\s+data|questionnaire|panel\s+data|census|yearbook|remote\s+sensing|meteorological\s+station/i;
const variableSignals = /温度|气温|湿度|降水|降雨|极端天气|气候变量|生产率|收入|素养|偏好|风险|韧性|强度|指数|水平|规模|成本|效率|变量|指标|productivity|income|literacy|preference|resilience|temperature|precipitation|humidity|index/i;
const methodSignals = /模型|分析|估计|回归|检验|调查|问卷|实验|访谈|案例|方法|匹配|文献研究|文献综述|工具变量|合成控制|计量|指数|前沿|机器学习|DID|DEA|SEM|PSM|RDD|IV|GMM|MinDS|Malmquist|Frontier|fixed\s+effects?|panel|regression|model|survey|interview|case\s+study|difference[-\s]?in[-\s]?differences/i;
const theorySignals = /理论|框架|机制|视角|范式|经济学|理论模型|DICE|theory|framework|mechanism|perspective/i;
const gapSignals = /不足|空白|缺乏|尚未|较少|争议|局限|未来|未解决|有待|忽视|缺口|gap|unknown|underexplored|limited|lack|future/i;
const acceptedEnglishTerms = /high-speed rail|digital economy|knowledge spillover|knowledge diffusion|risk preference|transaction cost|fixed effects?|panel data|difference[-\s]?in[-\s]?differences|structural equation|data envelopment|artificial intelligence|climate change|green total factor productivity|agricultural extension|plantation structure/i;

export function normalizeKnowledgeNodeTitle(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^[\d\s.,;:：()[\]【】]+/, "")
    .replace(/[\s.,;:：]+$/, "")
    .trim();
}

export function suggestedKnowledgeNodeTitle(value) {
  const title = normalizeKnowledgeNodeTitle(value);
  if (/^气候变量包括温度$/.test(title)) return "温度";
  if (/^问卷(?:[\/、])?调查数据$/.test(title)) return "问卷调查数据";
  return title;
}

export function suggestedKnowledgeNodeType(value, currentType = "") {
  const title = normalizeKnowledgeNodeTitle(value);
  if (!title) return currentType || "topic";
  if (currentType === "data" && !dataSourceSignals.test(title)) {
    if (variableSignals.test(title)) return "variable";
    if (methodSignals.test(title)) return "method";
  }
  if (currentType === "gap" && !gapSignals.test(title)) {
    if (/structure|结构|模式|体系|概念/i.test(title)) return "concept";
    if (/比例较低|显著|影响|提高|降低|增加|减少|促进|抑制|结果(?:显示|表明)/i.test(title)) return "finding";
  }
  return currentType || "topic";
}

export function assessKnowledgeNodeQuality(input = {}) {
  const title = normalizeKnowledgeNodeTitle(input.title);
  const suggestedTitle = suggestedKnowledgeNodeTitle(title);
  const type = String(input.type || "topic");
  const paperCount = Math.max(0, Number(input.paperCount || 0));
  const evidenceCount = Math.max(0, Number(input.evidenceCount || 0));
  const reasons = [];

  if (!title || title.length < 2 || title.length > 60) reasons.push("题名长度不适合作为稳定知识节点");
  if (invalidTitlePatterns.some((pattern) => pattern.test(title))) reasons.push("题名包含机构、版式、致谢或编码噪声");
  if (genericFragments.test(title)) reasons.push("题名只是泛化碎片，不能独立解释研究知识");
  if (/\d(?:\s+\d){5,}/.test(title)) reasons.push("题名疑似表格或数字残片");

  const compact = title.replace(/\s/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  if (digits / Math.max(compact.length, 1) > 0.24) reasons.push("题名中的数字比例过高");

  const chineseChars = title.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const englishWords = title.match(/[A-Za-z]{2,}/g) ?? [];
  if (
    chineseChars === 0 &&
    englishWords.length >= 3 &&
    !acceptedEnglishTerms.test(title) &&
    (/\b(?:and|or|of|in|with|through|for|from)\b/i.test(title) || !/^[A-Z][A-Za-z-]*(?:\s+[A-Za-z-]+){1,3}$/.test(title))
  ) {
    reasons.push("英文题名像正文残片而不是稳定术语");
  }

  const sentenceLike = title.length > 30 && /[，。；：“”"']|指出|发现|表明|本文|研究|基于|通过|导致|促进|影响/.test(title);
  if (sentenceLike) reasons.push("题名更像一句结论，应先概括成概念或判断");

  const suggestedType = suggestedKnowledgeNodeType(title, type);
  if (suggestedTitle !== title) reasons.push(`节点题名更适合规范为${suggestedTitle}`);
  if (suggestedType !== type) reasons.push(`节点类型更适合归为${suggestedType}`);
  if (type === "data" && !dataSourceSignals.test(title)) reasons.push("数据来源节点没有说明数据库、样本或资料来源");
  if (type === "theory" && !theorySignals.test(title)) reasons.push("理论节点没有稳定的理论或框架含义");
  if (type === "method" && !methodSignals.test(title)) reasons.push("方法节点没有明确的方法、模型或识别策略含义");
  if (type === "gap" && !gapSignals.test(title)) reasons.push("研究空白节点没有表达尚未解决的问题");

  const blockingReasons = reasons.filter((reason) =>
    /长度|噪声|泛化碎片|数字残片|数字比例|正文残片|更像一句结论|理论节点|方法节点/.test(reason),
  );
  const displayable = blockingReasons.length === 0;
  const typeMatched = suggestedType === type && !reasons.some((reason) => /数据来源节点|研究空白节点/.test(reason));
  const titleNormalized = suggestedTitle === title;

  let score = displayable ? 45 : 0;
  if (displayable) {
    score += paperCount >= 3 ? 25 : paperCount === 2 ? 18 : paperCount === 1 ? 9 : 0;
    score += evidenceCount >= 3 ? 25 : evidenceCount > 0 ? 18 : 0;
    score += input.confirmedByUser ? 5 : 0;
    score += input.writingUse ? 5 : 0;
    if (!typeMatched) score -= 24;
    if (type === "method" && /^(?:机制分析|机制检验|路径与对策分析|问卷\/调查研究)$/.test(title)) score -= 8;
  }
  score = Math.max(0, Math.min(100, Math.round(score)));

  const hasResearchSupport = paperCount >= 3 || evidenceCount > 0;
  const coreReady = displayable && typeMatched && titleNormalized && hasResearchSupport && score >= 70;
  const level = !displayable ? "rejected" : coreReady ? "core" : paperCount || evidenceCount ? "detail" : "candidate";

  return {
    title,
    type,
    suggestedTitle,
    suggestedType,
    displayable,
    typeMatched,
    titleNormalized,
    coreReady,
    hasResearchSupport,
    score,
    level,
    reasons,
  };
}

export function knowledgeNodeSemanticPriority(input = {}) {
  const quality = assessKnowledgeNodeQuality(input);
  const typeWeight = { topic: 9, theory: 8, concept: 7, finding: 7, method: 6, variable: 6, gap: 6, data: 5 };
  return quality.score * 10 + (typeWeight[quality.suggestedType] || 3) * 8 + Math.min(Number(input.paperCount || 0), 8) * 3 + Math.min(Number(input.evidenceCount || 0), 5) * 5;
}
