import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";
import type { KeyInfo } from "@/lib/ai-service";
import { canonicalizeKnowledgeCandidate, isUsefulKnowledgeNodeTitle, type KnowledgeCandidate } from "@/lib/knowledge-extraction";
import { confirmOpenKeyInfoDraft, KeyInfoLifecycleConflict } from "@/lib/key-info-lifecycle.mjs";
import { selectConfirmedKeyInfoInput } from "@/lib/key-info-confirmation-policy.mjs";
import { isLikelyMojibake } from "@/lib/text-quality";
import { recordHumanReview } from "@/lib/task-observability";

type Context = { params: Promise<{ id: string }> };
type ConfirmedKeyInfo = {
  researchTopic: string | null;
  researchObject: string | null;
  researchRegion: string | null;
  dataSources: string | null;
  researchMethods: string | null;
  theoreticalBases: string | null;
  coreVariables: string | null;
  researchHypotheses: string | null;
  mainArguments: string | null;
  secondaryArguments: string | null;
  mainFindings: string | null;
  academicContribution: string | null;
  researchGaps: string | null;
  futureDirections: string | null;
  innovations: string | null;
  limitations: string | null;
  quotableStatements: string | null;
  relevanceToUser: string | null;
};
type ConfirmedEvidenceSource = {
  field: keyof ConfirmedKeyInfo;
  label: string;
  sourceText: string;
  sourceSection?: string;
  confidence?: number;
};
type KeyInfoWithSources = KeyInfo & {
  sources?: Record<string, { sourceText?: string; sourceSection?: string; label?: string; confidence?: number; quality?: string }>;
};

const confirmedKeyInfoLabels: Record<keyof ConfirmedKeyInfo, string> = {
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

const polishableConfirmedFields = new Set<keyof ConfirmedKeyInfo>([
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

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const rawBody = await request.json().catch(() => ({}));
  const body = isRecord(rawBody) ? rawBody : {};
  const hasExtractionId = Object.prototype.hasOwnProperty.call(body, "extractionId");
  if (hasExtractionId && (typeof body.extractionId !== "string" || !body.extractionId.trim())) {
    return NextResponse.json({ error: "extractionId 必须是非空字符串；如需确认最新草稿，请省略该字段。" }, { status: 400 });
  }
  const extractionId = hasExtractionId ? String(body.extractionId).trim() : undefined;
  const userKeyInfo = isRecord(body.keyInfo) ? body.keyInfo : {};

  let confirmation;
  try {
    confirmation = await confirmOpenKeyInfoDraft(prisma, {
      paperId: id,
      userId,
      extractionId,
      prepare(extraction: { resultJson: string }) {
        const keyInfo = JSON.parse(extraction.resultJson) as KeyInfoWithSources;
        const confirmedValue = (field: keyof ConfirmedKeyInfo) => {
          const selected = selectConfirmedKeyInfoInput(userKeyInfo, keyInfo as Record<string, unknown>, field);
          return cleanConfirmedKeyInfoValue(field, selected.value, { polish: !selected.fromUser });
        };
        const confirmedKeyInfo = {
          researchTopic: confirmedValue("researchTopic"),
          researchObject: confirmedValue("researchObject"),
          researchRegion: confirmedValue("researchRegion"),
          dataSources: confirmedValue("dataSources"),
          researchMethods: confirmedValue("researchMethods"),
          theoreticalBases: confirmedValue("theoreticalBases"),
          coreVariables: confirmedValue("coreVariables"),
          researchHypotheses: confirmedValue("researchHypotheses"),
          mainArguments: confirmedValue("mainArguments"),
          secondaryArguments: confirmedValue("secondaryArguments"),
          mainFindings: confirmedValue("mainFindings"),
          academicContribution: confirmedValue("academicContribution"),
          researchGaps: confirmedValue("researchGaps"),
          futureDirections: confirmedValue("futureDirections"),
          innovations: confirmedValue("innovations"),
          limitations: confirmedValue("limitations"),
          quotableStatements: confirmedValue("quotableStatements"),
          relevanceToUser: confirmedValue("relevanceToUser"),
        };
        return {
          confirmedKeyInfo,
          reviewMetrics: buildKeyInfoReviewMetrics(userKeyInfo, keyInfo, confirmedKeyInfo),
          confirmedEvidenceSource: selectConfirmedEvidenceSource(keyInfo, confirmedKeyInfo),
          filteredFields: buildFilteredKeyInfoMessages(userKeyInfo, keyInfo, confirmedKeyInfo),
          polishedFields: buildPolishedKeyInfoMessages(userKeyInfo, keyInfo, confirmedKeyInfo),
          paperData: {
            researchTopic: confirmedKeyInfo.researchTopic,
            researchObject: confirmedKeyInfo.researchObject,
            researchRegion: confirmedKeyInfo.researchRegion,
            dataSources: confirmedKeyInfo.dataSources,
            researchMethod: confirmedKeyInfo.researchMethods,
            theoreticalBases: confirmedKeyInfo.theoreticalBases,
            coreVariables: confirmedKeyInfo.coreVariables,
            researchHypotheses: confirmedKeyInfo.researchHypotheses,
            mainArguments: confirmedKeyInfo.mainArguments,
            secondaryArguments: confirmedKeyInfo.secondaryArguments,
            mainFindings: confirmedKeyInfo.mainFindings,
            academicContribution: confirmedKeyInfo.academicContribution,
            researchGaps: confirmedKeyInfo.researchGaps,
            futureDirections: confirmedKeyInfo.futureDirections,
            innovations: confirmedKeyInfo.innovations,
            limitations: confirmedKeyInfo.limitations,
            quotableStatements: confirmedKeyInfo.quotableStatements,
            relevanceToUser: confirmedKeyInfo.relevanceToUser,
          },
        };
      },
    });
  } catch (error) {
    if (error instanceof KeyInfoLifecycleConflict) {
      return NextResponse.json({ error: "该精读草稿已失效、被拒绝或已经确认，请刷新后重试。" }, { status: 409 });
    }
    throw error;
  }

  const { paper, prepared } = confirmation;
  const { confirmedKeyInfo, reviewMetrics, confirmedEvidenceSource, filteredFields, polishedFields } = prepared;

  const networkUpdates = await syncConfirmedKeyInfoToKnowledgeNetwork({
    userId,
    workspaceId: paper.workspaceId,
    paperId: id,
    paperTitle: paper.title,
    keyInfo: confirmedKeyInfo,
  });
  const evidenceSuggestionCount = await createEvidenceSuggestionFromConfirmedKeyInfo({
    userId,
    workspaceId: paper.workspaceId,
    paperId: id,
    keyInfo: confirmedKeyInfo,
    source: confirmedEvidenceSource,
  });
  await recordHumanReview({
    taskType: "paper_close_reading_review",
    userId,
    workspaceId: paper.workspaceId,
    paperId: id,
    reviewedItems: reviewMetrics.reviewedItems,
    corrections: reviewMetrics.corrections,
    metadata: {
      extractionId: confirmation.extraction.id,
      acceptedFields: reviewMetrics.acceptedFields,
      correctedFields: reviewMetrics.correctedFields,
    },
  });

  return NextResponse.json({
    paper,
    keyInfo: confirmedKeyInfo,
    filteredFields,
    polishedFields,
    networkUpdates: {
      ...networkUpdates,
      evidenceSuggestionCount,
      message: buildConfirmMessage(networkUpdates.nodes.length, networkUpdates.edgesCreated, evidenceSuggestionCount),
    },
  });
}

function buildKeyInfoReviewMetrics(
  userKeyInfo: Record<string, unknown>,
  keyInfo: KeyInfo,
  confirmed: ConfirmedKeyInfo,
) {
  const reviewedFields: string[] = [];
  const correctedFields: string[] = [];
  for (const field of Object.keys(confirmedKeyInfoLabels) as Array<keyof ConfirmedKeyInfo>) {
    const suggestion = cleanConfirmedValue((keyInfo as Record<string, unknown>)[field]);
    const userProvided = Object.prototype.hasOwnProperty.call(userKeyInfo, field);
    const userValue = cleanConfirmedValue(userKeyInfo[field]);
    const savedValue = confirmed[field];
    if (suggestion || userProvided || savedValue) reviewedFields.push(field);
    if (
      userProvided &&
      suggestion &&
      normalizeConfirmedComparisonText(userValue || "") !== normalizeConfirmedComparisonText(suggestion)
    ) {
      correctedFields.push(field);
    }
  }
  return {
    reviewedItems: reviewedFields.length,
    corrections: correctedFields.length,
    acceptedFields: reviewedFields.filter((field) => !correctedFields.includes(field)),
    correctedFields,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanConfirmedValue(value: unknown) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (/^(未识别|待识别|待确认|待人工确认|未可靠识别|文本质量不足|unknown|null|undefined)([:：]|$)/i.test(text)) return null;
  return text || null;
}

function cleanConfirmedKeyInfoValue(field: keyof ConfirmedKeyInfo, value: unknown, options: { polish?: boolean } = {}) {
  const text = cleanConfirmedValue(value);
  if (!text) return null;
  const polished = options.polish === false ? text : polishConfirmedKeyInfoValue(field, text);
  const candidate = polished || text;
  if (looksLikeInvalidConfirmedKeyInfo(candidate)) return null;
  if (looksLikeUnusableConfirmedJudgment(field, candidate)) return null;
  if ((field === "academicContribution" || field === "innovations") && !hasExplicitConfirmedInnovation(candidate)) return null;
  if (field === "limitations" && !hasExplicitConfirmedLimitation(candidate)) return null;
  return candidate;
}

function buildFilteredKeyInfoMessages(userKeyInfo: Record<string, unknown>, keyInfo: KeyInfo, confirmed: ConfirmedKeyInfo) {
  return (Object.keys(confirmedKeyInfoLabels) as Array<keyof ConfirmedKeyInfo>)
    .map((field) => {
      const raw = cleanConfirmedValue(userKeyInfo[field] ?? (keyInfo as Record<string, unknown>)[field]);
      if (!raw || confirmed[field]) return null;
      return {
        field,
        label: confirmedKeyInfoLabels[field],
        reason: rejectedConfirmedKeyInfoReason(field, raw),
      };
    })
    .filter((item): item is { field: keyof ConfirmedKeyInfo; label: string; reason: string } => Boolean(item));
}

function buildPolishedKeyInfoMessages(userKeyInfo: Record<string, unknown>, keyInfo: KeyInfo, confirmed: ConfirmedKeyInfo) {
  return (Object.keys(confirmedKeyInfoLabels) as Array<keyof ConfirmedKeyInfo>)
    .map((field) => {
      if (!polishableConfirmedFields.has(field)) return null;
      const raw = cleanConfirmedValue(userKeyInfo[field] ?? (keyInfo as Record<string, unknown>)[field]);
      const saved = confirmed[field];
      if (!raw || !saved) return null;
      if (normalizeConfirmedComparisonText(raw) === normalizeConfirmedComparisonText(saved)) return null;
      return { field, label: confirmedKeyInfoLabels[field] };
    })
    .filter((item): item is { field: keyof ConfirmedKeyInfo; label: string } => Boolean(item));
}

function normalizeConfirmedComparisonText(value: string) {
  return stripConfirmedJudgmentPrefix(value)
    .replace(/[。！？；;，,\s]+/g, "")
    .replace(/["“”'‘’]/g, "")
    .toLowerCase();
}

function polishConfirmedKeyInfoValue(field: keyof ConfirmedKeyInfo, value: string) {
  if (!polishableConfirmedFields.has(field)) return value;
  const core = cleanAcademicJudgmentCore(stripConfirmedJudgmentPrefix(value), field);
  if (!core) return value;
  const synthesized = synthesizeConfirmedAcademicJudgment(field, core);
  const candidate = synthesized || `${academicPrefixForConfirmedField(field)}${shortenAcademicJudgmentCore(core, field)}`;
  return trimConfirmedJudgment(candidate, maxConfirmedJudgmentLength(field));
}

function academicPrefixForConfirmedField(field: keyof ConfirmedKeyInfo) {
  const prefixes: Partial<Record<keyof ConfirmedKeyInfo, string>> = {
    researchHypotheses: "可记录的研究假设或理论预期是：",
    mainArguments: "作者的核心观点可概括为：",
    secondaryArguments: "可作为次要观点或机制线索的是：",
    mainFindings: "本文的可靠结论可概括为：",
    academicContribution: "可能的学术贡献是：",
    researchGaps: "可记录的研究空白是：",
    futureDirections: "后续可发展方向是：",
    innovations: "可能的创新点是：",
    limitations: "需要复核的局限性是：",
    relevanceToUser: "与用户研究主题的关系是：",
  };
  return prefixes[field] || "";
}

function maxConfirmedJudgmentLength(field: keyof ConfirmedKeyInfo) {
  if (field === "academicContribution" || field === "innovations") return 138;
  if (field === "mainFindings" || field === "mainArguments" || field === "secondaryArguments") return 140;
  if (field === "researchGaps" || field === "futureDirections" || field === "limitations") return 138;
  return 140;
}

function cleanAcademicJudgmentCore(value: string, field: keyof ConfirmedKeyInfo) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^[（(]?[一二三四五六七八九十\d]+[）)、.．]\s*/g, "")
    .replace(/^[①②③④⑤⑥⑦⑧⑨]\s*/g, "")
    .replace(/^(结果表明|研究结果表明|研究发现|结果显示|研究显示|本文发现|本文表明|Results?\s+show|We\s+find)[:：,，]?\s*/i, "")
    .replace(/^(本文的边际贡献如下|本文可能的边际贡献如下|本文的创新性体现在|本文创新点如下|边际贡献在于|创新之处在于)[:：,，]?\s*/i, "")
    .replace(/^(本文|本研究|文章|该文|作者|本论文)?的?(边际贡献|学术贡献|主要贡献|创新点|创新性|创新之处|研究贡献).{0,18}(体现在|在于|如下|包括|有|是)[:：,，]?\s*/i, "")
    .replace(/\[[0-9,，\s-]+\]/g, "")
    .replace(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g, "")
    .trim();

  if (!text) return "";
  if (field === "academicContribution" || field === "innovations") return extractContributionCore(text);
  if (field === "mainFindings") return extractBestClause(text, /(促进|抑制|提高|降低|增加|减少|影响|显著|改善|削弱|增强|有助|不利|导致|推动|制约)/);
  if (field === "mainArguments") return extractBestClause(text, /(认为|主张|强调|指出|提出|解释|机制|关系|作用|需要|应当|表明)/);
  if (field === "secondaryArguments") return extractBestClause(text, /(机制|路径|异质性|调节|中介|补充|次要|进一步|同时|此外)/);
  if (field === "researchGaps") return extractBestClause(text, /(不足|缺乏|尚未|较少|空白|有待|未能|不足以|underexplored|gap|lack)/i);
  if (field === "futureDirections") return extractBestClause(text, /(未来|后续|进一步|继续|建议|需要|可从|应当|可以|future|further|recommend|next)/i);
  if (field === "limitations") return extractBestClause(text, /(样本|数据|方法|模型|变量|测度|内生|外推|限制|局限|未能|不足|代表性|偏误|limited|limitation)/i);
  if (field === "researchHypotheses") return extractBestClause(text, /(假设|预期|可能|倾向|影响|关系|促进|抑制|hypothes|expect|predict)/i);
  return extractBestClause(text, /[\u4e00-\u9fffA-Za-z]/);
}

function extractContributionCore(text: string) {
  const normalized = text
    .replace(/^[（(]?[一二三四五六七八九十\d]+[）)、.．]\s*/g, "")
    .replace(/[①②③④⑤⑥⑦⑧⑨]/g, "。")
    .replace(/(一是|二是|三是|第一|第二|第三|其一|其二|其三)[:：,，]*/g, "。")
    .trim();
  return extractBestClause(normalized, /(贡献|创新|边际|拓展|弥补|补充|首次|新视角|新框架|新方法|识别|检验|构建|引入|纳入)/);
}

function extractBestClause(text: string, preferredPattern: RegExp) {
  const clauses = text
    .split(/(?<=[。！？；;])|(?=（?\d+[）)、.．])|(?=[①②③④⑤⑥⑦⑧⑨])/)
    .map((item) =>
      item
        .replace(/^[①②③④⑤⑥⑦⑧⑨]\s*/g, "")
        .replace(/^[（(]?[一二三四五六七八九十\d]+[）)、.．]\s*/g, "")
        .replace(/^[。！？；;，,\s]+|[。！？；;，,\s]+$/g, "")
        .trim(),
    )
    .filter((item) => item.length >= 8 && !looksLikeInvalidConfirmedKeyInfo(item) && !looksLikeAcknowledgementOrCreditConfirmed(item));
  const preferred = clauses.find((item) => preferredPattern.test(item));
  return preferred || clauses[0] || text;
}

function synthesizeConfirmedAcademicJudgment(field: keyof ConfirmedKeyInfo, value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return "";
  const topic = inferAcademicTopic(text);
  const englishJudgment = synthesizeConfirmedEnglishJudgment(field, text, topic);
  if (englishJudgment) return englishJudgment;
  if (field === "academicContribution" || field === "innovations") {
    if (/双重差分|DID|准自然实验|外生冲击|试点|政策冲击|工具变量/.test(text)) {
      return `${academicPrefixForConfirmedField(field)}以${topic}为对象，借助政策冲击或计量识别方法，为相关因果关系提供更可检验的经验证据。`;
    }
    if (/共同富裕|收入差距|收入不平等|农民增收|要素配置/.test(text)) {
      return `${academicPrefixForConfirmedField(field)}把农民增收、收入差距与要素配置放入同一分析框架，拓展了共同富裕视角下的农村收入研究。`;
    }
    if (/人工智能|AI|智慧农业|数智|智能装备/.test(text)) {
      return `${academicPrefixForConfirmedField(field)}从机制与应用场景解释人工智能如何赋能农业高质量发展，补充了智慧农业研究的微观机制线索。`;
    }
    if (/农业社会化服务|社会化服务/.test(text)) {
      return `${academicPrefixForConfirmedField(field)}把农业社会化服务与农户经营绩效联系起来，解释服务供给影响农业效率和收入改善的机制。`;
    }
    if (/农业技术推广|extension|推广体系/.test(text)) {
      return `${academicPrefixForConfirmedField(field)}从公共品供给、农户信息需求和激励机制解释农业技术推广体系的运行困境。`;
    }
    if (/公共品属性|农户信息需求|组织治理|政治经济约束|问责机制/.test(text)) {
      return `${academicPrefixForConfirmedField(field)}把农户信息需求、公共品属性、组织治理和政治经济约束放入同一框架，为比较农业推广模式提供概念工具。`;
    }
    if (/农民合作社|合作社|数智化|网络嵌入/.test(text)) {
      return `${academicPrefixForConfirmedField(field)}以网络嵌入解释农民合作社数智化转型的主体协同、资源获取和利益重构机制。`;
    }
    if (/风险|共担风险|风险偏好/.test(text)) {
      return `${academicPrefixForConfirmedField(field)}把风险偏好、共担风险与农户决策纳入同一框架，为解释农户风险行为提供了经验证据。`;
    }
    if (/气候变化|绿色全要素生产率|GTFP|green total factor/.test(text)) {
      return `${academicPrefixForConfirmedField(field)}将气候变化冲击与农业绿色全要素生产率联系起来，识别其影响方向、区域差异和潜在机制。`;
    }
  }

  if (field === "mainFindings" && /(显著|促进|抑制|提高|降低|影响|改善|削弱|增强)/.test(text)) {
    return `${academicPrefixForConfirmedField(field)}${trimConfirmedJudgment(removeRawLead(text), 120)}`;
  }
  if (field === "mainArguments" && /(认为|强调|主张|指出|机制|关系|作用|应当|需要)/.test(text)) {
    return `${academicPrefixForConfirmedField(field)}${trimConfirmedJudgment(removeRawLead(text), 126)}`;
  }
  if (field === "secondaryArguments" && /climate change|green total factor|gtfp|output|input|structure|气候变化|绿色全要素生产率|产出|投入|结构/i.test(text)) {
    return `${academicPrefixForConfirmedField(field)}气候变化可能通过农业产出、要素投入和产业结构调整影响绿色全要素生产率。`;
  }
  if (field === "researchGaps" && /(不足|缺乏|尚未|较少|空白|有待|未能)/.test(text)) {
    return `${academicPrefixForConfirmedField(field)}${trimConfirmedJudgment(removeRawLead(text), 126)}`;
  }
  if (field === "futureDirections" && /(未来|后续|进一步|继续|建议|需要|可从|应当)/.test(text)) {
    return `${academicPrefixForConfirmedField(field)}${trimConfirmedJudgment(removeRawLead(text), 126)}`;
  }
  if (field === "limitations" && /(样本|数据|方法|模型|变量|测度|内生|外推|限制|局限|未能|不足)/.test(text)) {
    return `${academicPrefixForConfirmedField(field)}${trimConfirmedJudgment(removeRawLead(text), 126)}`;
  }
  return "";
}

function synthesizeConfirmedEnglishJudgment(field: keyof ConfirmedKeyInfo, text: string, topic: string) {
  if (!/[A-Za-z]/.test(text)) return "";
  const lower = text.toLowerCase();
  const prefix = academicPrefixForConfirmedField(field);

  if (field === "mainArguments") {
    if (/farmers'? demand for information|public goods character|organizational and political attributes|performance of extension systems|conceptual framework/i.test(text)) {
      return `${prefix}农业推广绩效不只取决于技术供给，还取决于农户信息需求、公共品属性、组织激励和政治经济约束之间是否匹配。`;
    }
    if (/goals? of agricultural extension|transferring information|global knowledge base|local research to farmers/i.test(text)) {
      return `${prefix}农业推广的核心功能是把全球知识与本地研究转化为农户可用的决策信息。`;
    }
    if (/climate change|green total factor productivity|gtfp/i.test(text)) {
      return `${prefix}气候变化会通过生产环境、资源配置和技术适应过程影响农业绿色全要素生产率。`;
    }
  }

  if (field === "mainFindings") {
    if (/efficiency gains|locally decentralized delivery systems|incentive structures|private provision|publicly funded/i.test(text)) {
      return `${prefix}地方分权供给和合理激励结构有助于提高农业推广效率，但贫困地区的推广服务仍需要公共资金支持。`;
    }
    if (/reduced|increase|decrease|improve|promote|inhibit|significant|results?\s+show/i.test(lower) && /method|model|effect|impact|productivity|income|performance|extension/i.test(lower)) {
      return `${prefix}围绕${topic}，文章发现关键方法、政策或技术条件会改变研究对象的绩效表现，具体方向需回到结果段核对。`;
    }
  }

  if (field === "secondaryArguments") {
    if (/climate change|green total factor productivity|gtfp|output|input|structure/i.test(text)) {
      return `${prefix}气候变化可能通过农业产出、要素投入和产业结构调整影响绿色全要素生产率。`;
    }
    if (/decentralized delivery|incentive structures|private provision|publicly funded/i.test(text)) {
      return `${prefix}推广服务的组织形式、资金来源和激励结构会影响服务效率与覆盖范围。`;
    }
    if (/educating them|better decisions|clarify their own goals|possibilities/i.test(text)) {
      return `${prefix}推广服务通过改善农户信息获取和决策能力，间接影响技术采纳与生产选择。`;
    }
  }

  if (field === "researchGaps" && /gap|underexplored|little is known|few studies|lack of|insufficient|not yet/i.test(lower)) {
    return `${prefix}围绕${topic}，既有研究仍存在解释不足，需要进一步补充机制识别、样本比较或长期效果证据。`;
  }

  if (field === "futureDirections" && /future research|further research|should|recommend|next step|potential directions/i.test(lower)) {
    return `${prefix}围绕${topic}，后续可以继续补充更可验证的数据、机制检验和异质性比较。`;
  }

  if ((field === "academicContribution" || field === "innovations") && hasExplicitConfirmedInnovation(text)) {
    if (/conceptual framework|new framework|novel approach|contributes?|extend(?:s|ing)? the literature/i.test(text)) {
      return `${prefix}文章尝试构建解释${topic}的分析框架，为后续比较机制、方法或政策效果提供概念工具。`;
    }
  }

  if (field === "limitations" && hasExplicitConfirmedLimitation(text)) {
    return `${prefix}围绕${topic}，文章自身的样本、数据、方法或外推边界仍需要在后续研究中进一步检验。`;
  }

  return "";
}

function inferAcademicTopic(text: string) {
  if (/数字乡村/.test(text)) return "数字乡村建设";
  if (/数字农业|智慧农业|数智/.test(text)) return "数字农业转型";
  if (/农民增收|农民收入/.test(text)) return "农民增收";
  if (/农业社会化服务/.test(text)) return "农业社会化服务";
  if (/农业技术推广|推广体系/.test(text)) return "农业技术推广体系";
  if (/气候变化|绿色全要素生产率|GTFP|green total factor/i.test(text)) return "农业绿色发展";
  return "研究问题";
}

function removeRawLead(text: string) {
  return text
    .replace(/^(本文|本研究|文章|该文|作者|研究结果|结果|实证结果|研究发现)(认为|指出|表明|发现|显示|证明|验证)?[:：,，]?\s*/i, "")
    .replace(/^(本文|本研究|文章|该文|作者|本论文)?的?(边际贡献|学术贡献|主要贡献|创新点|创新性|创新之处|研究贡献).{0,18}(体现在|在于|如下|包括|有|是)[:：,，]?\s*/i, "")
    .replace(/^(通过|基于|采用|利用)\s*/i, "")
    .trim();
}

function shortenAcademicJudgmentCore(value: string, field: keyof ConfirmedKeyInfo) {
  const withoutLead = removeRawLead(value);
  const maxCore = Math.max(80, maxConfirmedJudgmentLength(field) - academicPrefixForConfirmedField(field).length - 2);
  return trimConfirmedJudgment(withoutLead, maxCore);
}

function trimConfirmedJudgment(value: string, maxLength: number) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .replace(/[。；;，,\s…]+$/g, "")
    .trim();
  const withoutDanglingTail = text.replace(/(以及|并且|同时|与|和|及|或|对|为|在|的)$/g, "");
  if (withoutDanglingTail !== text) return `${withoutDanglingTail.replace(/[，,、；;：:\s]+$/g, "")}。`;
  if (text.length <= maxLength) {
    if (!/[。！？.!?]$/.test(text) && text.length > 80) {
      const cutAt = Math.max(text.lastIndexOf("，"), text.lastIndexOf(","), text.lastIndexOf("；"), text.lastIndexOf(";"));
      if (cutAt >= 45) return `${text.slice(0, cutAt).replace(/[，,、；;：:\s]+$/g, "")}。`;
    }
    return text;
  }
  const sentence = text.split(/[。！？；;]/).find((item) => item.trim().length >= 8 && item.trim().length <= maxLength);
  if (sentence) return sentence.trim();
  const head = text.slice(0, Math.max(40, maxLength - 1));
  const cutAt = Math.max(head.lastIndexOf("，"), head.lastIndexOf(","), head.lastIndexOf("；"), head.lastIndexOf(";"));
  const closed = cutAt >= 45 ? head.slice(0, cutAt) : head;
  return `${closed.replace(/[，,、；;：:\s]+$/g, "").replace(/(以及|并且|同时|与|和|及|或|对|为|在|的)$/g, "")}。`;
}

function rejectedConfirmedKeyInfoReason(field: keyof ConfirmedKeyInfo, value: string) {
  if (looksLikeInvalidConfirmedKeyInfo(value)) return "内容像致谢、参考文献碎片、元数据、乱码或占位文本，未写入正式字段。";
  if (looksLikeUnusableConfirmedJudgment(field, value)) return "内容更像原文片段、方法/目的描述或未翻译摘句，未形成可用于综述的学术判断。";
  if ((field === "academicContribution" || field === "innovations") && !hasExplicitConfirmedInnovation(value)) {
    return "没有看到作者明确表述的贡献、创新、拓展或新视角，系统不会把普通背景句包装成创新点。";
  }
  if (field === "limitations" && !hasExplicitConfirmedLimitation(value)) {
    return "没有看到作者对本研究样本、数据、方法、变量或外推边界的自我限定，系统不会替作者编造局限性。";
  }
  return "没有通过质量门，建议回到阅读页补充原文证据后再确认。";
}

function looksLikeUnusableConfirmedJudgment(field: keyof ConfirmedKeyInfo, text: string) {
  const core = stripConfirmedJudgmentPrefix(text);
  if (!core) return false;
  if (["mainFindings", "mainArguments", "secondaryArguments", "researchHypotheses", "researchGaps", "futureDirections", "academicContribution", "innovations", "limitations"].includes(field)) {
    if (/^[（(]?\d{4}[）)]?[,，、;；)]/.test(core)) return true;
    if (/^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}[）)]?[,，、;；)]/.test(core)) return true;
    if (looksLikeInlineCitationNoise(core)) return true;
    const citationCount = (core.match(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g) || []).length;
    if (citationCount >= 2 && core.length < 260) return true;
    if (/^(摘要|关键词|Abstract|Keywords|本文旨在|本文采用|本文通过|This paper|This study)\b/i.test(core)) return true;
    if (/^(结果表明|研究结果表明|研究发现|结果显示|研究显示|Results?\s+show|We\s+find)/i.test(core) && core.length > 90) return true;
    if (/问卷设计|数据收集|调查实施|作者贡献|通讯作者|中图分类号|文献标识码|参考文献|References|DOI|CNKI/i.test(core)) return true;
    if (looksLikeFormulaOrTableFragment(core)) return true;
    if (looksLikePolicyBackgroundFragment(core)) return true;
    if (looksLikeScrambledAcademicFragment(core)) return true;
    if (looksLikeUntranslatedEnglishExcerpt(core)) return true;
  }
  if (field === "researchGaps" && !/(研究空白|研究不足|不足|缺乏|缺少|尚未|未能|有待|较少|gap|underexplored|lack|limitation|shortage)/i.test(core)) return true;
  if (field === "futureDirections" && !/(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next|should)/i.test(core)) return true;
  if (field === "researchHypotheses" && !/(假设|理论预期|预期|H\d|hypothes|expect|predict)/i.test(core)) return true;
  return false;
}

function looksLikeUntranslatedEnglishExcerpt(value: string) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  const chinese = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  if (letters <= 80 || letters <= chinese * 2) return false;
  if (/ag ricultural|pr ovision|la rgely|coun tries|serv ices|deli very systems|World Bank Research Observer|effectiveness of delivering in|income transition matrix|regional trade cost|agricultural servitization|green total factor produc tivity/i.test(text)) return true;
  return /^(By constructing|Thus|Although|However|Finally|Section|The proposed method|The mechanism test|This paper|This study|Results?\s+show|The paper)/i.test(text);
}

function stripConfirmedJudgmentPrefix(value: string) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(
      /^(本文的可靠结论可(?:先)?概括为|作者的核心观点可(?:先)?概括为|可作为次要观点或机制线索的是|可记录的研究假设或理论预期是|可能的学术贡献是|可记录的研究空白是|后续可发展方向是|可能的创新点是|需要复核的局限性是|与用户研究主题的关系是)[:：]?\s*/i,
      "",
    )
    .replace(/^(AI\s*)?(概括出的)?学术判断[:：]\s*/i, "")
    .trim();
}

function looksLikeInvalidConfirmedKeyInfo(text: string) {
  if (isLikelyMojibake(text)) return true;
  if (/^(Part|Section)\s+\d+\s+(describes|presents|introduces|reports|is\b)/i.test(text)) return true;
  if (/^Literature gaps\b|Thus far,\s+the research findings have concentrated/i.test(text)) return true;
  if (/锟|鑷|鎰|闂|绯|鐮|涓|鍏|鍙|瀛|浣|骞|鏈|熷|瑙|栫|灞|闄|缁|€|鈥/.test(text)) return true;
  if (/^(致谢|感谢|鸣谢|Acknowledg(e)?ments?\b)/i.test(text)) return true;
  if (/感谢[^。！？]{0,220}(问卷|访谈|数据|收集|帮助|贡献|协助|支持|资助|项目)/.test(text)) return true;
  if (/^(的|与|和|及|、|”|")/.test(text)) return true;
  if (/^[（(]?\d{4}[）)]?[,，、;；)]/.test(text)) return true;
  if (/^[),，。；;、]\s*/.test(text)) return true;
  if (/^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}[）)]?[,，、;；)]/.test(text)) return true;
  if (/《[^》]{4,}》[^。]{0,40}(中国农村经济|农业经济|管理世界|经济研究|第\s*\d+\s*期)/.test(text)) return true;
  if (looksLikeInlineCitationNoise(text)) return true;
  const citationCount = (text.match(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g) || []).length;
  return citationCount >= 2 && text.length < 260;
}

function looksLikeInlineCitationNoise(text: string) {
  if (/(Kahneman|Cardenas|BF\s+NESE|Ban,\s*假设|根\s*\d{4}|根\d{4})/i.test(text)) return true;
  if (/[A-Z][A-Za-z-]+,\s*(假设|研究|认为|指出|发现)/.test(text)) return true;
  if (/[；;]\s*[A-Z]{2,}\s+[A-Z]{2,}/.test(text)) return true;
  if (/\d{4}[)）]?[;；]\s*[A-Z]/.test(text)) return true;
  if (/[“”"]种风险|(?:黄球|白球|抽球|农民选择|元\s*\/\s*\d+\s*元)/.test(text)) return true;
  return false;
}

function looksLikeFormulaOrTableFragment(text: string) {
  return /公式如下|Mt\s*0|Dt\+?1|Xt\+?1|Yt\+?1|[A-Za-z]\w*\s*[=<>]\s*|[A-Z][a-z]?\s*\([^)]+\)\s*\/|表\s*\d|图\s*\d/i.test(text);
}

function looksLikePolicyBackgroundFragment(text: string) {
  return /^\d{4}年[,，]?《?(中共中央|国务院|中央一号文件|中共中央国务院|农业农村部)/.test(text) || /(文件|意见|规划|通知).{0,30}(强调|指出|提出|要求).{0,80}(重要性|部署|工作)/.test(text);
}

function looksLikeScrambledAcademicFragment(text: string) {
  return /数字能够充分认识|数字生化政务|态、数字治理|风有助于|险,越|身体力行的积极和风险|科课程体系|主要瓶颈,这一情况|Part\s+\d+\s+(describes|presents|introduces)|Thus far,\s+the research findings have concentrated|Literature gaps/i.test(text);
}

function hasExplicitConfirmedInnovation(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (!value || looksLikeInvalidConfirmedKeyInfo(value)) return false;
  if (looksLikeAcknowledgementOrCreditConfirmed(value)) return false;
  if (looksLikeSectionSummaryInsteadOfContributionConfirmed(value)) return false;
  if (looksLikePolicyHistoryInsteadOfContributionConfirmed(value)) return false;
  if (looksLikeIncompleteContributionLeadConfirmed(value)) return false;
  if (looksLikeContextlessContributionSnippetConfirmed(value)) return false;
  if (looksLikeResearchGapInsteadOfContributionConfirmed(value)) return false;
  if (looksLikeBrokenContributionSnippetConfirmed(value)) return false;
  const explicitContribution =
    /(本文|本研究|文章|该文|本论文|作者).{0,48}(创新|贡献|边际|拓展|弥补|补充|首次|新视角|新框架|新方法|识别|检验|提出|构建)/i.test(value) ||
    /(学术贡献|边际贡献|主要贡献|理论贡献|方法贡献|创新点|研究贡献|可能的学术贡献|可能的创新点)/.test(value) ||
    /(首次(提出|构建|识别|检验|使用|引入)?|弥补.{0,28}(空白|不足)|拓展.{0,28}(理论|文献|研究|框架|方法)|新视角|新框架|新方法)/.test(value) ||
    /(novelty|contribution of this paper|this paper contributes?|we contribute|our contribution|the contribution|first to|extend(?:s|ing)? the literature|novel approach|new framework)/i.test(value);
  return explicitContribution && !/(感谢|致谢|鸣谢|作者贡献|author contributions?|funding|acknowledg(e)?ments?)/i.test(value);
}

function hasExplicitConfirmedLimitation(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (!value || looksLikeInvalidConfirmedKeyInfo(value)) return false;
  if (/^(本文|本研究|文章|该文|this paper|this study|the study)\s*(旨在|聚焦|探讨|分析|采用|构建|梳理|定义|以|uses?|aims?|examines?|analyzes?)/i.test(value)) return false;
  if (looksLikeAcknowledgementOrCreditConfirmed(value)) return false;
  if (looksLikeNonLimitationForLimitationFieldConfirmed(value)) return false;
  if (looksLikeLiteratureGapInsteadOfConfirmedLimitation(value)) return false;
  if (looksLikeGeneralProblemInsteadOfConfirmedLimitation(value)) return false;
  if (looksLikeGapOrFutureInsteadOfConfirmedLimitation(value)) return false;
  const limitationSignal = /(不足|局限|限制|未能|未纳入|尚未|无法|偏误|样本量|样本不足|数据不足|数据限制|方法不足|测度误差|内生性|外推|代表性|有待进一步|未来研究|后续研究|进一步研究|limitation|limited|future research|further research|sample size|data limitation|measurement error|endogeneity|external validity)/i.test(value);
  if (!limitationSignal) return false;
  const ownStudyAnchor = /(本文|本研究|本篇|本论文|该研究|本调查|作者|样本|数据|模型|方法|变量|测度|识别|问卷|访谈|实验|案例|we|our study|this study|this paper|sample|data|model|method|measurement|identification|survey|experiment)/i.test(value);
  if (!ownStudyAnchor) return false;
  if (/(已有研究|现有研究|相关研究|前人研究|学术界|文献|国内外研究|previous studies|literature)/i.test(value) && !/(本文|本研究|本篇|本论文|this study|our study|this paper)/i.test(value)) return false;
  return true;
}

function looksLikeAcknowledgementOrCreditConfirmed(text: string) {
  return /感谢|致谢|鸣谢|问卷设计|数据收集|补充调查|调查实施|作者贡献|通讯作者|基金项目|项目资助|CCAP|气候变化调查|协助|帮助|Acknowledg|author contribution|funding/i.test(text);
}

function looksLikeSectionSummaryInsteadOfContributionConfirmed(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (/^(摘要|引言|文献综述|方法|结果|结论|讨论|Section|Chapter)\b/i.test(value)) return true;
  if (/(梳理|介绍|回顾|综述|概述|说明).{0,28}(文献|研究|背景|理论|方法)/.test(value) && !/(创新|贡献|首次|拓展|补充|新视角|新方法|新框架|识别|检验)/.test(value)) return true;
  return /^(This section|Section\s+["“]?[^"”]+["”]?\s+(surveys|reviews|introduces|concludes)|Finally,\s*Section)/i.test(value);
}

function looksLikePolicyHistoryInsteadOfContributionConfirmed(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (/^\s*[-–—]?\s*\d+/.test(value) && /(中共中央|国务院|中央|文件|通知|意见|规划|阶段|首次在中央层面|政策|一号文件)/.test(value)) return true;
  if (/(中共中央|国务院|中央|文件|通知|意见|规划|一号文件|政策演化|深化阶段).{0,120}(首次|提出|明确|要求|部署)/.test(value) && !/(本文|本研究|该文|文章|作者|边际贡献|学术贡献|研究贡献)/.test(value)) return true;
  return /首次在中央层面明确|党的十八届三中全会至今|中发〔\d{4}〕/.test(value);
}

function looksLikeIncompleteContributionLeadConfirmed(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  return (
    /^(相较于已有文献,?)?(基于上述分析,?)?(本文的|本文可能的|本文)?(边际贡献|学术贡献|主要贡献|创新点|创新性).{0,14}(主要)?(体现在|如下|包括|有)(以下)?(两|三|几|\d)?(个|点|方面)?[：:。.]?$/.test(value) ||
    /^(的)?(边际贡献|学术贡献|主要贡献|创新点|创新性).{0,18}(体现在|如下|包括|有)(以下)?(两|三|几|\d)?(个|点|方面)?[：:。.]?$/.test(value) ||
    /将在(三个|两个|几|以下).{0,12}(方面)?作出边际贡献[。.]?$/.test(value)
  );
}

function looksLikeContextlessContributionSnippetConfirmed(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (/^(这些|这一|这在|上述|该举措|上述举措|基于以上分析可以发现)/.test(value)) return true;
  const hasChineseContribution = /(创新|贡献|边际|弥补|拓展|补充|新视角|新框架|新方法|首次)/.test(value);
  if (!hasChineseContribution) return false;
  if (/(本文|本研究|本篇|本论文|该文|文章|作者|边际贡献|学术贡献|研究贡献|创新点|首次提出|首次构建|首次检验|首次识别|一是|二是|三是|第一|第二|第三)/.test(value)) return false;
  return !/(contribution|novel|we contribute|this paper contributes)/i.test(value);
}

function looksLikeResearchGapInsteadOfContributionConfirmed(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  return /^(综上|已有研究|现有研究|相关研究|学界|学术界|国内外研究)/.test(value) && /(不足|局限|有待|缺乏|较少|拓展空间|研究空白)/.test(value);
}

function looksLikeBrokenContributionSnippetConfirmed(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (/探创新的过程|国内学术界首次\s*$|首次\s*$/.test(value)) return true;
  if (/^本文将力求回答以下问题/.test(value) && value.length > 160) return true;
  return false;
}

function looksLikeNonLimitationForLimitationFieldConfirmed(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (/(边际贡献|学术贡献|创新点|贡献主要|作出.*贡献)/.test(value)) return true;
  if (/^[①②③④⑤\s]*(为解决内生性问题|本文将首先|本文针对现有文献不足主要回答|本文限制类区县数据|限制类区县数据|限制性数据机房)/.test(value)) return true;
  if (/当然,?本文的分析还存在一定局限性,?有待于进一步完善和拓展[。.]?$/.test(value)) return true;
  if (/^(二是|一是|首先|其次|再次)?(现有研究|已有研究|学界|学术界|相关研究|国内外研究)/.test(value)) return true;
  if (/综上所述,?(学界|已有研究|现有研究|相关研究).{0,120}(存在以下局限|阶段性成果|部分学者)$/.test(value)) return true;
  if (/(现有文献|已有研究|学界|学术界|相关研究|部分学者).{0,80}(不足|局限|有待|缺乏|回答以下|研究虽)/.test(value) && !/(本文|本研究|本篇|本论文).{0,50}(样本|数据|方法|模型|变量|测度|识别|外推|局限|限制|不足)/.test(value)) return true;
  return false;
}

function looksLikeLiteratureGapInsteadOfConfirmedLimitation(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (!/(研究不足|研究还|研究仍|缺乏|较少|尚未|学术界|已有研究|相关研究|文献|国内外研究|大量研究|little is known|few studies|lack of research)/i.test(value)) return false;
  if (/(本文|本研究|本篇|本论文|作者|样本|数据|方法|模型|变量|调查|实验|未来研究|后续研究|进一步研究).{0,40}(不足|局限|限制|未能|未纳入|有待|future|limitation)/i.test(value)) return false;
  return /(已有研究|相关研究|学术界|文献|国内外研究|大量研究|前人研究|现有研究|previous studies|literature)/i.test(value);
}

function looksLikeGeneralProblemInsteadOfConfirmedLimitation(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (/(存在|面临|制约|问题|挑战|瓶颈|不足)/.test(value) && !/(本文|本研究|本篇|本文未能|本研究未能|样本|数据|方法|模型|变量|测度|识别|未来研究|后续研究|局限|限制)/.test(value)) return true;
  return /^(当前|近年来|已有研究|现有研究|相关研究|学术界|国内外研究).{0,120}(不足|缺乏|较少|尚未|未能|局限)/.test(value) && !/(本文|本研究|本篇|作者|样本|数据|方法|模型|变量|未来研究|后续研究)/.test(value);
}

function looksLikeGapOrFutureInsteadOfConfirmedLimitation(text: string) {
  const value = stripConfirmedJudgmentPrefix(text);
  if (!/(有待进一步|仍有待|需要进一步|未来研究|后续研究|进一步研究|进一步深化|进一步厘清|进一步检验|further research|future research)/i.test(value)) return false;
  if (/(本文|本研究|本篇|本论文|作者|样本|数据|方法|模型|变量|测度|识别|调查|实验).{0,60}(不足|局限|限制|未能|未纳入|有待|未来研究|后续研究|进一步研究|future|limitation)/i.test(value)) return false;
  return true;
}

async function syncConfirmedKeyInfoToKnowledgeNetwork(input: {
  userId: string;
  workspaceId: string | null;
  paperId: string;
  paperTitle: string;
  keyInfo: ConfirmedKeyInfo;
}) {
  const candidates = buildKnowledgeCandidates(input.keyInfo, input.paperTitle);
  const nodes: Array<{ id: string; title: string; type: string; status: string }> = [];
  let edgesCreated = 0;

  for (const candidate of candidates) {
    const node = await upsertKnowledgeNodeFromConfirmedKeyInfo(input.userId, input.workspaceId, candidate);
    await prisma.paperKnowledgeNode.upsert({
      where: { paperId_nodeId: { paperId: input.paperId, nodeId: node.id } },
      update: { relationType: "supports", note: candidate.reason },
      create: { paperId: input.paperId, nodeId: node.id, relationType: "supports", note: candidate.reason },
    });
    const refreshed = await refreshKnowledgeNodeCounts(node.id);
    nodes.push({ id: refreshed.id, title: refreshed.title, type: refreshed.type, status: refreshed.status });
  }

  const topicNodes = nodes.filter((node) => node.type === "topic" || node.type === "subtopic");
  const sourceNodes = topicNodes.length ? topicNodes : nodes.slice(0, 1);
  for (const source of sourceNodes) {
    for (const target of nodes) {
      if (source.id === target.id) continue;
      const relationType = relationTypeForNode(target.type);
      const existing = await prisma.knowledgeEdge.findFirst({
        where: { sourceNodeId: source.id, targetNodeId: target.id, relationType },
      });
      if (existing) continue;
      await prisma.knowledgeEdge.create({
        data: {
          sourceNodeId: source.id,
          targetNodeId: target.id,
          relationType,
          description: "由已确认关键字段自动建立，便于后续检查主题、理论、方法和变量之间的关系。",
        },
      });
      edgesCreated += 1;
    }
  }

  return { nodes, edgesCreated };
}

async function upsertKnowledgeNodeFromConfirmedKeyInfo(userId: string, workspaceId: string | null, candidate: KnowledgeCandidate) {
  const existing = await prisma.knowledgeNode.findFirst({ where: { userId, type: candidate.type, title: candidate.title } });
  if (existing) {
    return prisma.knowledgeNode.update({
      where: { id: existing.id },
      data: {
        workspaceId: existing.workspaceId ?? workspaceId,
        description: existing.description || candidate.reason,
        aiSuggested: existing.aiSuggested || true,
        confirmedByUser: true,
        status: existing.status === "frequent" || existing.status === "completed" ? existing.status : "appeared",
        lastLitAt: new Date(),
      },
    });
  }

  return prisma.knowledgeNode.create({
    data: {
      userId,
      workspaceId,
      title: candidate.title,
      type: candidate.type,
      description: candidate.reason,
      status: "appeared",
      aiSuggested: true,
      confirmedByUser: true,
      lastLitAt: new Date(),
    },
  });
}

async function refreshKnowledgeNodeCounts(nodeId: string) {
  const [paperCount, evidenceCount, node] = await Promise.all([
    prisma.paperKnowledgeNode.count({ where: { nodeId } }),
    prisma.excerptKnowledgeNode.count({ where: { nodeId } }),
    prisma.knowledgeNode.findUniqueOrThrow({ where: { id: nodeId } }),
  ]);
  const status = node.confirmedByUser
    ? evidenceCount > 0 && paperCount > 0 && node.writingUse
      ? "completed"
      : paperCount >= 3
        ? "frequent"
        : paperCount > 0
          ? "appeared"
          : "draft"
    : node.status;

  return prisma.knowledgeNode.update({
    where: { id: nodeId },
    data: { paperCount, evidenceCount, status, lastLitAt: new Date() },
  });
}

function buildKnowledgeCandidates(keyInfo: ConfirmedKeyInfo, paperTitle: string) {
  const raw: KnowledgeCandidate[] = [
    ...candidateValues(keyInfo.researchTopic, "topic", "来自已确认的研究主题。", 0.92),
    ...candidateValues(keyInfo.researchObject, "concept", "来自已确认的研究对象。", 0.76),
    ...candidateValues(keyInfo.dataSources, "data", "来自已确认的数据来源。", 0.78),
    ...candidateValues(keyInfo.researchMethods, "method", "来自已确认的研究方法。", 0.9),
    ...candidateValues(keyInfo.theoreticalBases, "theory", "来自已确认的理论基础。", 0.9),
    ...candidateValues(keyInfo.coreVariables, "variable", "来自已确认的核心变量。", 0.86),
    ...candidateValues(shortFindingTitle(keyInfo.researchHypotheses), "finding", "来自已确认的研究假设。", 0.72, 2),
    ...candidateValues(shortFindingTitle(keyInfo.mainArguments), "finding", "来自已确认的主要观点。", 0.8, 2),
    ...candidateValues(shortFindingTitle(keyInfo.secondaryArguments), "finding", "来自已确认的次要观点。", 0.68, 2),
    ...candidateValues(shortFindingTitle(keyInfo.mainFindings), "finding", "来自已确认的主要结论。", 0.74, 1),
    ...candidateValues(shortFindingTitle(keyInfo.academicContribution), "finding", "来自已确认的学术贡献。", 0.7, 1),
    ...candidateValues(shortFindingTitle(keyInfo.researchGaps), "gap", "来自已确认的研究空白。", 0.76, 2),
    ...candidateValues(shortFindingTitle(keyInfo.futureDirections), "gap", "来自已确认的未来发展方向。", 0.7, 2),
  ];
  if (!raw.some((item) => item.type === "topic")) {
    raw.unshift(...candidateValues(paperTitle, "topic", "缺少研究主题时，根据题名形成的主题候选。", 0.58, 1));
  }

  const seen = new Set<string>();
  return raw
    .map((candidate) => canonicalizeKnowledgeCandidate(candidate))
    .filter((candidate): candidate is KnowledgeCandidate => Boolean(candidate && isUsefulKnowledgeNodeTitle(candidate.title, candidate.type)))
    .filter((candidate) => {
      const key = `${candidate.type}:${candidate.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10);
}

function candidateValues(value: string | null, type: string, reason: string, confidence: number, maxItems = 4): KnowledgeCandidate[] {
  return splitConfirmedList(value)
    .slice(0, maxItems)
    .map((title) => ({ title, type, reason, confidence }));
}

function splitConfirmedList(value: string | null) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || /未识别|待确认|文本质量不足/.test(text)) return [];
  const shouldSplit = /[;；、/]|，|,|\band\b/i.test(text) && text.length <= 180;
  const parts = shouldSplit ? text.split(/[;；、/]|，|,|\band\b/gi) : [text];
  return parts.map(cleanKnowledgeTitleCandidate).filter(Boolean);
}

function cleanKnowledgeTitleCandidate(value: string) {
  return value
    .replace(/^(研究主题|理论基础|研究方法|核心变量|数据来源|主要结论)[:：]\s*/i, "")
    .replace(/^(基于|采用|使用|利用)\s*/i, "")
    .replace(/[。；;,.，、\s]+$/g, "")
    .trim();
}

function shortFindingTitle(value: string | null) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^(作者的核心观点可概括为|本文的可靠结论可概括为|可作为次要观点或机制线索的是|可能的学术贡献是|可记录的研究空白是|后续可发展方向是)[:：]\s*/i, "")
    .trim();
  if (!text || text.length > 42) return null;
  return text;
}

function relationTypeForNode(type: string) {
  if (type === "theory") return "uses_theory";
  if (type === "method") return "uses_method";
  if (type === "variable") return "has_variable";
  if (type === "data") return "uses_data";
  if (type === "finding") return "supports_finding";
  return "relates_to";
}

async function createEvidenceSuggestionFromConfirmedKeyInfo(input: {
  userId: string;
  workspaceId: string | null;
  paperId: string;
  keyInfo: ConfirmedKeyInfo;
  source?: ConfirmedEvidenceSource | null;
}) {
  const originalText = cleanConfirmedSourceText(input.source?.sourceText);
  if (!originalText) return 0;

  const existing = await prisma.aiSuggestion.findFirst({
    where: {
      userId: input.userId,
      paperId: input.paperId,
      type: "evidence_claim",
      status: "pending",
      sourceText: originalText,
    },
  });
  if (existing) return 0;

  await prisma.aiSuggestion.create({
    data: {
      userId: input.userId,
      workspaceId: input.workspaceId,
      paperId: input.paperId,
      type: "evidence_claim",
      content: JSON.stringify({
        title: makeEvidenceSuggestionTitle(input.keyInfo),
        topic: input.keyInfo.researchTopic || "待命名主题",
        originalText,
        explanationZh: evidenceSuggestionExplanation(input.keyInfo, input.source?.field),
        writingUse: "文献综述",
        sourceKind: input.source?.label || "已确认关键字段的原文证据",
        credibilityNote: `来源定位：${input.source?.sourceSection || "页码待核"}；置信度 ${Math.round((input.source?.confidence || 0) * 100)}%。用户已确认学术判断，但仍需核对 PDF 页码和完整语境。`,
      }),
      reason: "根据用户确认的关键字段生成证据链候选，等待用户在证据链页确认。",
      sourceText: originalText,
      status: "pending",
    },
  });
  return 1;
}

function selectConfirmedEvidenceSource(keyInfo: KeyInfoWithSources, confirmed: ConfirmedKeyInfo): ConfirmedEvidenceSource | null {
  const preferredFields: Array<keyof ConfirmedKeyInfo> = ["mainArguments", "mainFindings", "researchGaps", "academicContribution", "quotableStatements"];
  for (const field of preferredFields) {
    if (!confirmed[field]) continue;
    const source = keyInfo.sources?.[field];
    const sourceText = cleanConfirmedSourceText(source?.sourceText);
    if (!sourceText) continue;
    if (source?.quality && /缺失|不可用|低|unusable/i.test(source.quality)) continue;
    if (typeof source?.confidence === "number" && source.confidence < 0.5) continue;
    return {
      field,
      label: source?.label || confirmedKeyInfoLabels[field],
      sourceText,
      sourceSection: source?.sourceSection,
      confidence: source?.confidence,
    };
  }
  return null;
}

function cleanConfirmedSourceText(value?: string | null) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length < 24 || text.length > 900) return "";
  if (/未识别|待确认|文本质量不足|需要 OCR|作者简介|基金项目|参考文献|致谢|[�]{2,}/i.test(text)) return "";
  return text;
}

function evidenceSuggestionExplanation(keyInfo: ConfirmedKeyInfo, sourceField?: keyof ConfirmedKeyInfo) {
  if (sourceField === "researchGaps" && keyInfo.researchGaps) return `该原文用于支撑已确认的研究空白判断：${keyInfo.researchGaps}`;
  if (sourceField === "academicContribution" && keyInfo.academicContribution) return `该原文用于支撑已确认的学术贡献判断：${keyInfo.academicContribution}`;
  if (keyInfo.mainArguments) return `该原文用于支撑已确认的核心观点：${keyInfo.mainArguments}`;
  if (keyInfo.mainFindings) return `该原文用于支撑已确认的主要结论：${keyInfo.mainFindings}`;
  return keyInfo.relevanceToUser || "该原文来自已确认关键字段；加入正式证据链前仍需核对语境和页码。";
}

function makeEvidenceSuggestionTitle(keyInfo: ConfirmedKeyInfo) {
  const argument = String(keyInfo.mainArguments || "").replace(/\s+/g, " ").trim();
  if (argument && argument.length <= 60) return argument;
  const finding = String(keyInfo.mainFindings || "").replace(/\s+/g, " ").trim();
  if (finding && finding.length <= 60) return finding;
  return keyInfo.researchTopic ? `${keyInfo.researchTopic}的核心观点` : "待确认核心观点";
}

function buildConfirmMessage(nodeCount: number, edgeCount: number, evidenceSuggestionCount: number) {
  const parts = [`已确认关键字段，并关联 ${nodeCount} 个知识网络节点`];
  if (edgeCount) parts.push(`新增 ${edgeCount} 条节点关系`);
  if (evidenceSuggestionCount) parts.push(`生成 ${evidenceSuggestionCount} 条证据链候选`);
  return `${parts.join("，")}。下一步可去知识网络查看关系，或去证据链确认候选证据。`;
}
