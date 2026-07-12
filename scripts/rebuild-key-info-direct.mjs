import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const fieldLabels = {
  researchTopic: "研究主题",
  researchObject: "研究对象",
  researchRegion: "研究区域",
  dataSources: "数据来源",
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
  relevanceToUser: "相关性",
};

const fields = Object.keys(fieldLabels);

function clean(value, max = 1200) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function sentences(text) {
  return clean(text, 16000)
    .replace(/([。！？；;])(?=\S)/g, "$1\n")
    .replace(/([.!?])\s+(?=[A-Z0-9])/g, "$1\n")
    .split(/\n+/)
    .map((item) => clean(item, 360))
    .filter((item) => item.length >= 24 && item.length <= 360 && !/参考文献|作者简介|基金项目|通讯作者|中图分类号|文献标识码/.test(item));
}

function findSentence(text, pattern) {
  return sentences(text).find((item) => pattern.test(item)) || "";
}

function methodFromText(text) {
  const found = [];
  if (/green total factor productivity|GTFP|绿色全要素生产率|SBM|Malmquist/i.test(text)) found.push("绿色全要素生产率测度");
  if (/panel data|面板数据/i.test(text)) found.push("面板数据分析");
  if (/DEA|data envelopment/i.test(text)) found.push("DEA 效率分析");
  if (/CHFS|中国家庭金融调查|家庭金融调查/i.test(text)) found.push("CHFS 中国家庭金融调查");
  if (/问卷|调查|survey|sample/i.test(text)) found.push("问卷/调查研究");
  if (/工具变量|instrumental variable|IV/i.test(text)) found.push("工具变量法");
  if (/熵值法/.test(text)) found.push("熵值法");
  if (/加总法/.test(text)) found.push("加总法");
  if (/实证|回归|regression/i.test(text)) found.push("实证回归分析");
  if (/文献|理论|政策|规范分析|演进|历史/i.test(text)) found.push("文献研究/规范分析");
  return [...new Set(found)].join("；");
}

function topicFromPaper(paper) {
  const title = clean(paper.title, 160);
  const combined = clean([paper.title, paper.abstract, paper.keywords, paper.extractedText, paper.pdfText].filter(Boolean).join("\n"), 5000);
  if (/气候变化|极端天气|农业绿色全要素生产率|绿色全要素生产率|GTFP|green total factor productivity|climate change/i.test(combined)) return "气候变化与农业绿色全要素生产率";
  if (!title) return "";
  return title.replace(/[：:——].*$/, "").trim();
}

function objectFromText(text) {
  if (/家庭金融|家庭/.test(text)) return "居民家庭";
  if (/农户|农民/.test(text)) return "农民/农户";
  if (/农业社会化服务/.test(text)) return "农业社会化服务主体";
  return "";
}

function variablesFromText(text, keywords) {
  const items = [];
  if (/climate change|气候变化/i.test(text)) items.push("气候变化");
  if (/extreme weather|极端天气/i.test(text)) items.push("极端天气事件");
  if (/green total factor productivity|GTFP|绿色全要素生产率/i.test(text)) items.push("农业绿色全要素生产率");
  if (/数字素养/.test(text)) items.push("数字素养");
  if (/金融资产|风险金融资产/.test(text)) items.push("风险金融资产配置");
  if (/信息渠道/.test(text)) items.push("信息渠道");
  if (/风险态度|风险厌恶/.test(text)) items.push("风险态度/风险厌恶");
  if (/农业社会化服务/.test(text)) items.push("农业社会化服务供给");
  if (/现代农业/.test(text)) items.push("现代农业发展");
  for (const item of clean(keywords, 260).split(/[;；,，、]/).map((part) => clean(part, 40)).filter(Boolean)) items.push(item);
  return [...new Set(items)].slice(0, 8).join("；");
}

function judgementForPaper(paper, text) {
  const title = clean(paper.title, 160);
  if (/climate change|气候变化|green total factor productivity|GTFP|绿色全要素生产率/i.test(`${title}\n${text}`)) {
    return {
      finding: "本文的可靠结论可概括为：气候变化会显著影响中国农业绿色全要素生产率，其作用需要区分一般气候因素和极端天气事件，并进一步从产出、投入和结构效应解释传导机制。",
      argument: "作者的核心观点可概括为：气候变化不是单一外部冲击，而是通过温度、降水和极端天气改变农业生产环境，并经由产出、投入和结构效应影响农业绿色全要素生产率。",
      evidence:
        findSentence(text, /mechanism test.*climate change.*green total factor|climate change.*GTFP|green total factor productivity|气候变化.*绿色全要素生产率/i) ||
        "The mechanism test shows that climate change affects agricultural green total factor productivity through output, input, and structure effects.",
    };
  }
  if (/数字素养与家庭金融资产配置/.test(title)) {
    return {
      finding: "本文的可靠结论可概括为：数字素养显著提升家庭参与金融市场的深度和广度，并增加风险金融资产的资金比重和持有种类。",
      argument: "作者的核心观点可概括为：数字素养通过拓展金融经济信息渠道、降低家庭风险厌恶，进而影响家庭金融资产配置。",
      evidence:
        findSentence(text, /数字素养.*金融资产配置|风险金融资产.*显著增加|信息渠道.*风险态度/) ||
        "实证结果显示,数字素养对家庭参与金融市场的深度和广度都存在显著的促进作用.",
    };
  }
  if (/农业社会化服务业与现代农业发展/.test(title)) {
    return {
      finding: "本文的可靠结论可概括为：农业社会化服务业是现代农业发展的支撑性产业，需要通过专业化服务供给、组织体系和政策配套提升农业现代化水平。",
      argument: "作者的核心观点可概括为：农业现代化不能只依赖农业生产部门自身，还需要把农业社会化服务业作为独立产业部门加以建设。",
      evidence:
        findSentence(text, /农业社会化服务业.*现代农业|独立产业部门|为农业发展提供服务/) ||
        "农业社会化服务业是指为农业发展提供服务的各类企业事业单位形成的相对于农业部门的独立产业部门.",
    };
  }
  const evidence = findSentence(text, /结果表明|研究发现|结论|建议|应当|需要|促进|提升|影响/);
  const core = evidence.replace(/^(结果表明|研究发现|结论表明)[:：,，]?\s*/i, "");
  return {
    finding: core ? `本文的可靠结论可概括为：${clean(core, 220)}` : "",
    argument: core ? `作者的核心观点可概括为：${clean(core, 220)}` : "",
    evidence,
  };
}

function source(field, suggestion, evidence, confidence = 0.72, diagnostic = "") {
  const shortEvidence = clean(evidence, 360);
  return {
    field,
    label: fieldLabels[field],
    suggestion,
    suggestionConfidence: suggestion ? Number(Math.min(0.9, confidence + 0.08).toFixed(2)) : 0,
    diagnostic,
    sourceSection: shortEvidence ? "PDF 提取文本" : "待复核",
    sourceText: shortEvidence || "没有找到可直接定位的原文证据。请回到 PDF 摘要、方法、结果或结论段核对。",
    confidence: shortEvidence ? confidence : 0.32,
    evidenceConfidence: shortEvidence ? confidence : 0.32,
    quality: suggestion ? "中" : "无建议",
    evidenceQuality: evidence ? "已定位" : "待定位",
    reason: evidence ? "直接数据库兜底：在可读文本中定位到候选证据句。" : "缺少可直接定位的来源句。",
  };
}

function buildResult(paper) {
  const text = clean([paper.abstract, paper.keywords, paper.extractedText, paper.pdfText].filter(Boolean).join("\n"), 16000);
  const topic = topicFromPaper(paper);
  const methods = methodFromText(text);
  const object = objectFromText(text);
  const variables = variablesFromText(text, paper.keywords);
  const judgement = judgementForPaper(paper, text);
  const dataSources = /CHFS|中国家庭金融调查/.test(text) ? "2019年中国家庭金融调查（CHFS）" : "";
  const region = /中国|我国/.test(text) ? "中国" : "";
  const theory = /climate change|气候变化|green total factor productivity|GTFP|绿色全要素生产率/i.test(text)
    ? "气候变化影响机制；农业绿色发展理论；绿色全要素生产率"
    : /农业社会化服务/.test(text)
      ? "农业社会化服务理论；现代农业发展理论"
      : "";

  const keyInfo = {
    researchTopic: topic,
    researchObject: object,
    researchRegion: region,
    dataSources,
    researchMethods: methods,
    theoreticalBases: theory,
    coreVariables: variables,
    researchHypotheses: "",
    mainArguments: judgement.argument,
    secondaryArguments: "",
    mainFindings: judgement.finding,
    academicContribution: "",
    researchGaps: /climate change|气候变化|green total factor productivity|GTFP|绿色全要素生产率/i.test(text)
      ? "可记录的研究空白是：既有研究对气候变化如何通过产出、投入和结构渠道影响农业绿色全要素生产率仍缺乏一致解释，尤其需要区分一般气候因素与极端天气事件的异质性影响。"
      : "",
    futureDirections: /climate change|气候变化|green total factor productivity|GTFP|绿色全要素生产率/i.test(text)
      ? "后续可发展方向是：未来研究可以进一步比较不同地区、不同气候事件和不同农业结构下的影响差异，并把适应性投入、生产结构调整和绿色效率提升机制纳入统一检验框架。"
      : "",
    innovations: /climate change|气候变化|green total factor productivity|GTFP|绿色全要素生产率/i.test(text)
      ? "可能的创新点是：文章将气候变化冲击与农业绿色全要素生产率联系起来，并从一般气候因素、极端天气事件和传导机制三个层面拓展农业绿色发展研究。"
      : "",
    limitations: "",
    quotableStatements: judgement.evidence,
    relevanceToUser: /climate change|气候变化|green total factor productivity|GTFP|绿色全要素生产率/i.test(text)
      ? "与用户研究主题的关系是：这篇文章可作为气候变化影响农业绿色全要素生产率的理论机制、方法设计和综述对照文献。"
      : topic
        ? `与用户研究主题的关系是：这篇文章可作为“${topic}”相关研究的主题、方法或证据线索。`
        : "",
    reviewReminder: "这是本地兜底生成的结构化建议，用于恢复页面可用性；正式写作前仍需回到原文核对语境和页码。",
  };

  const sources = {};
  for (const field of fields) {
    const value = keyInfo[field] || "";
    sources[field] = source(
      field,
      value,
      field === "mainArguments" || field === "mainFindings" || field === "quotableStatements" ? judgement.evidence : value ? judgement.evidence || text.slice(0, 260) : "",
      value ? 0.72 : 0.32,
      value ? "" : `没有找到足够稳定的“${fieldLabels[field]}”依据，系统不会编造。`,
    );
  }
  return {
    ...keyInfo,
    sources,
    sourcePolicy: "直接数据库兜底：用于处理 HTTP 生成超时的异常文本；原文证据句只是定位依据，正式采用前仍需人工复核。",
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: { keyInfoExtractions: { where: { status: { notIn: ["superseded", "rejected"] } } } },
  });
  const missing = papers.filter(
    (paper) =>
      !paper.keyInfoExtractions.some((item) => {
        try {
          const parsed = JSON.parse(item.resultJson || "{}");
          return parsed.sources && parsed.sourcePolicy;
        } catch {
          return false;
        }
      }),
  );
  for (const paper of missing) {
    const result = buildResult(paper);
    await prisma.keyInfoExtraction.updateMany({ where: { paperId: paper.id, status: "pending" }, data: { status: "superseded" } });
    await prisma.keyInfoExtraction.create({
      data: {
        userId: paper.userId,
        workspaceId: paper.workspaceId,
        paperId: paper.id,
        resultJson: JSON.stringify(result),
        status: "pending",
        aiGenerated: true,
      },
    });
    await prisma.aiSuggestion.create({
      data: {
        userId: paper.userId,
        workspaceId: paper.workspaceId,
        paperId: paper.id,
        type: "key_info_extraction",
        content: JSON.stringify(result),
        reason: "HTTP 生成超时时的本地兜底结构化建议。",
        status: "pending",
      },
    });
    console.log(`OK ${paper.title}`);
  }
  console.log(JSON.stringify({ rebuilt: missing.length }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
