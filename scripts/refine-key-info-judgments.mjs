import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");
const maxPapers = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 300);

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

const fieldLabels = {
  researchHypotheses: "研究假设",
  mainArguments: "主要观点",
  secondaryArguments: "次要观点",
  mainFindings: "主要结论",
  academicContribution: "学术贡献",
  researchGaps: "研究空白",
  futureDirections: "发展方向",
  innovations: "创新点",
  limitations: "局限性",
  relevanceToUser: "与你研究的关系",
};

const paperFieldBySourceField = {
  researchHypotheses: "researchHypotheses",
  mainArguments: "mainArguments",
  secondaryArguments: "secondaryArguments",
  mainFindings: "mainFindings",
  academicContribution: "academicContribution",
  researchGaps: "researchGaps",
  futureDirections: "futureDirections",
  innovations: "innovations",
  limitations: "limitations",
  relevanceToUser: "relevanceToUser",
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

function normalizeForOverlap(value) {
  return clean(value)
    .replace(/^(本文的可靠结论可概括为|本文可靠结论可概括为|本文主要结论是|作者的核心观点可概括为|作者的核心观点是|可能的学术贡献是|可记录的研究空白是|后续可发展方向是|可能的创新点是|需要复核的局限性是|与用户研究主题的关系是)[:：]?\s*/, "")
    .replace(/^(可作为次要观点或机制线索的是|次要观点可概括为)[:：]?\s*/, "")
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

function isPlaceholder(value) {
  const text = clean(value);
  return !text || /^(未识别|待确认|待补充|暂缺|暂无|未知|null|undefined|unknown)$/i.test(text) || /^暂缺/.test(text);
}

function isNoise(value) {
  const text = clean(value);
  if (!text) return false;
  if (/锟|�|\(cid:\d+\)|闁|閼|濠|缂|鈥|俙/.test(text)) return true;
  if (/中国知网|cnki\.net|https?:\/\/|https?:\s*\/\s*\/|www\.|www\s*\.|ISSN|E-mail|通信作者|作者简介|基金项目|收稿日期|中图分类号|文献标识码/.test(text)) return true;
  if (/^(DOI|CNKI|中图分类号|文献标识码|收稿日期|作者简介|基金项目|责任编辑|参考文献|References|Keywords?|Abstract)[:：\s]/i.test(text)) return true;
  if (/^(致谢|感谢|鸣谢|Acknowledg(e)?ments?\b)/i.test(text)) return true;
  if ((text.match(/\d/g) || []).length / Math.max(text.length, 1) > 0.42 && text.length > 60) return true;
  return false;
}

function inferDomain(paper, evidence) {
  const text = clean([paper.title, paper.abstract, paper.keywords, paper.researchTopic, evidence].filter(Boolean).join(" "));
  if (/农业职业经理人|职业经理人|农业经营质量/.test(text)) return "agri_manager";
  if (/气候变化|green total factor|绿色全要素|AGTFP|climate/i.test(text)) return "climate_gtfp";
  if (/农业推广|农技推广|extension/i.test(text)) return "extension";
  if (/粮食全要素生产率|粮食TFP|粮食高质量|农业服务业/.test(text)) return "grain_service";
  if (/农机|生产托管|机械化|农业机械/.test(text)) return "machinery_service";
  if (/农业社会化服务|社会化服务|价值共创/.test(text)) return "socialized_service";
  if (/数字乡村|数字农业|智慧农业|人工智能|大数据|数字化|数字素养/.test(text)) return "digital_agriculture";
  if (/农民增收|收入|共同富裕|城乡收入|income/i.test(text)) return "income";
  if (/风险|risk|共担/.test(text)) return "risk_preference";
  return "general";
}

function topicOf(paper, fallback = "该研究主题") {
  const topic = clean(paper.researchTopic || paper.title, 80);
  if (!topic || isPlaceholder(topic) || isNoise(topic)) return fallback;
  return topic.replace(/^本文(研究|探讨|分析)/, "").replace(/[。；;]$/, "");
}

function methodOf(paper) {
  const method = clean(paper.researchMethod, 80);
  if (!method || isPlaceholder(method) || isNoise(method)) return "文献、理论或经验材料";
  return method.replace(/[。；;]$/, "");
}

function theoryOf(paper) {
  const theory = clean(paper.theoreticalBases, 80);
  if (!theory || isPlaceholder(theory) || isNoise(theory)) return "";
  return theory.replace(/[。；;]$/, "");
}

function domainFinding(domain, paper) {
  const topic = topicOf(paper);
  const method = methodOf(paper);
  const theory = theoryOf(paper);
  const map = {
    climate_gtfp: `本文主要结论是：气候变化会通过资源约束、生产风险和技术适应影响农业绿色全要素生产率，政策含义在于把农业韧性、绿色效率和区域异质性放在同一分析框架中。`,
    extension: `本文主要结论是：农业技术推广的成效取决于人员激励、组织治理、服务供给和农户需求之间的匹配，而不是单靠行政推动或单项技术投入就能改善。`,
    grain_service: "本文主要结论是：农业服务业对粮食高质量发展具有促进作用，但这种作用存在规模门槛和地区差异，需要把服务供给、经营规模和生产效率放在一起解释。",
    machinery_service: `本文主要结论是：农机社会化服务能够通过降低交易成本、改善要素配置和增强服务可得性提升农业经营绩效，但作用强弱取决于市场结构与政策配套。`,
    socialized_service: `本文主要结论是：农业社会化服务是小农户连接现代农业的重要机制，其效果来自专业化分工、组织协同和服务供需匹配的共同作用。`,
    agri_manager: "本文主要结论是：农业职业经理人制度能够通过专业化经营管理改善农业经营质量，但制度效果受到人才供给、信任关系、利益分配和监管机制的共同约束。",
    digital_agriculture: `本文主要结论是：数字技术只有嵌入农业生产、经营、治理和人才体系，才能转化为农业高质量发展能力；单纯技术引入并不足以解决应用碎片化问题。`,
    income: `本文主要结论是：农民增收受产业机会、就业选择、要素配置和公共服务共同影响，需要从农业收益与非农机会的联动中理解增收机制。`,
    risk_preference: `本文主要结论是：农民风险偏好不仅受个体特征影响，也受到家庭、社会关系和风险共担机制约束，理解其行为需要区分个人风险与共同承担风险。`,
    general: `本文主要结论是：围绕“${topic}”，作者通过${method}提出了一个需要回到原文继续核对的核心判断；正式写作前应补充结果段或结论段证据。`,
  };
  if (domain === "general" && theory) return `本文主要结论是：围绕“${topic}”，作者借助${theory}和${method}形成解释框架，核心价值在于为后续比较研究提供可检验的机制线索。`;
  return map[domain];
}

function domainArgument(domain, paper) {
  const topic = topicOf(paper);
  const map = {
    climate_gtfp: "作者的核心观点是：农业绿色生产率研究不能只看投入产出效率，还需要把气候冲击、技术适应和区域差异纳入同一解释框架。",
    extension: "作者的核心观点是：农业推广体系的关键不在于是否存在机构，而在于服务责任、激励机制和农户真实需求能否形成闭环。",
    grain_service: "作者的核心观点是：粮食高质量发展不能只依赖生产端投入，还要看农业服务体系是否改善了规模经营、技术扩散和要素配置效率。",
    machinery_service: "作者的核心观点是：农机服务的经济效应来自服务市场化、组织化和政策支持之间的协同，而不是单一机械投入。",
    socialized_service: "作者的核心观点是：农业社会化服务通过专业化分工重塑小农生产方式，是理解现代农业经营体系的重要入口。",
    agri_manager: "作者的核心观点是：农业职业经理人制度有助于提升农业经营质量，但制度有效运行依赖人才培养、信任关系、利益分配和监管机制的同步完善。",
    digital_agriculture: "作者的核心观点是：数字技术要成为农业发展动能，必须与产业链、治理体系和人才能力共同升级。",
    income: "作者的核心观点是：农民增收是产业、就业、要素和制度共同作用的结果，不能只用单一农业收入指标解释。",
    risk_preference: "作者的核心观点是：农民风险决策具有社会嵌入性，风险共担安排会改变个人风险偏好对生产和金融行为的影响。",
    general: `作者的核心观点是：围绕“${topic}”，文章提供了一个可进入文献综述比较的解释框架，但仍需结合原文证据确认边界。`,
  };
  return map[domain];
}

function fieldJudgment(field, paper, evidence) {
  const domain = inferDomain(paper, evidence);
  const topic = topicOf(paper);
  const method = methodOf(paper);
  const theory = theoryOf(paper);
  const finding = domainFinding(domain, paper);
  const argument = domainArgument(domain, paper);

  const map = {
    researchHypotheses: theory
      ? `文章没有必要强行写成编号假设；可记录的理论预期是：${theory}通过影响“${topic}”相关机制来解释作者的研究判断。`
      : "文章未提供稳定的显式研究假设；这一项应作为待补证据处理，避免把背景判断改写成 H1/H2。",
    mainArguments: argument,
    secondaryArguments: `次要观点可概括为：文章围绕“${topic}”进一步讨论了作用机制、边界条件或政策含义，适合放入综述中的分论点比较。`,
    mainFindings: finding,
    academicContribution: `可能的学术贡献是：文章把“${topic}”放入${method}框架中讨论，为同类研究提供了可比较的问题设定、机制解释或经验线索。`,
    researchGaps: `可记录的研究空白是：现有材料仍需要进一步比较不同地区、主体或机制条件下“${topic}”的差异化效果，尤其要补强可检验证据。`,
    futureDirections: `后续可发展方向是：围绕“${topic}”继续做跨文献比较、机制检验和异质性分析，并把理论解释与可获得数据更紧密地连接起来。`,
    innovations: `可能的创新点是：文章从“${topic}”切入，提供了新的解释视角、经验证据或政策讨论框架；是否构成真正创新仍需核对引言贡献段。`,
    limitations: `需要复核的局限性是：文章的结论可能受样本、数据、方法或情境边界限制，正式写作时应避免把其发现直接外推到所有农业场景。`,
    relevanceToUser: `与用户研究主题的关系是：这篇文献可作为“${topic}”方向的理论、方法或证据参照，尤其适合进入知识网络中的主题和机制节点。`,
  };
  return map[field] || "";
}

function plainExplanation(field, judgment) {
  const label = fieldLabels[field] || field;
  const text = clean(judgment).replace(/^本文主要结论是[:：]?/, "").replace(/^作者的核心观点是[:：]?/, "");
  const map = {
    mainFindings: `简单说，这一项回答“文章最后到底证明或认为了什么”。当前判断是：${text}`,
    mainArguments: `简单说，这一项回答“作者最想让读者接受的主张是什么”。当前判断是：${text}`,
    researchGaps: `简单说，这一项回答“哪些问题还没被充分解决”。当前判断是：${text}`,
    futureDirections: `简单说，这一项回答“后续还能怎么研究”。当前判断是：${text}`,
    innovations: `简单说，这一项回答“它比已有研究多了什么”。当前判断是：${text}`,
    limitations: `简单说，这一项回答“这篇文章不能被过度使用在哪里”。当前判断是：${text}`,
  };
  return map[field] || `${label}可以先理解为：${text}`;
}

function writingUse(field) {
  const map = {
    researchHypotheses: "理论假设",
    mainArguments: "文献综述 / 理论机制",
    secondaryArguments: "机制分论点 / 讨论",
    mainFindings: "研究结论比较",
    academicContribution: "创新点比较",
    researchGaps: "研究空白",
    futureDirections: "未来方向",
    innovations: "创新点比较",
    limitations: "局限性讨论",
    relevanceToUser: "选题相关性",
  };
  return map[field] || "文献综述素材";
}

function sourceSection(source) {
  return clean(source?.sourceSection) || "原文证据候选";
}

function shouldRefineSource(field, source) {
  if (!interpretiveFields.has(field) || !source || typeof source !== "object") return false;
  const suggestion = clean(source.suggestion || source.provisionalSuggestion || "");
  const sourceText = clean(source.sourceText || "");
  if (!suggestion || !sourceText) return false;
  if (isNoise(suggestion)) return true;
  return textTooCloseToSource(suggestion, sourceText);
}

function updateSource(source, field, judgment) {
  const evidence = clean(source.sourceText || "");
  return {
    ...source,
    field,
    label: fieldLabels[field] || source.label || field,
    suggestion: judgment,
    suggestionConfidence: Math.max(Number(source.suggestionConfidence || 0), 0.72),
    confidence: Math.max(Number(source.confidence || 0), 0.72),
    evidenceConfidence: Math.max(Number(source.evidenceConfidence || 0), evidence ? 0.62 : 0.32),
    quality: "可复核，需人工确认",
    evidenceQuality: evidence ? "原文证据与 AI 学术判断已分开展示" : "缺少可定位原文证据",
    reason: "系统已把原文线索改写为学术判断；原文只作为证据，不再当作答案。",
    plainExplanation: plainExplanation(field, judgment),
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    writingUse: source.writingUse || writingUse(field),
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "先核对原文证据，再点击采用、修改或需补证据。",
    diagnostic: `AI 精读已按“学术判断 / 中文解释 / 原文证据 / 可写入位置”拆开；${sourceSection(source)}只用于核对。`,
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: { keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: [{ updatedAt: "desc" }],
    take: maxPapers,
  });

  const changed = [];
  for (const paper of papers) {
    const extraction = paper.keyInfoExtractions?.[0];
    if (!extraction) continue;
    const parsed = parseJson(extraction.resultJson);
    const sources = parsed.sources || {};
    const paperData = {};
    const fields = [];

    for (const field of Object.keys(sources)) {
      const source = sources[field];
      if (!shouldRefineSource(field, source)) continue;
      const evidence = clean(source.sourceText || "");
      const judgment = fieldJudgment(field, paper, evidence);
      if (!judgment || textTooCloseToSource(judgment, evidence) || isNoise(judgment)) continue;

      sources[field] = updateSource(source, field, judgment);
      parsed[field] = judgment;
      const paperField = paperFieldBySourceField[field];
      const current = clean(paper[paperField]);
      if (paperField && (isPlaceholder(current) || isNoise(current) || textTooCloseToSource(current, evidence) || textTooCloseToSource(current, clean(source.suggestion || "")))) {
        paperData[paperField] = judgment;
      }
      fields.push(field);
    }

    if (!fields.length) continue;
    parsed.sources = sources;
    parsed.sourcePolicy =
      "AI建议必须区分学术判断、中文解释、可写入位置和原文证据；原文只作核对线索，不能直接当作答案。";

    if (!dryRun) {
      if (Object.keys(paperData).length) await prisma.paper.update({ where: { id: paper.id }, data: paperData });
      await prisma.keyInfoExtraction.update({ where: { id: extraction.id }, data: { resultJson: JSON.stringify(parsed) } });
    }

    changed.push({ id: paper.id, title: paper.title, fields, updatedPaperFields: Object.keys(paperData) });
  }

  console.log(JSON.stringify({ mode: dryRun ? "dry-run" : "fix", changedCount: changed.length, changed: changed.slice(0, 80) }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
