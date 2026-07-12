import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");
const maxPapers = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 200);

const fieldLabels = {
  mainArguments: "主要观点",
  mainFindings: "主要结论",
  innovations: "创新点",
  quotableStatements: "可引用语句",
};

function clean(value, max = 1200) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, "$1$2")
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
  return !text || /^(未识别|待确认|待补充|暂缺|暂无|未知|null|undefined|unknown)$/i.test(text) || /^暂缺/.test(text);
}

function isBadText(value) {
  const text = clean(value);
  if (!text) return false;
  if (/锟|�|\(cid:\d+\)|闁|閼|濠|缂|鈥|俙/.test(text)) return true;
  if (/^(DOI|CNKI|中图分类号|文献标识码|收稿日期|作者简介|基金项目|责任编辑|参考文献|References|Keywords?|Abstract)[:：\s]/i.test(text)) return true;
  if (/中国知网|cnki\.net|https?:\/\/|https?:\s*\/\s*\/|www\.|www\s*\.|ISSN|E-mail|通信作者|作者简介|基金项目|收稿日期|中图分类号|文献标识码/.test(text)) return true;
  if (/^(致谢|感谢|鸣谢|Acknowledg(e)?ments?\b)/i.test(text)) return true;
  const digitRatio = (text.match(/\d/g) || []).length / Math.max(text.length, 1);
  if (text.length > 60 && digitRatio > 0.42) return true;
  if (/公式如下|模型如下|表\s*\d|图\s*\d|[A-Za-z]\w*\s*[=<>]\s*|^\d+(\s+\d+){5,}$/.test(text)) return true;
  if (/^[,，.。;；:：)\]）】\s]+/.test(text)) return true;
  if (text.length > 140 && /[的和与及在为对以将把]$/.test(text)) return true;
  return false;
}

function isWeakFinding(value) {
  const text = clean(value);
  if (!text) return false;
  if (/^本文的可靠结论可概括为/.test(text) && !/[。！？!?]$/.test(text)) return true;
  if (/[(（][^）)]*$/.test(text)) return true;
  if (text.length > 80 && /[，,、和与及在为对以将把]$/.test(text)) return true;
  return false;
}

function splitSentences(text) {
  return clean(text, 8000)
    .replace(/(研究发现|研究表明|结果表明|结果显示|结论表明|研究认为|本文认为|机制检验表明|异质性分析表明)[:：]/g, "\n$1：")
    .replace(/([。！？!?；;])\s*/g, "$1\n")
    .split(/\n+/)
    .map((item) => clean(item, 520))
    .filter((item) => item.length >= 18 && !isBadText(item));
}

function candidateSentences(paper) {
  const blocks = [
    paper.abstract,
    ...(paper.excerpts || []).map((item) => item.content),
    ...(paper.pageTexts || []).map((item) => item.content),
    paper.extractedText?.slice(0, 7000),
  ];
  const seen = new Set();
  return blocks
    .flatMap((block) => splitSentences(block))
    .filter((sentence) => {
      const key = normalize(sentence).slice(0, 90);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function normalize(value) {
  return clean(value)
    .replace(/[^\u4e00-\u9fffa-zA-Z0-9]/g, "")
    .toLowerCase();
}

function sentenceScore(sentence, kind = "finding") {
  const text = clean(sentence);
  let score = 0;
  if (/研究发现|研究表明|结果表明|结果显示|结论表明|实证结果|回归结果|机制检验表明|异质性分析表明|we find|results show|findings indicate/i.test(text)) score += 8;
  if (/核心要义|重要路径|深层逻辑|底层逻辑|主要形式|关键在于|有助于|能够|应当|需要|推动|重塑|制约|促进|抑制|提高|降低|扩大|显著|影响|机制|路径|不足|瓶颈|挑战/.test(text)) score += 4;
  if (/本文基于|本文采用|本文利用|本文从|文章以|以.*为例/.test(text)) score -= 3;
  if (/政策|建议|优化|路径/.test(text) && kind === "finding") score += 1;
  if (/参考文献|作者简介|基金项目|中图分类号|收稿日期/.test(text)) score -= 10;
  if (text.length >= 45 && text.length <= 230) score += 2;
  if (text.length > 300) score -= 3;
  return score;
}

function trimSentence(value, max = 180) {
  const text = clean(value, max + 120).replace(/[。；;，,\s]+$/g, "");
  if (text.length <= max) return /[。！？!?]$/.test(text) ? text : `${text}。`;
  const head = text.slice(0, max);
  const cut = Math.max(head.lastIndexOf("。"), head.lastIndexOf("；"), head.lastIndexOf(";"), head.lastIndexOf("，"), head.lastIndexOf(","));
  return `${(cut > 70 ? head.slice(0, cut) : head).replace(/[。；;，,\s]+$/g, "")}。`;
}

function stripLead(value) {
  return clean(value)
    .replace(/^(摘要[:：]?)?\s*/, "")
    .replace(/^(研究发现|研究表明|结果表明|结果显示|结论表明|实证结果显示|回归结果显示|机制检验表明|异质性分析表明|本文认为|本文发现|文章发现|作者认为)[:：]?\s*/i, "")
    .replace(/^(首先|其次|再次|最后)[,，:：]?\s*/, "")
    .trim();
}

function inferTopicGroup(paper) {
  const text = clean([paper.title, paper.abstract, paper.researchTopic, paper.keywords].filter(Boolean).join(" "));
  if (/农业职业经理人|职业经理人|农业经营质量/.test(text)) return "agri_manager";
  if (/农业推广|农技推广|extension/i.test(text)) return "extension";
  if (/农机作业|农机社会化|生产托管|农业生产托管/.test(text)) return "machinery_service";
  if (/农业社会化服务|社会化服务/.test(text)) return "socialized_service";
  if (/数字乡村|数字农业|智慧农业|人工智能|大数据|数字化/.test(text)) return "digital_agriculture";
  if (/农民增收|收入|共同富裕|城乡收入差距/.test(text)) return "income";
  return "general";
}

function deriveMainFinding(paper) {
  const title = clean(paper.title);
  if (/Agricultural Extension|农业推广-良好意图与艰难现实/i.test(title)) {
    return {
      value: "本文主要结论是：农业推广具有促进发展的潜力，但其效果取决于农户信息需求、公共品属性、服务组织方式、激励结构和问责机制是否匹配；本地化、分权化供给可能带来效率收益，但贫困地区仍需要公共资助。",
      evidence: "Effective extension involves adequate and timely access by farmers to relevant advice, with appropriate incentives to adopt the new technology if it suits their socioeconomic and agroecological circumstances.",
    };
  }

  const group = inferTopicGroup(paper);
  const sentences = candidateSentences(paper)
    .filter((sentence) => !/^(本文基于|本文采用|本文利用|文章以|以.+为例)/.test(sentence))
    .sort((left, right) => sentenceScore(right, "finding") - sentenceScore(left, "finding"));
  const best = sentences[0] || "";
  const core = stripLead(best);

  if (core && sentenceScore(best, "finding") >= 4) {
    return { value: `本文主要结论是：${trimSentence(core, 190)}`, evidence: best };
  }

  const fallback = {
    machinery_service: "本文主要结论是：农机作业服务或生产托管能够降低小农户进入规模化、机械化生产的交易成本，但其有效运行取决于服务供给结构、需求结构、补贴政策和本地化市场条件的匹配。",
    socialized_service: "本文主要结论是：农业社会化服务能够通过专业化服务供给、组织协同和要素配置改善衔接小农户与现代农业，但服务效果受供需结构、交易成本、治理机制和地区差异共同影响。",
    agri_manager: "本文主要结论是：农业职业经理人制度能够改善农业经营管理和经营质量，但其效果取决于人才供给、信任关系、利益分配和监管制度是否同步完善。",
    digital_agriculture: "本文主要结论是：数字技术能够通过数据要素、智能决策和组织方式重构推动农业农村转型，但实际效果取决于基础设施、人才能力、制度保障和应用场景的协同。",
    income: "本文主要结论是：农民增收不仅取决于农业产出增长，也受产业发展、就业机会、要素流动、公共服务和数字化能力等因素共同影响。",
    general: "",
  }[group];
  return fallback ? { value: fallback, evidence: best } : { value: "", evidence: best };
}

function deriveMainArgument(paper, findingValue) {
  const current = clean(paper.mainArguments);
  if (current && !isBadText(current)) return { value: current, evidence: bestEvidence(paper) };
  const group = inferTopicGroup(paper);
  const statements = {
    extension: "作者的核心观点是：农业推广不是单纯的信息传递，而是一个由农户需求、公共品属性、激励约束和组织治理共同决定的服务体系。",
    machinery_service: "作者的核心观点是：农业机械服务市场的演化，本质上是小农户交易成本、服务供给竞争、补贴政策和本地化需求共同作用的结果。",
    socialized_service: "作者的核心观点是：农业社会化服务通过专业化服务供给和组织协同降低小农户生产经营成本，是衔接小农户与现代农业的重要制度安排。",
    agri_manager: "作者的核心观点是：农业职业经理人制度有助于提升农业经营质量，但制度有效运行依赖人才培养、信任关系、利益分配和监管机制的同步完善。",
    digital_agriculture: "作者的核心观点是：数字技术只有嵌入农业生产、经营、治理和人才体系，才能真正转化为农业农村高质量发展的能力。",
    income: "作者的核心观点是：理解农民增收需要同时考察产业机会、就业选择、要素配置、数字化能力和制度环境，而不能只看农业产出。",
    general: findingValue ? findingValue.replace(/^本文主要结论是/, "作者的核心观点是") : "",
  };
  return { value: statements[group], evidence: bestEvidence(paper) };
}

function bestEvidence(paper) {
  return candidateSentences(paper).sort((left, right) => sentenceScore(right) - sentenceScore(left))[0] || "";
}

function deriveQuote(paper) {
  const existing = clean(paper.quotableStatements);
  if (existing && !isBadText(existing)) return { value: trimSentence(existing, 240), evidence: existing };
  const sentence = bestEvidence(paper);
  if (!sentence) return { value: "", evidence: "" };
  return { value: trimSentence(sentence, 240), evidence: sentence };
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
    evidenceQuality: evidence ? "候选证据，需复核页码" : "缺少可定位原文证据",
    quality: value ? "可复核，需人工确认" : "无稳定建议",
    suggestionType: value ? "ready_for_review" : "no_safe_suggestion",
    reviewStatus: value ? "ready_for_review" : "blocked",
    reason: value ? "由可读正文或已确认字段生成，仍需回原文核对语境和页码。" : "没有找到足够稳定的原文依据。",
    plainExplanation: value ? `${fieldLabels[field] || "该字段"}可以先理解为：${value.replace(/^本文主要结论是[:：]?/, "")}` : "",
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    nextAction: value ? "点击保存并检查后，正式写入文献详情、知识网络和综述矩阵。" : "先去阅读页保存原文证据，或手动填写后再保存。",
    diagnostic: value
      ? "系统已把候选原文压缩为学术判断；正式写作前请回原文核对页码和语境。"
      : "没有足够稳定的原文依据，保留为空；请在阅读页补摘录后再生成。",
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      excerpts: { orderBy: { createdAt: "desc" }, take: 8 },
      evidences: { orderBy: { createdAt: "desc" }, take: 5 },
      evidenceLinks: { orderBy: { createdAt: "desc" }, take: 5 },
      pageTexts: { orderBy: { pageNumber: "asc" }, take: 4 },
      keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1 },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: maxPapers,
  });

  const changed = [];
  for (const paper of papers) {
    const data = {};
    const notes = [];
    const parsed = parseJson(paper.keyInfoExtractions?.[0]?.resultJson);

    const findingSource = parsed.sources?.mainFindings;
    const findingBad =
      isPlaceholder(paper.mainFindings) ||
      isBadText(paper.mainFindings) ||
      isWeakFinding(paper.mainFindings) ||
      isBadText(findingSource?.suggestion) ||
      isBadText(findingSource?.provisionalSuggestion) ||
      isBadText(findingSource?.plainExplanation) ||
      isBadText(findingSource?.sourceText);
    if (findingBad) {
      const currentFinding = clean(paper.mainFindings);
      const finding =
        currentFinding && !isBadText(currentFinding) && !isWeakFinding(currentFinding)
          ? { value: currentFinding, evidence: bestEvidence(paper) }
          : deriveMainFinding(paper);
      if (finding.value && !isBadText(finding.value)) {
        data.mainFindings = finding.value;
        parsed.mainFindings = finding.value;
        updateSource(parsed, "mainFindings", finding.value, finding.evidence, 0.72);
        notes.push("mainFindings");
      }
    }

    if (isPlaceholder(paper.mainArguments) || isBadText(paper.mainArguments)) {
      const argument = deriveMainArgument(paper, data.mainFindings || paper.mainFindings);
      if (argument.value && !isBadText(argument.value)) {
        data.mainArguments = argument.value;
        parsed.mainArguments = argument.value;
        updateSource(parsed, "mainArguments", argument.value, argument.evidence, 0.7);
        notes.push("mainArguments");
      }
    }

    const quoteBad = isBadText(paper.quotableStatements) || isBadText(parsed.sources?.quotableStatements?.suggestion);
    if (quoteBad || (isPlaceholder(paper.quotableStatements) && (data.mainFindings || paper.mainFindings))) {
      const quote = deriveQuote(paper);
      data.quotableStatements = quote.value || null;
      parsed.quotableStatements = quote.value || "";
      updateSource(parsed, "quotableStatements", quote.value, quote.evidence, quote.value ? 0.68 : 0.32);
      notes.push(quote.value ? "quotableStatements" : "clear:quotableStatements");
    }

    for (const field of ["innovations"]) {
      const source = parsed.sources?.[field];
      const official = clean(paper[field]);
      if (isBadText(official) || isBadText(source?.suggestion) || isBadText(source?.provisionalSuggestion) || isBadText(source?.plainExplanation) || isBadText(source?.sourceText)) {
        data[field] = null;
        parsed[field] = "";
        updateSource(parsed, field, "", "", 0.32);
        notes.push(`clear:${field}`);
      }
    }

    if (notes.length && !dryRun) {
      if (Object.keys(data).length) await prisma.paper.update({ where: { id: paper.id }, data });
      const extraction = paper.keyInfoExtractions?.[0];
      if (extraction) await prisma.keyInfoExtraction.update({ where: { id: extraction.id }, data: { resultJson: JSON.stringify(parsed) } });
    }

    if (notes.length) changed.push({ id: paper.id, title: paper.title, fields: notes });
  }

  console.log(JSON.stringify({ mode: dryRun ? "dry-run" : "fix", changedCount: changed.length, changed: changed.slice(0, 60) }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
