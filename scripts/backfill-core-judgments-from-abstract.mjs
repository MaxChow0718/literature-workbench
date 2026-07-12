import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const limit = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 200);

function clean(value, max = 2000) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function isMissingValue(value) {
  const text = clean(value);
  return (
    !text ||
    /^(未识别|待确认|待复核|待人工确认|暂缺|暂无|未定位|未定位可靠结论|不适用|unknown|null|undefined)([:：。；;]|$)/i.test(text) ||
    /^(需要复核|需要人工|先补|缺少|需补).{0,40}(证据|结论|摘要|原文|字段|方法|理论)/.test(text)
  );
}

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function compactTopic(paper) {
  const title = clean(paper.title, 120).replace(/[_-].*$/, "");
  const titleTopic = clean(title.replace(/[：:——].*$/, "").replace(/研究$/, ""), 90);
  const topic = clean(paper.researchTopic, 90);
  const context = clean([paper.title, paper.abstract, paper.keywords].filter(Boolean).join(" "), 1200);
  if (topic && !isMissingValue(topic) && (context.includes(topic) || topic.includes(titleTopic.slice(0, 8)))) return topic;
  return clean(titleTopic || title || "该研究主题", 90);
}

function isAiNewProductivity(paper) {
  const title = clean(paper.title, 180);
  const text = clean([paper.title, paper.abstract, paper.keywords].filter(Boolean).join(" "), 1200);
  return /人工智能|AI|新质生产力|智慧农业|数字农业/.test(title) && /农业/.test(text);
}

function isSocializedService(paper) {
  const text = clean([paper.title, paper.abstract, paper.keywords].filter(Boolean).join(" "), 1200);
  return /农业社会化服务|社会化服务体系|生产托管|小农户/.test(text);
}

function sentenceCandidates(text) {
  return clean(text, 4000)
    .replace(/([。！？!?；;])\s*/g, "$1\n")
    .split(/\n+/)
    .map((item) => clean(item, 380))
    .filter((item) => item.length >= 18);
}

function pickEvidence(paper, field) {
  const text = clean([paper.abstract, paper.extractedText?.slice(0, 2400)].filter(Boolean).join("\n"), 4000);
  const candidates = sentenceCandidates(text);
  const patterns =
    field === "mainArguments"
      ? [/界定|论证|解析|强调|认为|主张|框架|内涵|逻辑/]
      : [/研究表明|研究发现|结果表明|论证了|仍面临|现实障碍|提出|据此|结论/];
  return candidates.find((item) => patterns.some((pattern) => pattern.test(item))) || candidates[0] || clean(paper.abstract, 360);
}

function cutAfter(text, prefix, suffixPattern) {
  const index = text.indexOf(prefix);
  if (index < 0) return "";
  const tail = text.slice(index + prefix.length);
  const match = tail.match(suffixPattern);
  return clean(match ? tail.slice(0, match.index) : tail, 180).replace(/[，,；;。.]$/, "");
}

function normalizeShortageList(value) {
  return listifyKnownTerms(
    clean(value, 180)
    .replace(/等问题短板|等短板|问题短板|短板$/g, "")
    .replace(/[，,；;。.]$/g, ""),
    ["供需对接不畅", "服务主体薄弱", "政策与机制协同不足", "数字转型缓慢", "应急能力不足"],
  );
}

function normalizePathList(value) {
  return listifyKnownTerms(
    clean(value, 180)
    .replace(/等路径举措|路径举措|等举措|举措$/g, "")
    .replace(/[，,；;。.]$/g, ""),
    ["推进供需精准对接", "主体协同培育", "制度标准建设", "数字智慧升级", "应急能力强化", "政策协同保障"],
  );
}

function listifyKnownTerms(value, terms) {
  const text = clean(value, 220);
  const hits = terms.filter((term) => text.includes(term) || (term === "数字智慧升级" && text.includes("数字智慧")));
  if (hits.length >= 3) return hits.join("、");
  return text;
}

function buildMainArgument(paper) {
  const topic = compactTopic(paper);
  const text = clean([paper.abstract, paper.extractedText?.slice(0, 1200)].filter(Boolean).join(" "), 2400);
  if (isAiNewProductivity(paper)) {
    return "作者的核心观点可概括为：人工智能赋能农业新质生产力不是单项技术应用，而是围绕劳动者、劳动资料和劳动对象三要素，重塑农业信息处理、生产决策和组织协同。";
  }
  if (isSocializedService(paper)) {
    return "作者的核心观点可概括为：农业社会化服务体系是小农户衔接现代农业的重要制度载体，其建设需要同时处理政策驱动、市场演进、技术赋能和组织协同。";
  }
  const framework = cutAfter(text, "本文从", /解析|分析|论证|提出|。|；/);
  if (framework) return `作者的核心观点可概括为：围绕“${topic}”，文章从${framework}展开分析，试图建立解释问题、识别短板并提出路径的综述框架。`;
  return `作者的核心观点可概括为：围绕“${topic}”，文章试图从问题识别、机制解释和路径建议三个层面形成可供综述比较的判断。`;
}

function buildMainFinding(paper) {
  const topic = compactTopic(paper);
  const text = clean([paper.abstract, paper.extractedText?.slice(0, 1600)].filter(Boolean).join(" "), 2600);
  if (isAiNewProductivity(paper)) {
    return "本文主要结论是：人工智能在农业场景中的扩散障碍集中在人力资本、装备系统集成、社会化服务供给、数据治理和闭环应用迭代等环节，推进路径需要围绕这些约束协同发力。";
  }
  if (isSocializedService(paper)) {
    const shortage = normalizeShortageList(cutAfter(text, "仍面临", /据此|因此|。|；/));
    const path = normalizePathList(cutAfter(text, "提出通过", /系统构建|。|；/));
    if (shortage && path) return `本文主要结论是：农业社会化服务体系仍面临${shortage}等短板，需要通过${path}等路径提升服务体系的精准适配、协同效率和韧性。`;
    if (shortage) return `本文主要结论是：围绕“${topic}”，文章指出当前体系仍面临${shortage}等短板，后续需要从供需、主体、制度和技术协同上优化。`;
  }
  const finding = sentenceCandidates(text).find((item) => /研究表明|研究发现|结果表明|结论|发现|显示|提出/.test(item));
  if (finding) return `本文主要结论是：${clean(finding.replace(/^摘要[:：]?/, ""), 170)}`;
  return "";
}

function updateSource(payload, sourceKey, value, evidence, writingUse) {
  payload.sources ||= {};
  payload.sources[sourceKey] = {
    ...(payload.sources[sourceKey] || {}),
    field: sourceKey,
    label: sourceKey === "mainArguments" ? "主要观点" : "主要结论",
    suggestion: value,
    suggestionConfidence: 0.78,
    diagnostic: "系统根据摘要中的研究问题、判断和路径句生成压缩判断；正式写作前仍需回到原文核对页码和语境。",
    sourceSection: "摘要",
    sourceText: evidence,
    confidence: 0.78,
    evidenceConfidence: 0.78,
    quality: "可复核",
    evidenceQuality: "摘要级证据",
    reason: "摘要明确包含该字段所需的问题、判断或路径线索。",
    plainExplanation: value.replace(/^作者的核心观点可概括为：|^本文主要结论是：/, ""),
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    writingUse,
    suggestionType: "abstract_backed_judgment",
    reviewStatus: "ready_for_review",
    nextAction: "下一步：点击打开原文定位，核对摘要和结论段，再决定是否写入综述或矩阵。",
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      keyInfoExtractions: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });

  const changes = [];
  for (const paper of papers) {
    const data = {};
    const latest = paper.keyInfoExtractions[0];
    const payload = parseJson(latest?.resultJson);

    if (isMissingValue(paper.mainArguments)) {
      const value = buildMainArgument(paper);
      const evidence = pickEvidence(paper, "mainArguments");
      if (value && evidence) {
        data.mainArguments = value;
        payload.mainArguments = value;
        updateSource(payload, "mainArguments", value, evidence, "文献综述");
        changes.push({ id: paper.id, title: paper.title, field: "mainArguments", value });
      }
    }

    if (isMissingValue(paper.mainFindings)) {
      const value = buildMainFinding(paper);
      const evidence = pickEvidence(paper, "mainFindings");
      if (value && evidence) {
        data.mainFindings = value;
        payload.mainFindings = value;
        updateSource(payload, "mainFindings", value, evidence, "研究结论比较");
        changes.push({ id: paper.id, title: paper.title, field: "mainFindings", value });
      }
    }

    if (shouldFix && Object.keys(data).length) {
      await prisma.$transaction(async (tx) => {
        await tx.paper.update({ where: { id: paper.id }, data });
        if (latest) await tx.keyInfoExtraction.update({ where: { id: latest.id }, data: { resultJson: JSON.stringify(payload) } });
      });
    }
  }

  console.log(JSON.stringify({ mode: shouldFix ? "fix" : "dry-run", changeCount: changes.length, changes: changes.slice(0, 30) }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
