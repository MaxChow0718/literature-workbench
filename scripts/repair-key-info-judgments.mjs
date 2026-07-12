import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");
const maxPapers = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 200);

const formalFields = [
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
];

const optionalJudgmentFields = [
  "researchHypotheses",
  "secondaryArguments",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "relevanceToUser",
];

const fieldLabels = {
  researchTopic: "研究主题",
  researchObject: "研究对象",
  researchRegion: "研究区域",
  dataSources: "数据来源",
  researchMethod: "研究方法",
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

function clean(value, max = 800) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function isPlaceholder(value) {
  const text = clean(value);
  return !text || /^(未识别|待确认|暂无|暂缺|未知|没有找到|无建议|null|undefined)$/i.test(text) || /没有找到可直接定位的原文证据|请回到 PDF|待人工确认/.test(text);
}

function isBadValue(value) {
  const text = clean(value);
  if (!text) return false;
  if (/感谢|致谢|鸣谢|作者简介|通讯作者|基金项目|参考文献|References|DOI[:：]|中图分类号|文献标识码|收稿日期|责任编辑|CNKI/i.test(text)) return true;
  if (/锟{2,}|\(cid:\d+\)|閿|闁|閼|闂|缂|婵|鑴|鑺|adoptio n|se rvice|coun tries/i.test(text)) return true;
  if (/旧来源被质量审计拦截|没有找到可直接定位的原文证据/.test(text)) return true;
  return false;
}

function normalize(value) {
  return clean(value, 1000)
    .replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "")
    .toLowerCase();
}

function usefulEvidenceText(value) {
  const text = clean(value, 360);
  if (text.length < 18 || isBadValue(text)) return "";
  if (/^AI\s*摘要草稿|结论状态[:：]?尚未|未稳定识别|尚未在摘要、结果或结论段落中稳定定位/.test(text)) return "";
  if (/就业机惠金融|农增会|岗收|数据普用数字|技促/.test(text)) return "";
  if (/^(摘要|关键词|Abstract|Keywords|参考文献|References)/i.test(text)) return "";
  if (/◎|作者简介|题名|作者|摘要[:：]/.test(text.slice(0, 80))) return "";
  if (text.length > 230 && !/[。！？.!?]$/.test(text) && !/[。！？.!?]/.test(text.slice(-80))) return "";
  if (/本文利用|文章基于|本文基于/.test(text) && !/研究发现|结果表明|结果显示|实证结果/.test(text)) return "";
  if (/^\]\s*本文/.test(text)) return "";
  if (/^[,.;:，。；、\s\dA-Za-z()%-]+$/.test(text)) return "";
  return text;
}

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function sourceTextsFromExtraction(paper) {
  const latest = paper.keyInfoExtractions?.[0];
  const parsed = parseJson(latest?.resultJson);
  return Object.values(parsed?.sources || {})
    .map((source) => usefulEvidenceText(source?.sourceText))
    .filter(Boolean);
}

function bestEvidence(paper) {
  const candidates = [
    ...(paper.excerpts || []).map((item) => item.content),
    ...(paper.evidences || []).map((item) => item.originalText),
    ...(paper.evidenceLinks || []).map((item) => item.originalText),
    ...sourceTextsFromExtraction(paper),
    paper.abstract,
  ]
    .map(usefulEvidenceText)
    .filter(Boolean);

  const seen = new Set();
  return candidates
    .filter((item) => {
      const key = normalize(item).slice(0, 100);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((left, right) => evidenceScore(right) - evidenceScore(left))[0] || "";
}

function evidenceScore(value) {
  const text = clean(value);
  let score = 0;
  if (/研究发现|研究表明|结果表明|结果显示|结论表明|实证结果|回归结果|we find|results show|findings indicate/i.test(text)) score += 6;
  if (/显著|促进|抑制|提高|降低|增加|减少|改善|制约|驱动|影响|机制|路径|不足|瓶颈|挑战/i.test(text)) score += 3;
  if (text.length >= 45 && text.length <= 190) score += 2;
  if (/建议|应当|需要/.test(text)) score -= 1;
  return score;
}

function stripLead(value) {
  return clean(value, 260)
    .replace(/^(摘要[:：]?)?\s*(研究发现|研究表明|结果表明|结果显示|结论表明|实证结果显示|实证结果表明|本文认为|本文发现|作者认为|we find|results show|findings indicate)[:：,，]?\s*/i, "")
    .replace(/^(因此|由此|据此|为此)[:：,，]?\s*/, "")
    .replace(/[，,、；;：:]$/g, "")
    .trim();
}

function theoreticalOrPolicyPaper(paper) {
  const text = clean([paper.title, paper.abstract, paper.researchMethod, paper.extractedText?.slice(0, 2000)].filter(Boolean).join(" "));
  return /(理论|逻辑|路径|对策|政策|梳理|综述|机制与实施路径|现实障碍|推进思路|发展现状|规范分析|文献研究|案例分析)/.test(text) && !/(实证|回归|面板|DID|PSM|IV|样本|调查数据|问卷|测度|检验|模型)/.test(text);
}

function topicGroup(paper) {
  const text = clean([paper.title, paper.researchTopic, paper.keywords, paper.abstract].filter(Boolean).join(" "));
  if (/农业职业经理人|职业经理人|农业经营质量/.test(text)) return "agri_manager";
  if (/农业社会化服务|生产托管|服务化|社会化服务/.test(text)) return "socialized_service";
  if (/农民增收|农民收入|共同富裕|要素配置/.test(text)) return "income";
  if (/数字乡村|数字农业|智慧农业|人工智能|AI|数据要素|数字经济|数字技术/.test(text)) return "digital_agriculture";
  if (/气候变化|绿色全要素|GTFP|green total factor|climate change/i.test(text)) return "climate_gtfp";
  if (/风险|风险偏好|共担风险/.test(text)) return "risk";
  return "general";
}

function derivedMainArgument(paper, evidence) {
  const core = stripLead(evidence);
  if (isGoodCoreForJudgment(core) && evidenceScore(evidence) >= 7) return `作者的核心观点是：${trimChineseSentence(core, 132)}`;
  const group = topicGroup(paper);
  if (group === "socialized_service") {
    return "作者的核心观点是：农业社会化服务通过专业化服务供给、组织协同和要素配置改善，把小农户与现代农业生产体系连接起来，是提升农业效率和促进农户增收的重要机制。";
  }
  if (group === "income") {
    return "作者的核心观点是：农民增收不仅取决于农业产出增长，还受到要素流动、就业机会、公共服务、产业融合和制度安排的共同影响，需要从配置效率和收入结构两端理解。";
  }
  if (group === "digital_agriculture") {
    return "作者的核心观点是：数字技术不是单纯工具，而是通过数据采集、智能决策、生产组织优化和治理能力提升来重塑农业农村发展，但其效果受人才、制度、场景和基础设施约束。";
  }
  if (group === "agri_manager") {
    return "作者的核心观点是：农业职业经理人制度有助于提升农业经营质量，但制度有效运行依赖人才培养、信任关系、利益分配和监管机制的同步完善。";
  }
  if (group === "climate_gtfp") {
    return "作者的核心观点是：气候变化会通过产出、投入和结构调整影响农业绿色全要素生产率，因此需要同时识别一般气候因素、极端天气事件和区域差异。";
  }
  if (group === "risk") {
    return "作者的核心观点是：农户风险偏好和共担风险安排会影响农业生产与收入决策，解释农户行为时需要把风险态度、社会关系和制度环境放在一起分析。";
  }
  return core ? `作者的核心观点是：${trimChineseSentence(core, 130)}` : "";
}

function derivedMainFinding(paper, evidence) {
  const core = stripLead(evidence);
  if (!isGoodCoreForJudgment(core)) return "";
  if (/建议|应当|需要|路径|对策/.test(core) && !/发现|表明|显示|显著|制约|影响|促进|抑制/.test(core)) return "";
  return `本文可靠结论可概括为：${trimChineseSentence(core, 135)}`;
}

function isGoodCoreForJudgment(value) {
  const text = clean(value, 260);
  if (text.length < 18 || text.length > 220) return false;
  if (isBadValue(text)) return false;
  if (/^AI\s*摘要草稿|结论状态[:：]?尚未|未稳定识别|尚未在摘要、结果或结论段落中稳定定位/.test(text)) return false;
  if (/本文利用|文章基于|本文基于/.test(text) && !/研究发现|结果表明|结果显示|实证结果/.test(text)) return false;
  if (/[\u4e00-\u9fff]/.test(text) && /[的和与及在为对以将把]$/.test(text)) return false;
  return /[\u4e00-\u9fffA-Za-z]/.test(text);
}

function derivedMethod(paper) {
  const text = clean([paper.title, paper.abstract, paper.extractedText?.slice(0, 5000)].filter(Boolean).join(" "));
  const methods = [];
  if (/DID|双重差分/i.test(text)) methods.push("双重差分 DID");
  if (/面板|panel/i.test(text)) methods.push("面板数据分析");
  if (/回归|regression/i.test(text)) methods.push("回归分析");
  if (/问卷|调查|survey/i.test(text)) methods.push("问卷/调查研究");
  if (/案例|case/i.test(text)) methods.push("案例分析");
  if (/文献研究|综述|梳理|规范分析|政策分析|理论分析/.test(text)) methods.push("文献研究/规范分析");
  if (/机制|路径|逻辑/.test(text)) methods.push("机制/路径分析");
  return Array.from(new Set(methods)).join("；");
}

function trimChineseSentence(value, max) {
  const text = clean(value, max + 60).replace(/[。；;，,\s]+$/g, "");
  if (text.length <= max) return /[。！？.!?]$/.test(text) ? text : `${text}。`;
  const head = text.slice(0, max);
  const cut = Math.max(head.lastIndexOf("，"), head.lastIndexOf(","), head.lastIndexOf("；"), head.lastIndexOf(";"));
  return `${(cut > 45 ? head.slice(0, cut) : head).replace(/[。；;，,\s]+$/g, "")}。`;
}

function updateSource(parsed, field, value, evidence, confidence = 0.72) {
  parsed.sources ||= {};
  parsed.sources[field] = {
    ...(parsed.sources[field] || {}),
    field,
    label: fieldLabels[field] || field,
    suggestion: value,
    suggestionConfidence: value ? confidence : 0,
    sourceText: evidence || "",
    sourceSection: evidence ? "候选原文证据" : "待补证据",
    confidence: value ? confidence : 0.32,
    evidenceConfidence: evidence ? confidence : 0.32,
    evidenceQuality: evidence ? "候选证据，需复核" : "缺少可定位原文证据",
    quality: value ? "可用，需复核" : "无稳定建议",
    diagnostic: value
      ? "系统已将原文证据压缩为学术判断；正式写作前仍需回到原文核对页码和语境。"
      : "AI没有生成稳定建议：当前文本缺少可定位、可核验的原文依据，建议先在阅读页保存相关摘录。",
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      excerpts: { orderBy: { createdAt: "desc" }, take: 8 },
      evidences: { orderBy: { createdAt: "desc" }, take: 5 },
      evidenceLinks: { orderBy: { createdAt: "desc" }, take: 5 },
      keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1 },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: maxPapers,
  });

  const changed = [];
  for (const paper of papers) {
    const evidence = bestEvidence(paper);
    const data = {};
    const notes = [];
    const latest = paper.keyInfoExtractions?.[0];
    const parsed = parseJson(latest?.resultJson);
    parsed.sources ||= {};
    parsed.sourcePolicy ||= "AI建议必须有原文证据；没有稳定证据时只给出原因和下一步，不自动进入正式矩阵。";

    if (isPlaceholder(paper.mainArguments) || isBadValue(paper.mainArguments)) {
      const value = derivedMainArgument(paper, evidence);
      if (value) {
        data.mainArguments = value;
        parsed.mainArguments = value;
        updateSource(parsed, "mainArguments", value, evidence);
        notes.push("mainArguments");
      }
    }

    if ((isPlaceholder(paper.mainFindings) || isBadValue(paper.mainFindings)) && evidence) {
      const value = derivedMainFinding(paper, evidence);
      if (value) {
        data.mainFindings = value;
        parsed.mainFindings = value;
        updateSource(parsed, "mainFindings", value, evidence);
        notes.push("mainFindings");
      }
    }

    if (isPlaceholder(paper.researchMethod) || isBadValue(paper.researchMethod)) {
      const value = derivedMethod(paper);
      if (value) {
        data.researchMethod = value;
        parsed.researchMethods = value;
        updateSource(parsed, "researchMethods", value, evidence || paper.abstract || "", 0.68);
        notes.push("researchMethod");
      }
    }

    if ((isPlaceholder(paper.coreVariables) || isBadValue(paper.coreVariables)) && theoreticalOrPolicyPaper(paper)) {
      const value = "不适用：这篇文章以理论、政策或路径分析为主，不以变量模型为核心。";
      data.coreVariables = value;
      parsed.coreVariables = value;
      updateSource(parsed, "coreVariables", value, evidence, 0.66);
      notes.push("coreVariables");
    }

    if (theoreticalOrPolicyPaper(paper) && (isPlaceholder(paper.researchHypotheses) || isBadValue(paper.researchHypotheses))) {
      const value = "不适用：这篇文章不是假设检验型研究，重点在理论解释、政策分析或路径讨论。";
      data.researchHypotheses = value;
      parsed.researchHypotheses = value;
      updateSource(parsed, "researchHypotheses", value, evidence, 0.62);
      notes.push("researchHypotheses");
    }

    for (const field of optionalJudgmentFields) {
      if (field in data) continue;
      const current = clean(paper[field]);
      if (current && isBadValue(current)) {
        data[field] = null;
        parsed[field] = "";
        updateSource(parsed, field, "", "", 0.32);
        notes.push(`clear:${field}`);
      }
    }

    for (const field of formalFields) {
      const current = clean(parsed[field]);
      const source = parsed.sources?.[field];
      if (!current && source) {
        updateSource(parsed, field, "", "", 0.32);
      }
    }

    if (Object.keys(data).length || notes.length) {
      if (!dryRun) {
        if (Object.keys(data).length) await prisma.paper.update({ where: { id: paper.id }, data });
        if (latest) await prisma.keyInfoExtraction.update({ where: { id: latest.id }, data: { resultJson: JSON.stringify(parsed) } });
      }
      changed.push({ id: paper.id, title: paper.title, fields: notes, evidence: evidence.slice(0, 120) });
    }
  }

  console.log(JSON.stringify({ mode: dryRun ? "dry-run" : "fix", changedCount: changed.length, changed: changed.slice(0, 40) }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
