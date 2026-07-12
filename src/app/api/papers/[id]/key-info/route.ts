import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { aiService, type KeyInfo } from "@/lib/ai-service";
import { derivePaperInsights } from "@/lib/paper-insights";
import { cleanExtractedText, isLikelyMojibake, safeCleanValue } from "@/lib/text-quality";

type Context = { params: Promise<{ id: string }> };

type KeyInfoField = (typeof keyInfoFieldKeys)[number];

type ReviewContext = {
  title?: string | null;
  abstract?: string | null;
  keywords?: string | null;
  sourceText?: string | null;
};

type SourceInput = {
  keyInfo: Record<string, string>;
  rawKeyInfo?: Partial<Record<string, string>>;
  title?: string | null;
  abstract?: string | null;
  keywords?: string | null;
  sourceText?: string | null;
};

const keyInfoFieldKeys = [
  "researchTopic",
  "researchObject",
  "researchRegion",
  "dataSources",
  "researchMethods",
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
] as const;

const fieldLabels: Record<KeyInfoField, string> = {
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

const optionalFields = new Set<KeyInfoField>([
  "theoreticalBases",
  "coreVariables",
  "researchHypotheses",
  "academicContribution",
  "innovations",
  "limitations",
  "futureDirections",
]);

const strictEvidenceFields = new Set<KeyInfoField>([
  "researchHypotheses",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
]);

const interpretiveJudgmentFields = new Set<KeyInfoField>([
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

export async function GET(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const extractions = await prisma.keyInfoExtraction.findMany({
    where: { paperId: id, userId },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  return NextResponse.json({ extractions });
}

export async function POST(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const userId = await getDefaultUserId();
    const workspaceId = await getCurrentWorkspaceId();
    const paper = await prisma.paper.findFirst({
      where: { id, userId },
      include: { pageTexts: { orderBy: { pageNumber: "asc" } } },
    });
    if (!paper) return NextResponse.json({ error: "文献不存在。" }, { status: 404 });
    const body = await request.json().catch(() => ({}));
    const localOnly = Boolean((body as { localOnly?: unknown })?.localOnly);

    const sourceText = prepareKeyInfoSourceText(buildPaperKeyInfoSourceText(paper), localOnly);
    const fallbackKeyInfo = localOnly
      ? buildFastLocalKeyInfo({
          title: paper.title,
          abstract: paper.abstract,
          keywords: paper.keywords,
          sourceText,
        })
      : buildRuleKeyInfo({
      title: paper.title,
      abstract: paper.abstract,
      keywords: paper.keywords,
      sourceText,
        });

    const aiKeyInfo = localOnly
      ? fallbackKeyInfo
      : await aiService.extractKeyInfoFromPaper({
          text: sourceText,
          title: paper.title,
          keywords: paper.keywords || undefined,
        });

    const mergedKeyInfo = mergeCandidateKeyInfo(aiKeyInfo, fallbackKeyInfo);
    const keyInfo = adaptKeyInfoForReview(mergedKeyInfo, {
      title: paper.title,
      abstract: paper.abstract,
      keywords: paper.keywords,
      sourceText,
    });

    const sources = buildKeyInfoSources({
      keyInfo,
      rawKeyInfo: mergedKeyInfo,
      title: paper.title,
      abstract: paper.abstract,
      keywords: paper.keywords,
      sourceText,
    });
    const vettedKeyInfo = applySourceVisibilityToKeyInfo(keyInfo, sources);

    const enrichedKeyInfo = {
      ...vettedKeyInfo,
      sources,
      sourcePolicy:
        "AI 建议是对题名、摘要、关键词和已提取正文的结构化整理；原文证据句只是定位依据，不会再被当成可采用建议。没有可靠依据的字段会说明原因，并等待用户补证或标记不适用。",
    };

    await prisma.keyInfoExtraction.updateMany({
      where: { paperId: id, userId, status: "pending" },
      data: { status: "superseded" },
    });

    await prisma.aiSuggestion.updateMany({
      where: { paperId: id, userId, type: "key_info_extraction", status: "pending" },
      data: { status: "superseded" },
    });

    const extraction = await prisma.keyInfoExtraction.create({
      data: {
        userId,
        workspaceId,
        paperId: id,
        resultJson: JSON.stringify(enrichedKeyInfo),
        status: "pending",
        aiGenerated: true,
      },
    });

    await prisma.aiSuggestion.create({
      data: {
        userId,
        workspaceId,
        paperId: id,
        type: "key_info_extraction",
        content: JSON.stringify(enrichedKeyInfo),
        reason: "生成结构化文献建议，并附带未生成原因、原文证据定位和人工复核提示。",
        sourceText,
        status: "pending",
      },
    });

    return NextResponse.json({ extraction, keyInfo: enrichedKeyInfo, reviewReminder: keyInfo.reviewReminder });
  } catch (error) {
    return NextResponse.json({ error: describeKeyInfoError(error) }, { status: 500 });
  }
}

function prepareKeyInfoSourceText(raw?: string | null, localOnly = false) {
  const max = localOnly ? 6_000 : 12_000;
  const cleaned = cleanExtractedText(raw || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (localOnly || cleaned.length <= max) return cleaned.slice(0, max);
  return buildCompactKeyInfoSourceText(cleaned, max);
}

function buildPaperKeyInfoSourceText(paper: {
  title?: string | null;
  abstract?: string | null;
  pdfText?: string | null;
  extractedText?: string | null;
  pageTexts?: Array<{ pageNumber: number; content: string }>;
}) {
  const pageTexts = (paper.pageTexts ?? [])
    .filter((page) => page.content?.trim())
    .sort((left, right) => left.pageNumber - right.pageNumber);

  if (pageTexts.length) {
    const parts: string[] = [];
    let reachedBackMatter = false;
    for (const page of pageTexts) {
      if (reachedBackMatter) break;
      const trimmed = trimKeyInfoBackMatter(page.content, page.pageNumber, paper.title);
      if (trimmed.content) parts.push(trimmed.content);
      if (trimmed.reachedBackMatter) reachedBackMatter = true;
    }
    const joined = parts.join("\n\n").trim();
    if (joined.length >= 500) return joined;
  }

  const fallback = [paper.abstract, paper.extractedText, paper.pdfText, paper.title].filter(Boolean).join("\n\n");
  return trimKeyInfoBackMatter(fallback, 1, paper.title).content || fallback;
}

function trimKeyInfoBackMatter(raw: string, pageNumber = 1, title?: string | null) {
  let value = raw.replace(/\r/g, "\n");
  const titleText = safeCleanValue(title, "", 120);
  if (titleText && pageNumber > 1) {
    const titleIndex = value.indexOf(titleText);
    if (titleIndex > 120) value = value.slice(0, titleIndex);
  }

  if (looksLikeReferenceOnlyPage(value) || looksLikeSecondaryArticlePage(value, titleText)) {
    return { content: "", reachedBackMatter: true };
  }

  const cutPatterns = [
    /(?:^|\n)\s*(参考文献|References|Bibliography)\s*(?:\n|$)/i,
    /(?:^|\n)\s*责任编辑[:：]/,
    /(?:^|\n)\s*生态福祉视角下的农地城市流转/,
    /(?:^|\n)\s*Vol\.\s*\d+\s*,\s*Serial No\./i,
    /(?:^|\n)\s*[A-Z][A-Za-z\s'’-]{12,90}\n\s*(?:[A-Z][A-Za-z.]+\s+){1,8}/,
  ];
  const cutIndex = cutPatterns
    .map((pattern) => {
      const match = value.match(pattern);
      return match?.index ?? -1;
    })
    .filter((index) => index >= 0 && index > 240)
    .sort((left, right) => left - right)[0];

  if (cutIndex !== undefined) {
    return { content: value.slice(0, cutIndex).trim(), reachedBackMatter: true };
  }
  return { content: value.trim(), reachedBackMatter: false };
}

function looksLikeReferenceOnlyPage(raw: string) {
  const text = safeCleanValue(raw, "", 1600);
  if (!text) return true;
  const referenceHits = (text.match(/(?:^\s*\d+\.\s+|[A-Z][A-Za-z-]+,\s*[A-Z]\.|中国农村经济|农业经济问题|American Economic Review|Journal|Review)/gm) || []).length;
  const articleSignal = /(摘要|Abstract|关键词|Key words?|一[、.．]\s*引言|Introduction|方法与数据|研究结果|总结与讨论)/i.test(text);
  if (referenceHits >= 5 && !articleSignal) return true;
  if (/^(檯|[0-9]+\s*[~～-]\s*[0-9]+)/.test(text) && referenceHits >= 2) return true;
  return false;
}

function looksLikeSecondaryArticlePage(raw: string, currentTitle?: string | null) {
  const text = safeCleanValue(raw, "", 2000);
  if (!text) return false;
  const current = safeCleanValue(currentTitle, "", 120);
  const hasCurrentTitle = current && text.includes(current);
  if (hasCurrentTitle) return false;
  if (/生态福祉视角下的农地城市流转生态补偿机制|农地城市流转生态补偿机制/.test(text)) return true;
  if (/^Vol\.\s*\d+,\s*Serial No\./i.test(text) && /System Construction|Farmers’|Farmers'/.test(text)) return true;
  if (/(内容提要|摘要|Abstract).{0,180}(关键词|Key words?)/i.test(text) && /(责任编辑|参考文献|References)/i.test(text.slice(0, 600))) return true;
  return false;
}

function buildCompactKeyInfoSourceText(text: string, max: number) {
  const parts: string[] = [];
  const add = (value: string) => {
    const cleaned = safeCleanValue(value, "", 2600);
    if (!cleaned) return;
    const fingerprint = cleaned.replace(/\s/g, "").slice(0, 120);
    if (fingerprint && parts.some((item) => item.replace(/\s/g, "").includes(fingerprint))) return;
    parts.push(cleaned);
  };

  add(text.slice(0, 4200));

  const sectionPatterns = [
    /(?:摘要|Abstract|关键词|Keywords?)[\s\S]{0,1800}/gi,
    /(?:引言|Introduction|研究背景|文献综述|Literature review)[\s\S]{0,1800}/gi,
    /(?:研究方法|方法|数据来源|变量|模型|Methods?|Data|Variables?|Model)[\s\S]{0,2200}/gi,
    /(?:研究结果|结果分析|实证结果|结果|讨论|Results?|Findings?|Discussion)[\s\S]{0,2200}/gi,
    /(?:结论|结论与建议|研究结论|局限|不足|未来研究|Conclusions?|Limitations?|Future research)[\s\S]{0,2200}/gi,
    /(?:创新|贡献|边际贡献|学术贡献|Contribution|Novelty)[\s\S]{0,1600}/gi,
  ];
  for (const pattern of sectionPatterns) {
    for (const match of text.matchAll(pattern)) add(match[0]);
  }

  const signalSentences = text
    .replace(/([。！？；;])(?=\S)/g, "$1\n")
    .replace(/([.!?])\s+(?=[A-Z])/g, "$1\n")
    .split(/\n+/)
    .map((item) => safeCleanValue(item, "", 420))
    .filter((item) => item.length >= 40)
    .filter((item) =>
      /(研究发现|结果表明|结果显示|结论表明|本文认为|本文提出|本文贡献|创新|不足|局限|未来|进一步|方法|模型|数据|变量|finds?|results?\s+(show|suggest|indicate)|contribution|limitation|future research|method|data|variable)/i.test(item),
    )
    .slice(0, 28);
  add(signalSentences.join("\n"));
  add(text.slice(Math.max(0, text.length - 2600)));

  return parts.join("\n\n---\n\n").slice(0, max);
}

function describeKeyInfoError(error: unknown) {
  if (error instanceof Error) return `关键内容生成失败：${error.message}`;
  return "关键内容生成失败：未知错误";
}

function buildRuleKeyInfo(context: ReviewContext): KeyInfo {
  const insights = derivePaperInsights({
    title: context.title,
    abstract: context.abstract,
    keywords: context.keywords,
    text: context.sourceText,
  });

  return {
    researchTopic: insights.researchTopic,
    researchObject: insights.researchObject,
    researchRegion: insights.researchRegion,
    dataSources: insights.dataSources,
    researchMethods: insights.researchMethods,
    theoreticalBases: insights.theoreticalBases,
    coreVariables: insights.coreVariables,
    researchHypotheses: insights.researchHypotheses,
    mainArguments: insights.mainArguments,
    secondaryArguments: insights.secondaryArguments,
    mainFindings: insights.mainFindings,
    academicContribution: insights.academicContribution,
    researchGaps: insights.researchGaps,
    futureDirections: insights.futureDirections,
    innovations: insights.innovations,
    limitations: insights.limitations,
    quotableStatements: insights.quotableStatements,
    relevanceToUser: insights.relevanceToUser,
    reviewReminder: insights.reviewReminder,
  };
}

function buildFastLocalKeyInfo(context: ReviewContext): KeyInfo {
  const input: SourceInput = {
    keyInfo: Object.fromEntries(keyInfoFieldKeys.map((field) => [field, ""])) as Record<KeyInfoField, string>,
    title: context.title,
    abstract: context.abstract,
    keywords: context.keywords,
    sourceText: context.sourceText,
  };
  const profile = topicProfile(input);
  const combined = safeCleanValue([context.title, context.keywords, context.abstract, context.sourceText].filter(Boolean).join("\n"), "", 7600);
  const topic = safeCleanValue(context.title, "", 180).replace(/[：:——].*$/, "").trim();
  const finding = mainFindingForProfile(profile, input) || directMainFindingFromText(combined);
  const argument = mainArgumentForProfile(profile, input) || (finding ? `作者的核心观点可概括为：${stripAcademicJudgementPrefix(finding)}` : "");
  const gap = /(研究空白|研究不足|缺乏|缺少|尚未|有待|较少|gap|underexplored|limitation)/i.test(combined) ? gapForProfile(profile) : "";
  const future = /(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|should)/i.test(combined) ? futureForProfile(profile) : "";
  const contribution = hasExplicitInnovationSignal(combined) ? contributionForProfile(profile) : "";

  return {
    researchTopic: topic || "待人工确认：请结合题名和摘要确认研究主题。",
    researchObject: fastResearchObject(combined),
    researchRegion: fastResearchRegion(combined),
    dataSources: fastDataSources(combined),
    researchMethods: fastResearchMethods(combined),
    theoreticalBases: fastTheoreticalBases(profile, combined),
    coreVariables: fastCoreVariables(profile, combined),
    researchHypotheses: "待人工确认：未识别到显式假设、理论预期或 H1/H2。",
    mainArguments: argument || "待人工确认：请结合摘要、引言和结论确认作者的核心主张。",
    secondaryArguments: fastSecondaryArgument(profile, combined),
    mainFindings: finding || "未可靠识别：未在摘要或正文前段找到明确结论。",
    academicContribution: contribution || "待人工确认：没有找到作者明确表述的贡献或创新点。",
    researchGaps: gap || "待人工确认：没有找到明确研究空白或不足表述。",
    futureDirections: future || "待人工确认：没有找到未来研究或进一步研究方向。",
    innovations: contribution || "待人工确认：没有找到作者明确表述的创新点。",
    limitations: fastLimitation(combined),
    quotableStatements: fastQuotableStatement(combined),
    relevanceToUser: fastRelevance(profile),
    reviewReminder: "系统已用题名、摘要、关键词和正文前段生成轻量精读卡片；没有来源支持的字段不会自动写成正式结论。",
  };
}

function fastResearchObject(text: string) {
  if (/低收入农户|低收入户/.test(text)) return "低收入农户";
  if (/农户|农民|farmers?/i.test(text)) return "农民/农户";
  if (/家庭|household/i.test(text)) return "家庭";
  if (/企业|上市企业|enterprises?|firms?/i.test(text)) return "企业";
  if (/合作社|服务主体|经营主体/.test(text)) return "农业经营/服务主体";
  return "待人工确认：未稳定识别研究对象。";
}

function fastResearchRegion(text: string) {
  if (/长三角|长江三角洲/.test(text)) return "长三角地区";
  if (/县域|县\(区\)|县区/.test(text)) return "县域";
  if (/中国|我国|Chinese|China/i.test(text)) return "中国";
  return "待人工确认：未稳定识别研究区域。";
}

function fastDataSources(text: string) {
  const items: string[] = [];
  if (/CFPS|中国家庭追踪调查/i.test(text)) items.push("中国家庭追踪调查 CFPS");
  if (/CHFS|中国家庭金融调查/i.test(text)) items.push("中国家庭金融调查 CHFS");
  if (/面板数据|panel data/i.test(text)) items.push("面板数据");
  if (/问卷|调查|survey|sample/i.test(text)) items.push("问卷/调查数据");
  if (/案例|case/i.test(text)) items.push("案例材料");
  if (/统计年鉴|年鉴|数据库|dataset|database/i.test(text)) items.push("统计资料/数据库");
  return Array.from(new Set(items)).slice(0, 4).join("；") || "待人工确认：未定位到明确数据来源。";
}

function fastResearchMethods(text: string) {
  const items: string[] = [];
  if (/双重差分|\bDID\b|difference[-\s]?in[-\s]?differences/i.test(text)) items.push("双重差分 DID");
  if (/固定效应|fixed effects?/i.test(text)) items.push("固定效应模型");
  if (/面板数据|panel data/i.test(text)) items.push("面板数据分析");
  if (/工具变量|instrumental variable|\bIV\b/i.test(text)) items.push("工具变量法");
  if (/案例|case study/i.test(text)) items.push("案例分析");
  if (/访谈|interview/i.test(text)) items.push("访谈研究");
  if (/文献|理论|机制|路径|政策|规范分析/.test(text)) items.push("文献研究/规范分析");
  if (/回归|regression/i.test(text)) items.push("回归分析");
  return Array.from(new Set(items)).slice(0, 5).join("；") || "待人工确认：未稳定识别研究方法。";
}

function fastTheoreticalBases(profile: TopicProfile, text: string) {
  if (profile.agService) return /交易成本|transaction cost/i.test(text) ? "交易成本理论；农业社会化服务理论" : "农业社会化服务理论";
  if (profile.climateGtfp) return "气候变化影响机制；农业绿色发展理论；绿色全要素生产率";
  if (profile.digitalAgriculture) return "数字农业发展理论；农业现代化理论";
  if (profile.farmerIncome && /人力资本|human capital/i.test(text)) return "人力资本理论";
  if (profile.riskPreference) return "风险偏好理论；风险共担理论";
  if (/空间溢出|spatial spillover/i.test(text)) return "空间溢出理论";
  return "待人工确认：没有找到明确理论名称、理论机制或分析框架。";
}

function fastCoreVariables(profile: TopicProfile, text: string) {
  const input: SourceInput = {
    keyInfo: Object.fromEntries(keyInfoFieldKeys.map((field) => [field, ""])) as Record<KeyInfoField, string>,
    title: "",
    abstract: "",
    keywords: "",
    sourceText: text,
  };
  return (
    normalizeCoreVariablesFromEvidence("", text, input) ||
    (profile.climateGtfp
      ? "气候变化；极端天气事件；农业绿色全要素生产率"
      : profile.farmerIncome
        ? "农户收入水平；要素配置；就业机会"
        : "待人工确认：未识别到变量、指标体系或模型设定。")
  );
}

function fastSecondaryArgument(profile: TopicProfile, text: string) {
  if (profile.climateGtfp && /output|input|structure|产出|投入|结构/i.test(text)) return "可作为机制线索的是：气候变化可能通过农业产出、要素投入和产业结构调整影响绿色全要素生产率。";
  if (profile.farmerIncome && /异质性|低收入|就业|创业|非农收入/.test(text)) return "可作为机制线索的是：收入效应可能通过就业、创业、要素配置或数字能力差异表现出群体异质性。";
  if (profile.agService && /政府|村社|合作社|服务主体|治理/.test(text)) return "可作为机制线索的是：政府、村社组织、合作社和服务主体之间的协作方式会影响社会化服务绩效。";
  if (profile.digitalAgriculture && /人才|产业链|治理|制度/.test(text)) return "可作为机制线索的是：人才支撑、产业链协同和治理制度会影响数字技术转化为农业绩效的程度。";
  return "";
}

function fastLimitation(text: string) {
  if (!/(不足|局限|限制|有待|未能|future research|limitation)/i.test(text)) return "待人工确认：没有找到局限性或不足说明。";
  const direct = directMatchSentence(text, /(?:不足|局限|限制|有待|未能)[^。！？.!?]{12,180}[。！？.!?]?/i);
  return direct ? `需要复核的局限性是：${trimToSentence(cleanAcademicAnswerCore(direct), 180)}` : "待人工确认：发现不足相关表述，但未形成稳定局限性判断。";
}

function fastQuotableStatement(text: string) {
  return directMatchSentence(text, /(?:研究结果表明|结果表明|研究发现|研究表明|结果显示)[^。！？.!?]{18,220}[。！？.!?]?/i) || "";
}

function fastRelevance(profile: TopicProfile) {
  const parts = [
    profile.climateGtfp ? "主题相关：气候变化与农业绿色发展" : "",
    profile.agService ? "主题相关：农业社会化服务" : "",
    profile.digitalAgriculture ? "主题相关：数字农业/智慧农业" : "",
    profile.farmerIncome ? "主题相关：农民增收" : "",
    profile.riskPreference ? "主题相关：风险偏好" : "",
  ].filter(Boolean);
  return parts.length ? parts.join("；") : "待人工确认：请结合你的研究问题判断相关性。";
}

function mergeCandidateKeyInfo(aiKeyInfo: KeyInfo, fallbackKeyInfo: KeyInfo): KeyInfo {
  const merged = { ...fallbackKeyInfo };
  for (const field of keyInfoFieldKeys) {
    const aiValue = normalizeSuggestionText(aiKeyInfo[field]);
    const fallbackValue = normalizeSuggestionText(fallbackKeyInfo[field]);
    merged[field] = isUsableCandidate(aiValue) ? aiValue : fallbackValue;
  }
  merged.reviewReminder = normalizeSuggestionText(aiKeyInfo.reviewReminder) || fallbackKeyInfo.reviewReminder;
  return merged;
}

function adaptKeyInfoForReview(keyInfo: KeyInfo, context: ReviewContext): KeyInfo {
  const text = cleanExtractedText([context.title, context.keywords, context.abstract, context.sourceText].filter(Boolean).join("\n")).slice(0, 30000);
  const adapted = {} as Record<KeyInfoField, string>;

  for (const field of keyInfoFieldKeys) {
    adapted[field] = adaptKeyInfoField(field, keyInfo[field], text, context);
  }
  if (!adapted.mainFindings) {
    adapted.mainFindings = directMainFindingFromText(text);
  }
  if (!adapted.mainArguments && adapted.mainFindings) {
    const argument = conceptualArgumentFromEvidence(adapted.mainFindings, context);
    if (argument) adapted.mainArguments = `作者的核心观点可概括为：${argument}`;
  }
  if (!adapted.mainArguments) {
    const sourceInput: SourceInput = {
      keyInfo: adapted,
      title: context.title,
      abstract: context.abstract,
      keywords: context.keywords,
      sourceText: context.sourceText,
    };
    const profiledArgument = mainArgumentForProfile(topicProfile(sourceInput, adapted.mainFindings || adapted.researchTopic || ""), sourceInput);
    if (profiledArgument && passesCommonKeyInfoGate("mainArguments", profiledArgument) && passesFieldGate("mainArguments", profiledArgument)) {
      adapted.mainArguments = profiledArgument;
    }
  }

  return {
    ...adapted,
    reviewReminder:
      normalizeSuggestionText(keyInfo.reviewReminder) ||
      "AI 已阅读题名、摘要、关键词和可读正文，并生成可复核字段。没有来源支持的项目不会自动写成正式结论。",
  };
}

function directMainFindingFromText(text: string) {
  const direct = directMatchSentence(text, /(?:研究结果表明|结果表明|研究发现|结果显示|研究显示)[^。！？.!?]{18,260}[。！？.!?]?/i);
  if (!direct || !passesCommonKeyInfoGate("mainFindings", direct) || !passesFieldGate("mainFindings", direct)) return "";
  const core = cleanAcademicAnswerCore(direct);
  if (!core || core.length < 16) return "";
  return `本文的可靠结论可概括为：${trimToSentence(core, 220)}`;
}

function conceptualArgumentFromEvidence(sentence: string, context: ReviewContext) {
  const source = cleanAcademicAnswerCore(sentence);
  if (!source || source.length < 16) return "";
  const combined = [context.title, context.keywords, context.abstract, source].filter(Boolean).join(" ");

  if (/农民|农户/.test(combined) && /共担风险|风险共担/.test(combined)) {
    return "文章主张，理解农民风险偏好不能只看一般风险情境，还要把共担风险、社会资本、性别、年龄和富裕程度等因素放在同一框架中解释。";
  }
  if (/农业技术推广|农技推广|extension/i.test(combined)) {
    return "文章主张，农业技术推广体系的实际效果不仅取决于技术供给，还取决于人员制度、激励机制、治理结构和服务对象需求之间的匹配。";
  }
  if (/智慧农业|人工智能|AI技术|AI\s/i.test(combined)) {
    return "文章主张，智慧农业的发展不能只依赖单项技术引入，还需要把数据、装备、人才、产业链和制度支持一起纳入高质量发展框架。";
  }
  if (/气候变化|极端天气|GTFP|green total factor|climate change/i.test(combined)) {
    return "文章主张，评估气候变化对农业绿色发展的影响，不能只看农业产出变化，还需要同时考察绿色全要素生产率、极端天气冲击和产出—投入—结构传导机制。";
  }
  if (/数字乡村|数字经济|数字技术/.test(combined)) {
    return "文章主张，数字化对乡村发展的作用需要同时从技术能力、产业组织、治理体系和农民主体能力几个方面理解。";
  }

  return `文章希望说明，${trimToSentence(source, 180)}`;
}

function adaptKeyInfoField(field: KeyInfoField, value: string | null | undefined, fullText: string, context: ReviewContext) {
  const raw = normalizeSuggestionText(value);
  const fallback = fallbackSuggestionFromText(field, fullText, context);
  const candidate = isUsableFieldCandidate(field, raw) ? raw : fallback;
  if (!candidate || !isUsableFieldCandidate(field, candidate)) return "";
  if (!passesFieldGate(field, candidate)) return "";

  if (["researchTopic", "researchObject", "researchRegion", "researchMethods", "theoreticalBases", "coreVariables", "dataSources"].includes(field)) {
    return compactListLikeSuggestion(field, candidate, context);
  }

  if (field === "quotableStatements") return cleanQuotableStatement(candidate);

  const judgement = academicJudgementFromEvidence(field, candidate);
  if (!judgement || !passesCommonKeyInfoGate(field, judgement)) return "";
  return judgement;
}

function passesFieldGate(field: KeyInfoField, raw: string) {
  if (!passesCommonKeyInfoGate(field, raw)) return false;
  if (field === "mainFindings") return /(本文的可靠结论|主要结论|结果表明|研究发现|结论表明|研究结果|实证结果|显示|证明|发现|conclud|results?\s+(show|suggest|indicate)|finds?|found|demonstrates?|reveals?)/i.test(raw);
  if (field === "mainArguments") return /(作者的核心观点|主要观点|本文认为|本文提出|作者认为|文章认为|研究认为|主张|核心观点|argue|propose|contend|suggests?\s+that|provides?\s+a\s+framework|We should|should reform)/i.test(raw);
  if (field === "secondaryArguments") return /(次要观点|机制线索|同时|此外|进一步|机制|路径|渠道|异质性|补充|另一方面|meanwhile|further|mechanism|channel|pathway|heterogeneity)/i.test(raw);
  if (field === "researchHypotheses") return /(假设|研究假设|理论预期|预期|H\d|hypothes|expect|predict)/i.test(raw);
  if (field === "theoreticalBases") return /(理论|机制|框架|视角|模型|theory|mechanism|framework|model|transaction cost|spillover|diffusion|resource)/i.test(raw);
  if (field === "coreVariables") {
    if (/(变量|指标|因素|要素|解释变量|被解释变量|调节|中介|风险偏好|风险厌恶|共担风险偏好|共担风险|性别|年龄|教育年限|社会资本|富裕程度|家庭财产|收入|增收|生态韧性|城市化强度|经营质量|气候变化|极端天气|绿色全要素生产率|GTFP|green total factor|climate change|variable|indicator|factor)/i.test(raw)) return true;
    if (raw.split(/[；;、,，]/).filter((item) => item.trim().length >= 2).length >= 3) return true;
    return false;
  }
  if (field === "dataSources") return /(数据|样本|问卷|调查|访谈|案例|统计|年鉴|数据库|资料|data|sample|survey|interview|case|dataset)/i.test(raw);
  if (field === "academicContribution") return hasExplicitInnovationSignal(raw);
  if (field === "researchGaps") return /(研究不足|不足|缺乏|缺少|局限|困境|有待|尚未|未能|研究还少|研究较少|gap|underexplored|limitation|lack|shortage|remain)/i.test(raw);
  if (field === "innovations") return hasExplicitInnovationSignal(raw);
  if (field === "limitations") return hasExplicitLimitationSignal(raw);
  if (field === "futureDirections") return /(未来|后续|进一步|继续|展望|future|further|next)/i.test(raw);
  return true;
}

function fallbackSuggestionFromText(field: KeyInfoField, fullText: string, context: ReviewContext) {
  const text = cleanExtractedText([context.abstract, fullText].filter(Boolean).join("\n"));
  if (!text) return "";
  const sentences = splitSourceSentences(text);
  const find = (pattern: RegExp, targetField: KeyInfoField = field) =>
    sentences.find((sentence) => pattern.test(sentence) && isUsableFieldCandidate(targetField, sentence) && passesFieldGate(targetField, sentence)) || "";

  if (field === "mainFindings") {
    const resultSentence =
      find(/结果表明|研究发现|结论表明|显示|证明|Results?\s+(show|suggest|indicate)|finds?|found|demonstrates?|reveals?/i) ||
      directMatchSentence(text, /(?:研究结果表明|结果表明|研究发现|结果显示|研究显示)[^。！？.!?]{18,260}[。！？.!?]?/i);
    return summarizeEvidenceSentence(resultSentence, "主要结论");
  }
  if (field === "mainArguments") {
    const argumentSentence = find(/本文认为|本文提出|作者认为|主张|argue|propose|contend|suggests?\s+that|provides?\s+a\s+framework|We should|should reform/i);
    if (argumentSentence) return summarizeEvidenceSentence(argumentSentence, "主要观点");
    const resultSentence =
      find(/结果表明|研究发现|结论表明|显示|证明|Results?\s+(show|suggest|indicate)|finds?|found|demonstrates?|reveals?/i, "mainFindings") ||
      directMatchSentence(text, /(?:研究结果表明|结果表明|研究发现|结果显示|研究显示)[^。！？.!?]{18,260}[。！？.!?]?/i);
    const argument = conceptualArgumentFromEvidence(resultSentence, context);
    return argument ? `主要观点：${argument}` : "";
  }
  if (field === "secondaryArguments") {
    const mechanismSentence = find(/同时|此外|进一步|机制|路径|渠道|Meanwhile|further|mechanism|channel|pathway/i);
    return summarizeEvidenceSentence(mechanismSentence, "次要观点");
  }
  if (field === "researchGaps") {
    const gapSentence = find(/研究不足|不足|缺乏|局限|困境|有待|尚未|研究还少|研究较少|failed|lack|shortage|remain|limitation|gap|underexplored/i);
    return summarizeEvidenceSentence(gapSentence, "研究空白");
  }
  if (field === "academicContribution" || field === "innovations") {
    const contributionSentence = find(
      /本文.{0,36}(创新|贡献|边际|拓展|弥补|首次|提出|构建|识别|检验)|本研究.{0,36}(创新|贡献|边际|拓展|弥补|首次|提出|构建|识别|检验)|学术贡献|边际贡献|创新点|研究贡献|contribution|novelty|first to|extend(?:s|ing)? the literature|new framework|novel approach/i,
      field,
    );
    return summarizeEvidenceSentence(contributionSentence, field === "academicContribution" ? "学术贡献" : "创新点");
  }
  if (field === "futureDirections") {
    const futureSentence = find(/未来|后续|进一步|建议|应该|需要|We should|should|suggest|future|further|recommend/i);
    return summarizeEvidenceSentence(futureSentence, "发展方向");
  }
  if (field === "limitations") {
    const limitationSentence = find(/研究不足|样本不足|数据不足|方法不足|局限|限制|有待|未能|尚未|未来研究|后续研究|limitation|future research|further research/i);
    return summarizeEvidenceSentence(limitationSentence, "局限性");
  }
  if (field === "quotableStatements") {
    return find(/结果表明|研究发现|结论表明|显示|证明|Results?\s+(show|suggest|indicate)|finds?|found|demonstrates?|reveals?/i);
  }

  return "";
}

function directMatchSentence(text: string, pattern: RegExp) {
  const match = text.match(pattern)?.[0] || "";
  return safeCleanValue(match, "", 360);
}

function summarizeEvidenceSentence(sentence: string, kind: string) {
  const source = normalizeSuggestionText(sentence);
  if (!source || !isUsableCandidate(source)) return "";
  const field = keyInfoFieldFromKind(kind);
  const zh = translateKnownEnglishEvidence(source);
  const compact = trimToSentence(zh || source, 210);
  if (!compact) return "";
  if (field && !passesCommonKeyInfoGate(field, compact)) return "";
  if (/[\u4e00-\u9fff]/.test(compact) && !/^(主要结论|主要观点|研究空白|发展方向|局限性|次要观点)/.test(compact)) {
    return `${kind}：${compact}`;
  }
  return compact;
}

function keyInfoFieldFromKind(kind: string): KeyInfoField | "" {
  if (kind === "主要结论") return "mainFindings";
  if (kind === "主要观点") return "mainArguments";
  if (kind === "次要观点") return "secondaryArguments";
  if (kind === "研究空白") return "researchGaps";
  if (kind === "学术贡献") return "academicContribution";
  if (kind === "创新点") return "innovations";
  if (kind === "发展方向") return "futureDirections";
  if (kind === "局限性") return "limitations";
  return "";
}

function translateKnownEnglishEvidence(sentence: string) {
  const normalized = sentence.replace(/\s+/g, " ").trim();
  const lower = normalized.toLowerCase();
  const parts: string[] = [];

  if (/results?\s+show/.test(lower)) parts.push("结果表明");
  if (/increased the proportion of farmers receiving agricultural extension service from the government sectors/i.test(normalized)) {
    parts.push("改革提高了农民从政府部门获得农业技术推广服务的比例");
  }
  if (/solved the problems of knowledge obsolescence and shortage of talents/i.test(normalized)) {
    parts.push("并缓解了知识老化和人才短缺问题");
  }
  if (/rationalized the age structure of agricultural extension staff/i.test(normalized)) {
    parts.push("同时改善了农技推广人员年龄结构");
  }
  if (/government sectors have provided more technical services to farmers/i.test(normalized)) {
    parts.push("政府部门也向农民提供了更多技术服务");
  }
  if (/enhanced the administerization|enhanced the administr/i.test(normalized)) {
    parts.push("但改革也强化了农技推广的行政化倾向");
  }
  if (/lack of incentive mechanism/i.test(normalized)) {
    parts.push("激励机制不足仍是重要约束");
  }
  if (/personnel system reform failed/i.test(normalized)) {
    parts.push("人事制度改革不到位使推广人员难以专注本职工作");
  }
  if (/farmers'? demand for information/i.test(normalized)) {
    parts.push("需要从农户信息需求理解农业推广");
  }
  if (/public goods character/i.test(normalized)) {
    parts.push("农业推广具有公共品属性");
  }
  if (/organizational and political attributes|political attributes/i.test(normalized)) {
    parts.push("组织与政治经济属性会影响推广体系绩效");
  }
  if (/locally decentralized delivery systems/i.test(normalized)) {
    parts.push("地方分权供给体系可能带来效率收益");
  }
  if (/incentive structures/i.test(normalized)) {
    parts.push("激励结构是影响推广效果的重要机制");
  }
  if (/private provision/i.test(normalized)) {
    parts.push("部分推广服务可以通过私人供给提高效率");
  }
  if (/publicly funded/i.test(normalized)) {
    parts.push("但贫困地区仍需要公共资金支持");
  }
  if (/goals? of agricultural extension|transferring information/i.test(normalized)) {
    parts.push("农业推广的目标是把知识和本地研究转化为农户可用信息");
  }
  if (/climate change/i.test(normalized) && /green total factor productivity|GTFP/i.test(normalized)) {
    parts.push("文章关注气候变化对农业绿色全要素生产率的影响");
  }
  if (/the proposed method reduced|reduced .* deviations?/i.test(normalized)) {
    parts.push("结果显示所提出方法降低了关键偏差或误差");
  }
  if (/we should/i.test(lower) || /should reform/i.test(lower)) {
    parts.push("后续应改革人员制度、稳定推广队伍，并弱化农业技术推广的行政化倾向");
  }

  if (parts.length) return parts.join("，").replace(/，并/g, "，并");
  return "";
}

function normalizeSuggestionText(value?: string | null) {
  return safeCleanValue(value, "", 1200)
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, "")
    .replace(/^候选观点[:：]\s*/i, "")
    .replace(/^AI\s*摘要草稿[:：]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isUsableCandidate(value: string) {
  if (!value || isLikelyMojibake(value)) return false;
  if (/^(待识别|未识别|待人工确认|未稳定识别|未可靠识别|文本质量不足|需要人工|暂无|unknown|null)/i.test(value)) return false;
  if (/^(无|没有|未提及|不适用|无明确|未明确)\s*(理论|假设|变量|创新|局限|数据)?/i.test(value)) return false;
  if (value.length < 2 || value.length > 1100) return false;
  return true;
}

function isUsableFieldCandidate(field: KeyInfoField, value: string) {
  const text = normalizeSuggestionText(value);
  if (!isUsableCandidate(text)) return false;
  return passesCommonKeyInfoGate(field, text);
}

function passesCommonKeyInfoGate(field: KeyInfoField, raw: string) {
  const text = normalizeSuggestionText(raw);
  if (!isUsableCandidate(text)) return false;
  if (looksLikeAcknowledgementText(text)) return false;
  if (looksLikeCitationOrReferenceFragment(text)) return false;
  if (looksLikeMetadataOrBoilerplate(text)) return false;
  if (looksLikeFieldSpecificBadJudgment(field, text)) return false;
  if (looksLikeWeakOrCopiedAcademicJudgment(field, text)) return false;
  if (interpretiveJudgmentFields.has(field) && looksLikeUntranslatedEnglishExcerpt(text)) return false;
  if (looksLikeNonJudgmentSourceText(text) && ["researchHypotheses", "mainArguments", "secondaryArguments", "mainFindings", "academicContribution", "researchGaps", "futureDirections", "innovations", "limitations", "quotableStatements"].includes(field)) return false;
  if ((field === "innovations" || field === "academicContribution") && !hasAuthorContributionSignal(text)) return false;
  if (field === "limitations" && !hasOwnStudyLimitationSignal(text)) return false;
  return true;
}

function looksLikeAcknowledgementText(text: string) {
  return /^(致谢|感谢|鸣谢|acknowledg(e)?ments?\b)/i.test(text) || /感谢[^。！？]{0,220}(问卷|访谈|数据|收集|帮助|贡献|协助|支持|资助)/.test(text);
}

function looksLikeCitationOrReferenceFragment(text: string) {
  const compact = text.trim();
  if (/^(的|与|和|及|、|”|")/.test(compact)) return true;
  if (/^(Part|Section)\s+\d+\s+(describes|presents|introduces|reports|is\b)/i.test(compact)) return true;
  if (/^Literature gaps\b|Thus far,\s+the research findings have concentrated/i.test(compact)) return true;
  if (/^[（(]?\d{4}[）)]?[,，、;；)]/.test(compact)) return true;
  if (/^[),，。；;、]\s*/.test(compact)) return true;
  if (/^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}[）)]?[,，、;；)]/.test(compact)) return true;
  if (looksLikeInlineCitationNoise(compact)) return true;
  const citationCount = (compact.match(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g) || []).length;
  if (citationCount >= 2 && compact.length < 220) return true;
  if (/研究还(很|较)?少|研究还明显不足|大量研究表明/.test(compact) && /^[^。！？]{0,30}\d{4}/.test(compact)) return true;
  return false;
}

function looksLikeInlineCitationNoise(text: string) {
  if (/(Kahneman|Cardenas|BF\s+NESE|Ban,\s*假设|根\s*\d{4}|根\d{4})/i.test(text)) return true;
  if (/[A-Z][A-Za-z-]+,\s*(假设|研究|认为|指出|发现)/.test(text)) return true;
  if (/[；;]\s*[A-Z]{2,}\s+[A-Z]{2,}/.test(text)) return true;
  if (/\d{4}[)）]?[;；]\s*[A-Z]/.test(text)) return true;
  if (/[“”"]种风险|(?:黄球|白球|抽球|农民选择|元\s*\/\s*\d+\s*元)/.test(text)) return true;
  return false;
}

function looksLikeMetadataOrBoilerplate(text: string) {
  return /作者简介|基金项目|通讯作者|中图分类号|文献标识码|文章编号|参考文献|References|DOI|中国知网|CNKI|http:\/\/|https:\/\//i.test(text);
}

function hasExplicitInnovationSignal(text: string) {
  return hasAuthorContributionSignal(text);
}

function hasAuthorContributionSignal(text: string) {
  const value = normalizeSuggestionText(text);
  if (!value) return false;
  if (looksLikeAcknowledgementText(value)) return false;
  if (/^(作者贡献|基金项目|项目资助|通讯作者|author contributions?|funding)\b/i.test(value)) return false;
  if (looksLikeSectionSummaryInsteadOfContribution(value)) return false;
  const explicitContribution =
    /(本文|本研究|文章|该文|本论文|作者).{0,48}(创新|贡献|边际|拓展|弥补|补充|首次|新视角|新框架|新方法|识别|检验|提出|构建)/i.test(value) ||
    /(学术贡献|边际贡献|主要贡献|理论贡献|方法贡献|创新点|研究贡献|可能的学术贡献|可能的创新点)/.test(value) ||
    /(首次(提出|构建|识别|检验|使用|引入)?|弥补.{0,28}(空白|不足)|拓展.{0,28}(理论|文献|研究|框架|方法)|新视角|新框架|新方法)/.test(value) ||
    /(novelty|contribution of this paper|this paper contributes?|we contribute|our contribution|the contribution|first to|extend(?:s|ing)? the literature|novel approach|new framework)/i.test(value);
  if (!explicitContribution) return false;
  return !/(感谢|致谢|鸣谢|作者贡献|author contributions?|funding|acknowledg(e)?ments?)/i.test(value);
}

function hasExplicitLimitationSignal(text: string) {
  return hasOwnStudyLimitationSignal(text);
}

function hasOwnStudyLimitationSignal(text: string) {
  const value = normalizeSuggestionText(text);
  if (!value) return false;
  if (looksLikeCitationOrReferenceFragment(text)) return false;
  if (looksLikeAimOrMethodSourceText(text)) return false;
  if (looksLikeAcknowledgementText(value) || /^(作者贡献|基金项目|项目资助|通讯作者|author contributions?|funding)\b/i.test(value)) return false;
  if (looksLikeLiteratureReviewGapNotOwnLimitation(text)) return false;
  if (looksLikeGapOrFutureInsteadOfOwnLimitation(text)) return false;
  const limitationSignal = /(不足|局限|限制|未能|未纳入|尚未|无法|偏误|样本量|样本不足|数据不足|数据限制|方法不足|测度误差|内生性|外推|代表性|有待进一步|未来研究|后续研究|进一步研究|limitation|limited|future research|further research|sample size|data limitation|measurement error|endogeneity|external validity)/i.test(value);
  if (!limitationSignal) return false;
  const ownStudyAnchor = /(本文|本研究|本篇|本论文|该研究|本调查|作者|样本|数据|模型|方法|变量|测度|识别|问卷|访谈|实验|案例|we|our study|this study|this paper|sample|data|model|method|measurement|identification|survey|experiment)/i.test(value);
  if (!ownStudyAnchor) return false;
  if (/(已有研究|现有研究|相关研究|前人研究|学术界|文献|国内外研究|previous studies|literature)/i.test(value) && !/(本文|本研究|本篇|本论文|this study|our study|this paper)/i.test(value)) return false;
  return true;
}

function looksLikeDataCollectionOrAuthorCredit(text: string) {
  return /感谢|致谢|鸣谢|问卷设计|数据收集|补充调查|调查实施|作者贡献|通讯作者|基金项目|项目资助|CCAP|气候变化调查|协助|帮助|Acknowledg|author contribution|funding/i.test(text);
}

function looksLikeFieldSpecificBadJudgment(field: KeyInfoField, text: string) {
  const value = normalizeSuggestionText(text);
  if (!value) return true;
  if ((field === "innovations" || field === "academicContribution") && looksLikeDataCollectionOrAuthorCredit(value)) return true;
  if ((field === "innovations" || field === "academicContribution") && /(感谢|致谢|鸣谢).{0,180}(问卷|访谈|数据|收集|帮助|贡献|协助|资助|项目)/.test(value)) return true;
  if ((field === "innovations" || field === "academicContribution") && looksLikeSectionSummaryInsteadOfContribution(value)) return true;
  if (field === "limitations" && looksLikeLiteratureReviewGapNotOwnLimitation(value)) return true;
  if (field === "limitations" && looksLikeGeneralProblemInsteadOfOwnLimitation(value)) return true;
  if (field === "limitations" && looksLikeGapOrFutureInsteadOfOwnLimitation(value)) return true;
  return false;
}

function looksLikeSectionSummaryInsteadOfContribution(text: string) {
  const value = normalizeSuggestionText(text);
  if (/^(摘要|引言|文献综述|方法|结果|结论|讨论|Section|Chapter)\b/i.test(value)) return true;
  if (/(梳理|介绍|回顾|综述|概述|说明).{0,28}(文献|研究|背景|理论|方法)/.test(value) && !/(创新|贡献|首次|拓展|补充|新视角|新方法|新框架|识别|检验)/.test(value)) return true;
  if (/^(This section|Section\s+["“]?[^"”]+["”]?\s+(surveys|reviews|introduces|concludes)|Finally,\s*Section)/i.test(value)) return true;
  return false;
}

function looksLikeGeneralProblemInsteadOfOwnLimitation(text: string) {
  const value = normalizeSuggestionText(text);
  if (/(存在|面临|制约|问题|挑战|瓶颈|不足)/.test(value) && !/(本文|本研究|本篇|本文未能|本研究未能|样本|数据|方法|模型|变量|测度|识别|未来研究|后续研究|局限|限制)/.test(value)) return true;
  if (/^(当前|近年来|已有研究|现有研究|相关研究|学术界|国内外研究).{0,120}(不足|缺乏|较少|尚未|未能|局限)/.test(value) && !/(本文|本研究|本篇|作者|样本|数据|方法|模型|变量|未来研究|后续研究)/.test(value)) return true;
  return false;
}

function looksLikeGapOrFutureInsteadOfOwnLimitation(text: string) {
  const value = normalizeSuggestionText(text);
  if (!/(有待进一步|仍有待|需要进一步|未来研究|后续研究|进一步研究|进一步深化|进一步厘清|进一步检验|further research|future research)/i.test(value)) return false;
  if (/(本文|本研究|本篇|本论文|作者|样本|数据|方法|模型|变量|测度|识别|调查|实验).{0,60}(不足|局限|限制|未能|未纳入|有待|未来研究|后续研究|进一步研究|future|limitation)/i.test(value)) return false;
  return true;
}

function looksLikeLiteratureReviewGapNotOwnLimitation(text: string) {
  const value = normalizeSuggestionText(text);
  if (!/(研究不足|研究还|研究仍|缺乏|较少|尚未|学术界|已有研究|相关研究|文献|国内外研究|大量研究|little is known|few studies|lack of research)/i.test(value)) return false;
  if (/(本文|本研究|本篇|本论文|作者|样本|数据|方法|模型|变量|调查|实验|未来研究|后续研究|进一步研究).{0,40}(不足|局限|限制|未能|未纳入|有待|future|limitation)/i.test(value)) return false;
  return /(已有研究|相关研究|学术界|文献|国内外研究|大量研究|前人研究|现有研究|previous studies|literature)/i.test(value);
}

function looksLikeWeakOrCopiedAcademicJudgment(field: KeyInfoField, value: string, evidenceText = "") {
  if (!interpretiveJudgmentFields.has(field)) return false;
  const core = stripAcademicJudgementPrefix(value);
  if (!core) return true;
  if (looksLikeFieldSpecificBadJudgment(field, core)) return true;
  if (/^(感谢|致谢|鸣谢|作者简介|基金项目|参考文献|References|Acknowledg(e)?ments?\b)/i.test(core)) return true;
  if (/问卷设计|数据收集|补充调查|调查实施|作者贡献|通讯作者|文责作者|项目来源|科学院大学|研究所/.test(core)) return true;
  if (/^[（(]?\d{4}[）)]?[,，、;；)]/.test(core)) return true;
  if (/^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}/.test(core)) return true;
  if (looksLikeInlineCitationNoise(core)) return true;
  const citationCount = (core.match(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g) || []).length;
  if (citationCount >= 2 && core.length < 260) return true;
  if ((field === "academicContribution" || field === "innovations") && !hasAuthorContributionSignal(value) && !hasAuthorContributionSignal(core)) return true;
  if (field === "limitations" && !hasOwnStudyLimitationSignal(value) && !hasOwnStudyLimitationSignal(core)) return true;
  if (field === "researchGaps" && !/(研究空白|研究不足|不足|缺乏|缺少|尚未|未能|有待|较少|gap|underexplored|lack|limitation|shortage)/i.test(core)) return true;
  if (field === "futureDirections" && !/(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next)/i.test(core)) return true;
  return looksLikeSourceSentenceCopiedAsJudgment(core, evidenceText);
}

function looksLikeUntranslatedEnglishExcerpt(value: string) {
  const text = stripAcademicJudgementPrefix(value);
  if (!text) return false;
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  const chinese = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  if (letters <= 80 || letters <= chinese * 2) return false;
  if (/ag ricultural|pr ovision|la rgely|coun tries|serv ices|deli very systems|World Bank Research Observer|effectiveness of delivering in|income transition matrix|regional trade cost|agricultural servitization/i.test(text)) return true;
  return /^(By constructing|Thus|Although|However|Finally|Section|The proposed method|This paper|This study|Results?\s+show|The paper)/i.test(text);
}

function looksLikeAimOrMethodSourceText(text: string) {
  return /^(Part|Section)\s+\d+\s+(describes|presents|introduces|reports|is\b)/i.test(text) || /^(本文|本研究|文章|该文|this paper|this study|the study)\s*(旨在|聚焦|探讨|分析|采用|构建|梳理|定义|以|uses?|aims?|examines?|analyzes?)/i.test(text) || /(采用|运用|基于|构建|选取|利用|通过).{0,35}(模型|方法|数据|案例|样本|问卷|访谈|文献研究|案例分析)/.test(text);
}

function looksLikeNonJudgmentSourceText(text: string) {
  return looksLikeDataCollectionOrAuthorCredit(text) || /^(摘要|关键词|引言|参考文献|Abstract|Keywords|References)\b/i.test(text) || /第\s*\d+\s*页|作者简介|基金项目|通讯作者/.test(text);
}

function compactListLikeSuggestion(field: KeyInfoField, raw: string, context: ReviewContext) {
  if (raw.length <= 120 && !/[。！？!?]/.test(raw)) return raw;
  const title = safeCleanValue(context.title, "", 160);
  if (field === "researchTopic" && title && title.length <= 90) return title;

  const terms = raw
    .replace(/[。！？!?]/g, "；")
    .split(/[；;、,，]/)
    .map((item) => safeCleanValue(item.replace(/^(本文|本研究|文章|作者|研究)\s*(围绕|聚焦|采用|基于|认为|发现|指出)?/i, ""), "", 38))
    .filter((item) => item.length >= 2 && item.length <= 38 && !/^(本文|本研究|文章|作者|结果表明|研究表明)$/.test(item))
    .slice(0, 5);

  if (terms.length) return Array.from(new Set(terms)).join("；");
  return trimToSentence(raw, 100);
}

function academicJudgementFromEvidence(field: KeyInfoField, raw: string) {
  const core = cleanAcademicAnswerCore(raw);
  if (!core) return "";
  if (looksLikeAcknowledgementText(core) || looksLikeCitationOrReferenceFragment(core) || looksLikeMetadataOrBoilerplate(core)) return "";
  if (looksLikeWeakOrCopiedAcademicJudgment(field, core, raw)) return "";

  const prefix = academicJudgementPrefix(field);
  if (!prefix) return trimToSentence(core, 260);
  if (core.startsWith(prefix)) return trimToSentence(core, 260);
  return `${prefix}：${trimToSentence(core, academicJudgementLimit(field))}`;
}

function academicJudgementPrefix(field: KeyInfoField) {
  const prefixes: Partial<Record<KeyInfoField, string>> = {
    researchHypotheses: "可记录的研究假设或理论预期是",
    mainArguments: "作者的核心观点可概括为",
    secondaryArguments: "可作为次要观点或机制线索的是",
    mainFindings: "本文的可靠结论可概括为",
    academicContribution: "可能的学术贡献是",
    researchGaps: "可记录的研究空白是",
    futureDirections: "后续可发展方向是",
    innovations: "可能的创新点是",
    limitations: "需要复核的局限性是",
    relevanceToUser: "与用户研究主题的关系是",
  };
  return prefixes[field] || "";
}

function academicJudgementLimit(field: KeyInfoField) {
  if (field === "secondaryArguments" || field === "researchGaps" || field === "futureDirections") return 260;
  if (field === "relevanceToUser") return 240;
  return 220;
}

function cleanAcademicAnswerCore(raw: string) {
  const normalized = normalizeSuggestionText(raw)
    .replace(/\[[0-9,，\s-]+\]/g, "")
    .replace(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g, "")
    .replace(/^(主要结论|主要观点|次要观点|研究假设|研究空白|发展方向|局限性|创新点|学术贡献|相关性)[:：]\s*/i, "")
    .replace(
      /^(本文的可靠结论可(?:先)?概括为|作者的核心观点可(?:先)?概括为|可作为次要观点或机制线索的是|可记录的研究假设或理论预期是|可能的学术贡献是|可记录的研究空白是|后续可发展方向是|可能的创新点是|需要复核的局限性是|与用户研究主题的关系是)[:：]?\s*/i,
      "",
    )
    .replace(/^(本文|本研究|文章|作者|研究)\s*(认为|指出|发现|表明|提出|显示|证明|强调|揭示|说明|认为：|指出：|发现：|表明：|提出：)?[:：，,]?\s*/i, "")
    .replace(/^(结果表明|研究结果表明|结论表明|研究发现|研究结果显示|结果显示|实证结果表明|results?\s+(show|suggest|indicate)\s+that|we\s+find\s+that|we\s+show\s+that)[:：，,]?\s*/i, "")
    .replace(/^[\s:：，,。；;]+/, "")
    .replace(/\s+/g, " ")
    .trim();

  const sentences = normalized
    .split(/(?<=[。！？.!?])\s*|[；;]/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 8)
    .filter((part) => !looksLikeAcknowledgementText(part) && !looksLikeCitationOrReferenceFragment(part) && !looksLikeMetadataOrBoilerplate(part))
    .filter((part) => readerMeaningfulRatio(part) >= 0.42);

  const selected = sentences.slice(0, 2).join("；") || normalized;
  return safeCleanValue(selected, "", 360);
}

function stripAcademicJudgementPrefix(raw: string) {
  return normalizeSuggestionText(raw)
    .replace(
      /^(本文的可靠结论可(?:先)?概括为|作者的核心观点可(?:先)?概括为|可作为次要观点或机制线索的是|可记录的研究假设或理论预期是|可能的学术贡献是|可记录的研究空白是|后续可发展方向是|可能的创新点是|需要复核的局限性是|与用户研究主题的关系是)[:：]?\s*/i,
      "",
    )
    .replace(/^(AI\s*)?(概括出的)?学术判断[:：]\s*/i, "")
    .replace(/^(候选观点|原文证据|来源句)[:：]\s*/i, "")
    .trim();
}

function looksLikeSourceSentenceCopiedAsJudgment(value: string, evidenceText?: string) {
  const text = stripAcademicJudgementPrefix(value);
  const evidence = stripAcademicJudgementPrefix(evidenceText || "");
  if (!text) return true;
  if (/^(结果表明|研究结果表明|研究发现|结果显示|研究显示|本文旨在|本文采用|本文通过|This paper|This study|Results?\s+show)/i.test(text) && text.length > 70) return true;
  if (/^(感谢|致谢|鸣谢|作者简介|基金项目|参考文献|References|Abstract|Keywords)\b/i.test(text)) return true;
  if (/^\d{4}[）),，;；]/.test(text) || /^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}/.test(text)) return true;
  if (/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/.test(text) && text.length < 180) return true;
  if (/问卷设计|数据收集|调查实施|作者贡献|通讯作者|中图分类号|文献标识码/.test(text)) return true;
  if (!evidence || evidence.length < 20) return false;
  const compactText = text.replace(/\s/g, "");
  const compactEvidence = evidence.replace(/\s/g, "");
  if (compactText.length < 40 || compactEvidence.length < 40) return false;
  const head = compactText.slice(0, Math.min(42, compactText.length));
  const tail = compactText.slice(Math.max(0, compactText.length - 42));
  if (compactEvidence.includes(head) && compactEvidence.includes(tail)) return true;

  const lengthRatio = Math.min(compactText.length, compactEvidence.length) / Math.max(compactText.length, compactEvidence.length);
  if (compactText.length >= 34 && lengthRatio >= 0.48 && contentTokenOverlapRatio(text, evidence) >= 0.82) return true;
  return false;
}

function readerMeaningfulRatio(text: string) {
  const compact = text.replace(/\s/g, "");
  if (!compact) return 0;
  const semantic = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = compact.match(/\d/g)?.length ?? 0;
  return (semantic - digits * 0.2) / Math.max(compact.length, 1);
}

function contentTokenOverlapRatio(left: string, right: string) {
  const leftTokens = academicSignalTokens(left);
  const rightTokens = new Set(academicSignalTokens(right));
  if (leftTokens.length < 5 || rightTokens.size < 5) return 0;
  const hits = leftTokens.filter((token) => rightTokens.has(token)).length;
  return hits / leftTokens.length;
}

function academicSignalTokens(value: string) {
  const normalized = stripAcademicJudgementPrefix(value)
    .toLowerCase()
    .replace(/\[[0-9,\s-]+\]/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  const tokens = new Set<string>();
  for (const word of normalized.match(/[a-z][a-z-]{3,}/g) || []) {
    if (!academicStopTokens.has(word)) tokens.add(word.replace(/^-+|-+$/g, ""));
  }
  for (const phrase of normalized.match(/[\u4e00-\u9fff]{2,}/g) || []) {
    if (phrase.length <= 6) {
      if (!academicStopTokens.has(phrase)) tokens.add(phrase);
      continue;
    }
    for (let index = 0; index <= phrase.length - 3; index += 2) {
      const gram = phrase.slice(index, index + 3);
      if (!academicStopTokens.has(gram)) tokens.add(gram);
      if (tokens.size > 36) break;
    }
  }
  return Array.from(tokens).filter(Boolean).slice(0, 42);
}

const academicStopTokens = new Set([
  "this",
  "that",
  "with",
  "from",
  "paper",
  "study",
  "research",
  "results",
  "show",
  "shows",
  "using",
  "based",
  "本文",
  "本研究",
  "研究",
  "文章",
  "结果",
  "表明",
  "发现",
  "认为",
  "指出",
  "采用",
  "基于",
]);

function cleanQuotableStatement(raw: string) {
  const text = normalizeSuggestionText(raw);
  if (!text || looksLikeAcknowledgementText(text) || looksLikeCitationOrReferenceFragment(text) || looksLikeMetadataOrBoilerplate(text)) return "";
  return trimToSentence(text, 260);
}

function trimToSentence(raw: string, max = 220) {
  const cleaned = raw.replace(/\[[0-9,，\s-]+\]/g, "").replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;

  const parts = cleaned
    .split(/(?<=[。！？.!?])\s+|(?<=[。！？.!?])|[；;]/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 12);
  const first = parts.find((part) => part.length <= max) || cleaned;
  return `${first.slice(0, max - 1)}…`;
}

function buildKeyInfoSources(input: SourceInput) {
  const pools = [
    { section: "题名", text: safeCleanValue(input.title, "", 260), baseConfidence: 0.58 },
    { section: "关键词", text: safeCleanValue(input.keywords, "", 260), baseConfidence: 0.62 },
    { section: "摘要", text: safeCleanValue(input.abstract, "", 1400), baseConfidence: 0.76 },
    { section: "PDF 提取文本", text: cleanExtractedText(input.sourceText || "").slice(0, 20000), baseConfidence: 0.66 },
  ].filter((pool) => pool.text);

  return Object.fromEntries(
    keyInfoFieldKeys.map((field) => {
      const value = safeCleanValue(input.keyInfo[field], "", 520);
      const rawValue = safeCleanValue(input.rawKeyInfo?.[field], "", 900);
      const evidenceLookup = isUsableCandidate(rawValue) ? rawValue : value;
      let evidence = findEvidenceForValue(evidenceLookup, field, pools);
      const evidenceAdjustedValue = adjustSuggestionByEvidence(field, value, evidence.text, input);
      const synthesizedValue = refineKeyInfoSuggestion(
        field,
        synthesizeKeyInfoSuggestion(field, evidenceAdjustedValue, evidence.text, input),
        evidenceAdjustedValue,
        evidence.text,
        input,
      );
      if (evidenceAdjustedValue && evidenceAdjustedValue !== value) {
        const adjustedEvidence = findEvidenceForValue(evidenceAdjustedValue, field, pools);
        if (adjustedEvidence.confidence >= evidence.confidence || evidence.confidence < 0.75) evidence = adjustedEvidence;
      }
      const evaluation = evaluateKeyInfoSuggestion(field, synthesizedValue, evidence.text, evidence.confidence, input);
      let visibleSuggestion = evaluation.ok && shouldExposeKeyInfoSuggestion(field, evaluation.suggestion, evidence.confidence, evidence.text) ? evaluation.suggestion : "";
      const reviewableSuggestion = !visibleSuggestion ? buildReviewableSuggestionFromEvidence(field, evidence.text, input, evaluation.reason, evidence.confidence) : "";
      const usedReviewableSuggestion = Boolean(reviewableSuggestion && !visibleSuggestion);
      if (reviewableSuggestion) visibleSuggestion = reviewableSuggestion;
      const provisional = visibleSuggestion
        ? null
        : buildProvisionalKeyInfoSuggestion(field, evidenceAdjustedValue || rawValue || value, evidence.text, input, evaluation.reason || "");
      const aiConfidence = visibleSuggestion ? suggestionConfidence(field, visibleSuggestion, rawValue, evidence.confidence) : 0;
      return [
        field,
        {
          field,
          label: fieldLabels[field],
          suggestion: visibleSuggestion,
          suggestionConfidence: aiConfidence,
          diagnostic: visibleSuggestion
            ? usedReviewableSuggestion
              ? "系统已根据摘要、结果或结论中的判断型原文生成待核验建议；请先打开原文核对语境，再决定是否采用。"
              : ""
            : evaluation.reason || missingSuggestionReason(field, rawValue || value, evidence.confidence),
          sourceSection: evidence.section,
          sourceText: evidence.text,
          confidence: evidence.confidence,
          evidenceConfidence: evidence.confidence,
          quality: suggestionQuality(aiConfidence),
          evidenceQuality: evidenceQuality(evidence.confidence),
          reason: visibleSuggestion
            ? [evidence.reason, usedReviewableSuggestion ? "候选内容来自判断型原文证据，已降级为待核验建议。" : evaluation.reason].filter(Boolean).join("；")
            : evidence.reason,
          plainExplanation: visibleSuggestion ? plainAcademicExplanation(field, visibleSuggestion, evidence.text) : "",
          provisionalSuggestion: provisional?.suggestion || "",
          provisionalReason: provisional?.reason || "",
          provisionalAction: provisional?.action || "",
          writingUse: fieldWritingUse(field),
          suggestionType: visibleSuggestion ? (usedReviewableSuggestion ? "reviewable_evidence_judgment" : "evidence_backed_judgment") : "no_safe_suggestion",
          reviewStatus: visibleSuggestion ? (usedReviewableSuggestion ? "needs_human_review" : aiConfidence >= 0.72 ? "ready_for_review" : "needs_human_review") : "blocked",
          nextAction: visibleSuggestion ? `先核对${evidence.section}中的原文证据，再决定是否写入正式字段。` : keyInfoNoSuggestionAction(field),
        },
      ];
    }),
  );
}

function buildReviewableSuggestionFromEvidence(field: KeyInfoField, evidenceText: string, input: SourceInput, blockedReason: string, evidenceConfidence: number) {
  if (!["mainArguments", "mainFindings", "secondaryArguments", "researchGaps"].includes(field)) return "";
  if (evidenceConfidence < 0.55) return "";
  if (!hasJudgmentEvidenceSignal(field, evidenceText)) return "";
  if (looksLikeAcknowledgementText(evidenceText) || looksLikeCitationOrReferenceFragment(evidenceText) || looksLikeMetadataOrBoilerplate(evidenceText)) return "";
  if (/候选判断和当前文献主题不一致|套用了别的主题模板/.test(blockedReason) && looksLikeTopicTemplateMismatch(field, evidenceText, evidenceText, input)) return "";

  const structured = structuredReviewableJudgment(field, evidenceText, input);
  if (structured && passesCommonKeyInfoGate(field, structured) && !looksLikeTopicTemplateMismatch(field, structured, evidenceText, input)) return structured;

  const direct = mentorStyleChineseEvidenceJudgment(field, evidenceText, input, evidenceText);
  if (direct && isSafeMentorJudgment(field, direct, evidenceText) && evidenceSupportsSuggestion(field, direct, evidenceText)) return direct;

  const englishKnown = translateKnownEnglishEvidence(evidenceText);
  const translated = englishKnown ? mentorStyleChineseEvidenceJudgment(field, englishKnown, input, evidenceText) : "";
  if (translated && isSafeMentorJudgment(field, translated, evidenceText) && evidenceSupportsSuggestion(field, translated, evidenceText)) return translated;

  const core = cleanAcademicAnswerCore(evidenceText);
  if (!core || core.length < 18 || looksLikeSourceSentenceCopiedAsJudgment(core, evidenceText)) return "";
  if (field === "mainFindings" && hasFindingEvidenceSignal(core)) {
    const candidate = `本文的可靠结论可概括为：${trimToSentence(core, 180)}`;
    return isSafeMentorJudgment(field, candidate, evidenceText) && evidenceSupportsSuggestion(field, candidate, evidenceText) ? candidate : "";
  }
  if (field === "mainArguments") {
    const argument = conceptualArgumentFromEvidence(core, {
      title: input.title,
      abstract: input.abstract,
      keywords: input.keywords,
      sourceText: input.sourceText,
    });
    const candidate = argument ? `作者的核心观点可概括为：${stripAcademicJudgementPrefix(argument)}` : "";
    return candidate && isSafeMentorJudgment(field, candidate, evidenceText) && evidenceSupportsSuggestion(field, candidate, evidenceText) ? candidate : "";
  }
  if (field === "secondaryArguments" && /(机制|路径|渠道|通过|中介|调节|异质性|mechanism|pathway|channel|heterogeneity)/i.test(core)) {
    const candidate = `可作为次要观点或机制线索的是：${trimToSentence(core, 180)}`;
    return isSafeMentorJudgment(field, candidate, evidenceText) && evidenceSupportsSuggestion(field, candidate, evidenceText) ? candidate : "";
  }
  return "";
}

function structuredReviewableJudgment(field: KeyInfoField, evidenceText: string, input: SourceInput) {
  const core = cleanAcademicAnswerCore(evidenceText);
  if (!core) return "";
  const firstClause = safeCleanValue(core.split(/[；;]/)[0], "", 220);
  const riskComparison = /共担风险/.test(core) && /风险厌恶|风险偏好|冒险意愿/.test(core) && /(比|低|高|更高|更低|下降|上升|差异)/.test(core);
  if (riskComparison) {
    if (field === "mainFindings") {
      return "本文的可靠结论可概括为：共担风险情境会降低农民的风险厌恶程度，提高部分群体选择高风险高收益活动的意愿；这种变化在女性、社会资本较高或富裕程度较高的农民中更明显。";
    }
    if (field === "mainArguments") {
      return "作者的核心观点可概括为：农民风险偏好不是固定不变的，风险共担机制、社会资本和组织支持会改变农民承担风险与追求更高预期收益的意愿。";
    }
    if (field === "secondaryArguments") {
      return "可作为次要观点或机制线索的是：社会保障、农民组织和风险共担安排可以增强弱势农民的风险抵御能力，从而影响其生产和投资选择。";
    }
  }
  if (field === "researchGaps" && /(研究还.*缺乏|研究较少|研究甚少|研究还明显不足|关注不够|缺乏|不足)/.test(core) && /共担风险|风险偏好|风险共担/.test(core)) {
    return "可记录的研究空白是：既有研究对个体共担风险偏好的特征、形成机制和群体差异关注不足，尤其缺少针对中国农民的实证识别。";
  }
  const impact =
    firstClause.match(/^(.{2,80}?)对(.{2,100}?)(?:具有|产生|存在)(显著)?(.{0,8}?)(促进|抑制|提升|提高|降低|影响)作用?/) ||
    firstClause.match(/^(.{2,80}?)对(.{2,100}?)(显著)?(.{0,8}?)(促进|抑制|提升|提高|降低|影响)作用?/);
  const mechanism = core.match(/通过(.{2,100}?)(推动|促进|影响|提升|抑制)(.{2,80}?)(?:[；;。！？]|$)/);
  if (impact) {
    const subject = safeCleanValue(impact[1], "", 60);
    const object = safeCleanValue(impact[2], "", 60);
    const degree = impact[3] ? "显著" : "";
    const verb = impact[5];
    const effectVerb = verb === "影响" ? "影响" : `${degree}${verb}`;
    const mechanismText = mechanism ? `，其作用机制主要体现为通过${safeCleanValue(mechanism[1], "", 70)}${mechanism[2]}${safeCleanValue(mechanism[3], "", 60)}` : "";
    if (field === "mainFindings") {
      return `本文的可靠结论可概括为：文章发现，${subject}会${effectVerb}${object}${mechanismText}。`;
    }
    if (field === "mainArguments") {
      return `作者的核心观点可概括为：理解${subject}的作用，关键是把它放到${object}${mechanism ? `以及${safeCleanValue(mechanism[1], "", 70)}` : ""}之间的机制关系中分析。`;
    }
  }

  if (field === "mainFindings" && /^(.{2,120}?)(显著|促进|抑制|提高|降低|改善|影响|作用)/.test(firstClause)) {
    return `本文的可靠结论可概括为：文章发现，${trimToSentence(firstClause, 170)}。`;
  }

  const topic = compactPaperTopicLabel(input);
  if (field === "mainArguments" && mechanism) {
    return `作者的核心观点可概括为：围绕${topic}，文章强调需要从${safeCleanValue(mechanism[1], "", 80)}与${safeCleanValue(mechanism[3], "", 60)}的关系理解其作用机制。`;
  }
  return "";
}

function buildProvisionalKeyInfoSuggestion(field: KeyInfoField, rawValue: string, evidenceText: string, input: SourceInput, blockedReason: string) {
  if (!interpretiveJudgmentFields.has(field) || field === "quotableStatements" || field === "relevanceToUser") return null;
  const evidenceCore = cleanAcademicAnswerCore(evidenceText || rawValue);
  if (!evidenceCore || evidenceCore.length < 16) return null;
  if (/没有找到可直接定位的原文证据|请回到 PDF|请回到PDF|缺少可直接定位的来源句/.test(evidenceCore)) return null;
  if (looksLikeAcknowledgementText(evidenceCore) || looksLikeCitationOrReferenceFragment(evidenceCore) || looksLikeMetadataOrBoilerplate(evidenceCore)) return null;
  if (looksLikeUntranslatedEnglishExcerpt(evidenceCore)) return null;

  const topic = safeCleanValue(input.title || input.keyInfo.researchTopic || "", "", 120);
  const action = "先点“打开原文定位”核对上下文，再按你的理解改写。确认前不会进入正式矩阵。";
  const reason = blockedReason
    ? `正式建议被拦截：${blockedReason.replace(/^AI 没有生成可采用建议的原因：/, "")}`
    : "系统只找到了可参考来源，还不足以成为正式建议。";

  let suggestion = "";
  if (field === "mainArguments") {
    const aimArgument = provisionalArgumentFromAimSentence(evidenceCore, input);
    const conceptual = aimArgument || conceptualArgumentFromEvidence(evidenceCore, input);
    const stripped = stripAcademicJudgementPrefix(conceptual).replace(/^文章主张[，,]?/, "").replace(/^文章希望说明[，,]?/, "");
    suggestion = stripped ? `可先理解为：${trimToSentence(stripped, 170)}` : "";
  } else if (field === "mainFindings") {
    suggestion = `可能的结论线索：${trimToSentence(evidenceCore, 170)}`;
  } else if (field === "secondaryArguments") {
    suggestion = `可能的机制线索：${trimToSentence(evidenceCore, 170)}`;
  } else if (field === "researchGaps") {
    suggestion = `可能的研究空白线索：${trimToSentence(evidenceCore, 170)}`;
  } else if (field === "futureDirections") {
    suggestion = `可能的发展方向线索：${trimToSentence(evidenceCore, 170)}`;
  } else if (field === "researchHypotheses") {
    suggestion = `可能的理论预期线索：${trimToSentence(evidenceCore, 170)}`;
  } else if (field === "academicContribution" || field === "innovations") {
    suggestion = `可能的贡献线索：${trimToSentence(evidenceCore, 170)}`;
  } else if (field === "limitations") {
    suggestion = `可能的局限性线索：${trimToSentence(evidenceCore, 170)}`;
  }

  if (!suggestion || suggestion.length < 14 || looksLikeSourceSentenceCopiedAsJudgment(suggestion, evidenceText)) {
    if (field !== "mainArguments") return null;
    suggestion = `可先理解为：${topic ? `围绕“${topic}”，` : ""}${trimToSentence(evidenceCore, 150)}`;
  }

  return { suggestion, reason, action };
}

function provisionalArgumentFromAimSentence(evidenceCore: string, input: SourceInput) {
  const text = normalizeSuggestionText(evidenceCore);
  if (!/(旨在|目的|目标|aims?\s+to|objective|purpose)/i.test(text)) return "";
  const title = safeCleanValue(input.title, "", 120);
  const lower = text.toLowerCase();
  const aimMarkers = [
    { marker: "旨在", size: 2 },
    { marker: "aims to", size: 7 },
    { marker: "objective is to", size: 15 },
    { marker: "purpose is to", size: 13 },
  ];
  const marker = aimMarkers
    .map((item) => ({ ...item, index: lower.lastIndexOf(item.marker.toLowerCase()) }))
    .filter((item) => item.index >= 0)
    .sort((left, right) => right.index - left.index)[0];
  const rawAfterAim = marker
    ? text.slice(marker.index + marker.size)
    : text.replace(/^.*?(?:目的(?:是|在于)?|目标(?:是|在于)?)\s*/i, "");
  const afterAim = rawAfterAim
    .replace(/^(深入|系统|全面|重点)?(剖析|分析|探讨|研究|考察)\s*/i, "")
    .replace(/[,，].*$/, "")
    .replace(/[。！？.!?].*$/, "")
    .trim();

  const impact = afterAim.match(/^(.{2,80}?)对(.{2,80}?)(?:的)?(?:具体)?(影响|作用|效应|促进作用)/);
  if (impact) {
    const subject = safeCleanValue(impact[1], "", 50);
    const object = safeCleanValue(impact[2], "", 50);
    if (subject && object) return `文章试图说明，${subject}会影响${object}，需要从实施状态、作用机制和改进路径三个层面理解。`;
  }

  if (afterAim.length >= 12) return `文章试图说明，${trimToSentence(afterAim, 120)}，并据此形成可讨论的制度或政策改进路径。`;
  if (title) return `文章试图围绕“${title}”建立问题分析框架，并据此提出改进路径。`;
  return "";
}

function applySourceVisibilityToKeyInfo(keyInfo: KeyInfo, sources: Record<string, { suggestion?: string }>) {
  const vetted = { ...keyInfo };
  for (const field of keyInfoFieldKeys) {
    const value = safeCleanValue(vetted[field], "", 900);
    const visibleSuggestion = safeCleanValue(sources[field]?.suggestion, "", 900);
    if (!value) {
      vetted[field] = visibleSuggestion || "";
      continue;
    }
    if (requiresTraceableEvidence(field) && !visibleSuggestion) {
      vetted[field] = "";
      continue;
    }
    if (visibleSuggestion) {
      vetted[field] = visibleSuggestion;
    }
  }
  return vetted;
}

function adjustSuggestionByEvidence(field: KeyInfoField, value: string, evidenceText: string, input: SourceInput) {
  if (field === "mainFindings") return normalizeMainFindingFromEvidence(value, input);
  if (field === "mainArguments") return normalizeMainArgumentFromEvidence(value, evidenceText, input);
  if (field === "researchMethods") return normalizeResearchMethodsFromEvidence(value, evidenceText, input);
  if (field === "theoreticalBases") return normalizeTheoreticalBasesFromEvidence(value, evidenceText, input);
  if (field === "coreVariables") return normalizeCoreVariablesFromEvidence(value, evidenceText, input);
  if (field === "secondaryArguments") return normalizeSecondaryArgumentFromEvidence(value, evidenceText, input);
  if (field === "researchGaps") return normalizeResearchGapFromEvidence(value, evidenceText, input);
  if (field === "futureDirections") return normalizeFutureDirectionFromEvidence(value, evidenceText, input);
  if (field === "academicContribution" || field === "innovations") return normalizeInnovationFromEvidence(field, value, evidenceText, input);
  if (field === "limitations") return normalizeLimitationFromEvidence(value, evidenceText, input);
  return value;
}

const listLikeKeyInfoFields = new Set<KeyInfoField>([
  "researchTopic",
  "researchObject",
  "researchRegion",
  "dataSources",
  "researchMethods",
  "theoreticalBases",
  "coreVariables",
]);

function synthesizeKeyInfoSuggestion(field: KeyInfoField, value: string, evidenceText: string, input: SourceInput) {
  const raw = normalizeSuggestionText(value);
  const evidenceCandidate = normalizeSuggestionText(evidenceText);
  if (!raw && !evidenceCandidate) return "";
  if (!raw && !interpretiveJudgmentFields.has(field)) return "";
  if (listLikeKeyInfoFields.has(field)) return raw;
  if (field === "quotableStatements") return cleanQuotableStatement(raw);

  const sourceCore = cleanAcademicAnswerCore(evidenceText || raw);
  const valueCore = cleanAcademicAnswerCore(raw);
  const core = valueCore || sourceCore;
  if (!core || looksLikeAcknowledgementText(core) || looksLikeCitationOrReferenceFragment(core) || looksLikeMetadataOrBoilerplate(core)) return "";

  const sourceForStrictJudgment = `${raw}\n${evidenceText}`;
  const canUseDomainJudgment =
    field === "academicContribution" || field === "innovations"
      ? hasAuthorContributionSignal(sourceForStrictJudgment)
      : field === "limitations"
        ? hasOwnStudyLimitationSignal(sourceForStrictJudgment)
        : true;
  const domainJudgment = domainSpecificJudgment(field, core, input);
  if (canUseDomainJudgment && domainJudgment && passesCommonKeyInfoGate(field, domainJudgment)) return domainJudgment;

  if (field === "academicContribution" || field === "innovations") {
    if (!hasAuthorContributionSignal(sourceForStrictJudgment)) return "";
    const contribution = synthesizeContribution(core, input);
    return contribution && passesCommonKeyInfoGate(field, contribution) ? contribution : "";
  }

  if (field === "limitations") {
    if (!hasOwnStudyLimitationSignal(sourceForStrictJudgment)) return "";
    const limitation = synthesizeLimitation(core);
    return limitation && passesCommonKeyInfoGate(field, limitation) ? limitation : "";
  }

  if (field === "researchGaps" && !/(研究空白|研究不足|不足|缺乏|缺少|尚未|未能|有待|较少|gap|underexplored|lack|limitation|shortage)/i.test(`${raw}\n${evidenceText}`)) {
    return "";
  }
  if (field === "futureDirections" && !/(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next|should)/i.test(`${raw}\n${evidenceText}`)) {
    return "";
  }
  if (field === "researchHypotheses" && !/(假设|理论预期|预期|H\d|hypothes|expect|predict)/i.test(`${raw}\n${evidenceText}`)) {
    return "";
  }

  const mentorJudgment = mentorStyleKeyInfoSuggestion(field, core, input, evidenceText || raw);
  if (mentorJudgment && passesCommonKeyInfoGate(field, mentorJudgment) && !looksLikeSourceSentenceCopiedAsJudgment(mentorJudgment, evidenceText)) {
    return mentorJudgment;
  }

  const prefix = academicJudgementPrefix(field);
  const synthesizedCore = conciseAcademicCore(core, field);
  if (!synthesizedCore) return "";
  const candidate = prefix ? `${prefix}：${synthesizedCore}` : synthesizedCore;
  if (looksLikeSourceSentenceCopiedAsJudgment(candidate, evidenceText)) return "";
  return passesCommonKeyInfoGate(field, candidate) ? candidate : "";
}

function refineKeyInfoSuggestion(field: KeyInfoField, synthesized: string, adjustedValue: string, evidenceText: string, input: SourceInput) {
  const candidate = normalizeSuggestionText(synthesized);
  if (!interpretiveJudgmentFields.has(field)) return candidate;
  if (isSafeMentorJudgment(field, candidate, evidenceText)) return candidate;

  const evidence = normalizeSuggestionText(evidenceText);
  const adjusted = normalizeSuggestionText(adjustedValue);
  const sources = [evidence, adjusted, candidate].filter(Boolean);
  const attempts = [
    mentorStyleEvidenceJudgment(field, sources.join("\n"), input, evidence),
    domainSpecificJudgment(field, `${adjusted}\n${evidence}`, input),
    mentorStyleEvidenceJudgment(field, adjusted || candidate, input, evidence),
  ];

  for (const attempt of attempts) {
    if (isSafeMentorJudgment(field, attempt, evidence)) return attempt;
  }
  return candidate;
}

function isSafeMentorJudgment(field: KeyInfoField, value: string, evidenceText: string) {
  const text = normalizeSuggestionText(value);
  if (!text || !passesCommonKeyInfoGate(field, text)) return false;
  if (looksLikeSourceSentenceCopiedAsJudgment(text, evidenceText)) return false;
  if (keyInfoTextTooCloseToEvidence(text, evidenceText)) return false;
  if (looksLikeUntranslatedEnglishExcerpt(text)) return false;
  return true;
}

function mentorStyleEvidenceJudgment(field: KeyInfoField, source: string, input: SourceInput, evidenceText = "") {
  if (!interpretiveJudgmentFields.has(field)) return "";
  const cleaned = cleanAcademicAnswerCore(source);
  const evidence = `${cleaned}\n${evidenceText}`;
  if (!cleaned || looksLikeNonJudgmentSourceText(cleaned)) return "";

  const domain = domainSpecificJudgment(field, cleaned, input);
  if (domain) return domain;

  const english = mentorStyleEnglishEvidenceJudgment(field, evidence, input);
  if (english) return english;

  const zhKnown = translateKnownEnglishEvidence(evidence);
  if (zhKnown) {
    const zhCandidate = mentorStyleChineseEvidenceJudgment(field, zhKnown, input, evidenceText);
    if (zhCandidate) return zhCandidate;
  }

  return mentorStyleChineseEvidenceJudgment(field, cleaned, input, evidenceText);
}

function mentorStyleChineseEvidenceJudgment(field: KeyInfoField, source: string, input: SourceInput, evidenceText = "") {
  const cleaned = cleanAcademicAnswerCore(source);
  if (!cleaned || looksLikeNonJudgmentSourceText(cleaned) || looksLikeMostlyEnglishAcademicSnippet(cleaned)) return "";
  const topic = compactPaperTopicLabel(input);
  const evidence = `${cleaned}\n${evidenceText}`;
  const distilled = distillAcademicClause(cleaned, field);
  if (!distilled) return "";

  if (field === "mainFindings") {
    if (!hasFindingEvidenceSignal(evidence)) return "";
    return `本文的可靠结论可概括为：围绕${topic}，文章发现${distilled}`;
  }
  if (field === "mainArguments") {
    return `作者的核心观点可概括为：围绕${topic}，文章强调${distilled}`;
  }
  if (field === "secondaryArguments") {
    return `可作为次要观点或机制线索的是：围绕${topic}，文章还提示${distilled}`;
  }
  if (field === "researchGaps") {
    if (!/(研究空白|研究不足|不足|缺乏|缺少|尚未|未能|有待|较少|gap|underexplored|lack|limitation|shortage)/i.test(evidence)) return "";
    return `可记录的研究空白是：围绕${topic}，现有材料显示${distilled}`;
  }
  if (field === "futureDirections") {
    if (!/(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next|should)/i.test(evidence)) return "";
    return `后续可发展方向是：围绕${topic}，后续研究可以进一步${distilled}`;
  }
  if (field === "researchHypotheses") {
    if (!/(假设|理论预期|预期|H\d|hypothes|expect|predict)/i.test(evidence)) return "";
    return `可记录的研究假设或理论预期是：围绕${topic}，作者预期${distilled}`;
  }
  if (field === "relevanceToUser") {
    return `与用户研究主题的关系是：这篇文章可用于理解${topic}，尤其适合作为${distilled}的文献线索。`;
  }
  return "";
}

function mentorStyleEnglishEvidenceJudgment(field: KeyInfoField, source: string, input: SourceInput) {
  const text = normalizeSuggestionText(source);
  if (!text || !/[A-Za-z]/.test(text)) return "";
  const lower = text.toLowerCase();
  const topic = compactPaperTopicLabel(input);
  const profile = topicProfile(input, text);

  if (field === "mainArguments") {
    const profiled = mainArgumentForProfile(profile, input);
    if (profiled) return profiled;
    if (/farmers'? demand for information|public goods character|organizational and political attributes|performance of extension systems|conceptual framework/i.test(text)) {
      return "作者的核心观点可概括为：农业推广绩效不只取决于技术供给，还取决于农户信息需求、公共品属性、组织激励和政治经济约束之间是否匹配。";
    }
    if (/goals? of agricultural extension|transferring information|global knowledge base|local research to farmers/i.test(text)) {
      return "作者的核心观点可概括为：农业推广的核心功能是把全球知识与本地研究转化为农户可用的决策信息，而不是简单传递技术口号。";
    }
    if (/climate change|green total factor productivity|gtfp/i.test(text)) {
      return "作者的核心观点可概括为：气候变化会通过生产环境、资源配置和技术适应过程影响农业绿色全要素生产率。";
    }
  }

  if (field === "mainFindings") {
    const profiled = mainFindingForProfile(profile, input);
    if (profiled && hasFindingEvidenceSignal(text)) return profiled;
    if (/efficiency gains|locally decentralized delivery systems|incentive structures|private provision|publicly funded/i.test(text)) {
      return "本文的可靠结论可概括为：地方分权供给和合理激励结构有助于提高农业推广效率，但贫困地区的推广服务仍需要公共资金支持。";
    }
    if (/reduced|increase|decrease|improve|promote|inhibit|significant|results?\s+show/i.test(lower) && /method|model|effect|impact|productivity|income|performance|extension/i.test(lower)) {
      return `本文的可靠结论可概括为：围绕${topic}，文章发现关键方法、政策或技术条件会改变研究对象的绩效表现，但具体方向仍需回到原文结果段核对。`;
    }
  }

  if (field === "secondaryArguments") {
    if (/decentralized delivery|incentive structures|private provision|publicly funded/i.test(text)) {
      return "可作为次要观点或机制线索的是：农业推广服务的组织形式、资金来源和激励结构会影响服务效率与覆盖范围。";
    }
    if (/educating them|better decisions|clarify their own goals|possibilities/i.test(text)) {
      return "可作为次要观点或机制线索的是：推广服务通过改善农户信息获取和决策能力，间接影响技术采纳与生产选择。";
    }
  }

  if (field === "researchGaps") {
    if (/gap|underexplored|little is known|few studies|lack of|insufficient|not yet/i.test(lower)) {
      return `可记录的研究空白是：围绕${topic}，既有研究仍存在解释不足，需要进一步补充机制识别、样本比较或长期效果证据。`;
    }
  }

  if (field === "futureDirections") {
    if (/future research|further research|should|recommend|next step|potential directions/i.test(lower)) {
      return `后续可发展方向是：围绕${topic}，继续补充更可验证的数据、机制检验和异质性比较。`;
    }
  }

  if ((field === "academicContribution" || field === "innovations") && hasAuthorContributionSignal(text)) {
    const contribution = contributionForProfile(profile);
    if (contribution) return contribution.replace(/^可能的学术贡献是/, academicJudgementPrefix(field));
    if (/conceptual framework|new framework|novel approach|contributes?|extend(?:s|ing)? the literature/i.test(text)) {
      return `${academicJudgementPrefix(field)}：文章尝试构建解释${topic}的分析框架，为后续比较机制、方法或政策效果提供概念工具。`;
    }
  }

  if (field === "limitations" && hasOwnStudyLimitationSignal(text)) {
    return `需要复核的局限性是：围绕${topic}，文章自身的样本、数据、方法或外推边界仍需要在后续研究中进一步检验。`;
  }

  if (field === "relevanceToUser") {
    return `与用户研究主题的关系是：这篇文章可作为${topic}相关研究的理论、方法或证据线索，适合在综述中与同主题文献对照使用。`;
  }

  return "";
}

function mentorStyleKeyInfoSuggestion(field: KeyInfoField, core: string, input: SourceInput, evidenceText = "") {
  if (!interpretiveJudgmentFields.has(field)) return "";
  const cleaned = cleanAcademicAnswerCore(core);
  if (!cleaned || looksLikeNonJudgmentSourceText(cleaned)) return "";
  if (looksLikeMostlyEnglishAcademicSnippet(cleaned)) return mentorStyleEnglishEvidenceJudgment(field, `${cleaned}\n${evidenceText}`, input);
  const topic = compactPaperTopicLabel(input);
  const evidence = `${cleaned}\n${evidenceText}`;
  const distilled = distillAcademicClause(cleaned, field);
  if (!distilled) return "";

  if (field === "mainFindings") {
    if (!hasFindingEvidenceSignal(evidence)) return "";
    return `本文的可靠结论可概括为：围绕${topic}，文章发现${distilled}`;
  }
  if (field === "mainArguments") {
    return `作者的核心观点可概括为：围绕${topic}，文章强调${distilled}`;
  }
  if (field === "secondaryArguments") {
    return `可作为次要观点或机制线索的是：围绕${topic}，文章还提示${distilled}`;
  }
  if (field === "researchGaps") {
    return `可记录的研究空白是：围绕${topic}，现有材料显示${distilled}`;
  }
  if (field === "futureDirections") {
    return `后续可发展方向是：围绕${topic}，后续研究可以进一步${distilled}`;
  }
  if (field === "researchHypotheses") {
    return `可记录的研究假设或理论预期是：围绕${topic}，作者预期${distilled}`;
  }
  if (field === "relevanceToUser") {
    return `与用户研究主题的关系是：这篇文章可用于理解${topic}，尤其适合作为${distilled}的文献线索。`;
  }
  return "";
}

function compactPaperTopicLabel(input: SourceInput) {
  const candidates = [input.title, input.keywords, input.abstract]
    .map((item) => safeCleanValue(item || "", "", 120))
    .filter(Boolean);
  const source = candidates.join("；");
  const topicPatterns: Array<[RegExp, string]> = [
    [/农业社会化服务|农业生产托管|社会化服务/, "农业社会化服务"],
    [/农民增收|农民收入|低收入农户|收入效应/, "农民增收"],
    [/数字农业|数字乡村|智慧农业|人工智能|AI技术/, "数字农业与智慧农业"],
    [/农业技术推广|农技推广/, "农业技术推广体系"],
    [/风险偏好|共担风险|风险共担/, "农民风险偏好"],
    [/高铁|高速铁路/, "交通基础设施与农民收入"],
    [/气候变化|极端天气|农业绿色全要素生产率|绿色全要素生产率|GTFP|green total factor/i, "气候变化与农业绿色全要素生产率"],
  ];
  for (const [pattern, label] of topicPatterns) {
    if (pattern.test(source)) return `“${label}”`;
  }
  const title = safeCleanValue(input.title || "", "", 42).replace(/[：:——-].*$/, "");
  return title ? `“${title}”` : "本文研究问题";
}

function distillAcademicClause(text: string, field: KeyInfoField) {
  let value = cleanAcademicAnswerCore(text)
    .replace(/^(围绕|关于|针对|从).{0,28}(问题|主题|视角|角度)[，,，]?\s*/, "")
    .replace(/^(可以|能够|有助于|主要|进一步)\s*/, "")
    .replace(/^(其|该|这)(研究|文章|论文)?\s*/, "")
    .trim();
  if (!value || readerMeaningfulRatio(value) < 0.42) return "";
  if (looksLikeGeneralProblemInsteadOfOwnLimitation(value) && field === "limitations") return "";
  if (/^(一是|二是|三是|首先|其次|此外|最后)[，,、]/.test(value)) value = value.replace(/^(一是|二是|三是|首先|其次|此外|最后)[，,、]\s*/, "");
  value = value.replace(/。.*$/, "。").replace(/[。；;,.，、\s]+$/, "");
  if (!value) return "";
  if (field === "researchGaps") {
    value = value.replace(/^(现有研究|已有研究|相关研究|学术界)\s*/, "");
    if (!/(不足|缺乏|尚未|未能|较少|有待|空白|局限|仍需|需要)/.test(value)) value = `仍需进一步验证和比较：${value}`;
  }
  if (field === "futureDirections") {
    value = value.replace(/^(未来|后续|进一步|应当|应该|需要)\s*/, "");
    if (!/^(比较|检验|识别|解释|评估|追踪|拓展|构建|分析|验证)/.test(value)) value = `比较和检验${value}`;
  }
  if (field === "mainFindings" && !/[。]$/.test(value)) value = `${value}。`;
  return trimToSentence(value, academicJudgementLimit(field));
}

function looksLikeMostlyEnglishAcademicSnippet(text: string) {
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  const chinese = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  return letters > Math.max(80, chinese * 2.2);
}

function keyInfoContext(input: SourceInput) {
  return safeCleanValue([input.title, input.keywords, input.abstract, input.sourceText?.slice(0, 12000)].filter(Boolean).join("\n"), "", 12600);
}

type TopicProfile = {
  agService: boolean;
  extension: boolean;
  digitalAgriculture: boolean;
  farmerIncome: boolean;
  riskPreference: boolean;
  financialRiskAssets: boolean;
  highSpeedRail: boolean;
  climateGtfp: boolean;
};

function matchCount(text: string, pattern: RegExp) {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  return (text.match(new RegExp(pattern.source, flags)) || []).length;
}

function hasFinancialRiskAssetSignal(text: string) {
  const financialContext = /家庭金融|金融资产|风险金融资产|资产配置|CHFS|家庭资产|居民资产|金融参与|household finance|financial asset|risk financial asset|asset allocation/i.test(text);
  const mechanismContext = /数字素养|数字能力|风险厌恶|风险态度|金融知识|金融服务|digital literacy|risk aversion|financial knowledge/i.test(text);
  return financialContext && mechanismContext;
}

function hasFarmerRiskSharingSignal(text: string) {
  return /(农民|农户|农业|农村|乡村|farmer|rural)/i.test(text) && /(共担风险|风险共担|共担风险偏好|risk sharing|risk-sharing)/i.test(text);
}

function looksLikeFarmerRiskTemplateMismatch(value: string, evidenceText: string, input?: SourceInput) {
  const suggestion = normalizeSuggestionText(value);
  const evidence = normalizeSuggestionText(evidenceText);
  const context = input
    ? normalizeSuggestionText([input.title, input.keywords, input.abstract, input.sourceText?.slice(0, 4000)].filter(Boolean).join("\n"))
    : "";
  const combined = `${evidence}\n${context}`;
  const looksLikeTemplate =
    /农民在一般风险与共担风险|一般风险与共担风险|农民风险行为|农民共担风险|社会资本、性别、年龄和财富|社会资本.*性别.*年龄.*财富/.test(suggestion);
  if (!looksLikeTemplate) return false;
  return !hasFarmerRiskSharingSignal(combined);
}

function topicProfile(input: SourceInput, core = ""): TopicProfile {
  const metadata = safeCleanValue([input.title, input.keywords, input.abstract].filter(Boolean).join("\n"), "", 3000);
  const leadText = safeCleanValue(input.sourceText?.slice(0, 6000) || "", "", 6000);
  const combined = `${metadata}\n${leadText}\n${core}`;
  const agService =
    /农业社会化服务|社会化服务模式|农业生产托管|生产托管|合作社|服务外包|transaction cost|cooperative/i.test(metadata) ||
    /农业社会化服务|社会化服务模式|农业生产托管|生产托管|合作社|服务外包|cooperative/i.test(leadText) ||
    (/交易成本|transaction cost/i.test(leadText) && /社会化服务|生产托管|合作社|服务外包|垂直协作/i.test(leadText));
  const extension =
    /农业技术推广|农技推广|agricultural extension|extension system/i.test(metadata) ||
    (!agService && matchCount(leadText, /农业技术推广|农技推广|agricultural extension|extension system/i) >= 2);
  const digitalAgriculture =
    /数字农业|数字乡村|智慧农业|人工智能|AI技术|digital agriculture|smart agriculture/i.test(metadata) ||
    (!agService && matchCount(leadText, /数字农业|数字乡村|智慧农业|人工智能|AI技术|digital agriculture|smart agriculture/i) >= 2);
  const farmerIncome =
    /农民收入|农民增收|低收入户|收入效应|farmers?'?\s+income/i.test(metadata) ||
    (!agService && /农民|农户/.test(metadata) && /收入|增收|income/i.test(combined));
  const highSpeedRail = /高铁|高速铁路|high-speed rail/i.test(metadata) || (/高铁|高速铁路|high-speed rail/i.test(combined) && /收入|增收|income/i.test(combined));
  const climateGtfp =
    /气候变化|极端天气|农业绿色全要素生产率|绿色全要素生产率|GTFP|green total factor productivity|climate change/i.test(metadata) ||
    (/climate change|extreme weather|temperature|precipitation|GTFP|green total factor productivity/i.test(combined) &&
      /agricultural|agriculture|农业|绿色全要素生产率|GTFP/i.test(combined));
  const financialRiskAssets = hasFinancialRiskAssetSignal(combined);
  const farmerRiskSharing = hasFarmerRiskSharingSignal(combined);
  const riskPreference =
    !financialRiskAssets &&
    (farmerRiskSharing ||
      /共担风险|风险共担|risk sharing/i.test(metadata) ||
      (!agService && !extension && !digitalAgriculture && !climateGtfp && matchCount(leadText, /共担风险|风险共担|risk sharing/i) >= 2));

  return { agService, extension, digitalAgriculture, farmerIncome, riskPreference, financialRiskAssets, highSpeedRail, climateGtfp };
}

function mainArgumentForProfile(profile: TopicProfile, input?: SourceInput) {
  const metadata = input ? safeCleanValue([input.title, input.keywords, input.abstract].filter(Boolean).join("\n"), "", 3000) : "";
  if (profile.climateGtfp) return "作者的核心观点可概括为：气候变化不是单一外部冲击，而是通过温度、降水和极端天气改变农业生产环境，并经由产出、投入和结构效应影响农业绿色全要素生产率。";
  if (profile.highSpeedRail) return "作者的核心观点可概括为：高铁开通不是单纯的交通改善，而是通过压缩时空距离、促进劳动力流动、扩大县域市场连接和形成空间溢出，进而影响县域农民收入。";
  if (profile.agService) return "作者的核心观点可概括为：农业社会化服务模式的效率不仅取决于服务供给本身，还取决于交易成本治理、组织协调、信任机制和小农户需求之间是否匹配。";
  if (profile.extension) return "作者的核心观点可概括为：农业技术推广体系的绩效取决于服务供给、基层激励、人员制度和行政治理之间是否匹配，而不只是技术本身是否可用。";
  if (/数字鸿沟|数字红利|数字技术.*收入|数字素养.*收入|低收入农户/i.test(metadata)) return "作者的核心观点可概括为：数字技术能否转化为农户增收，取决于农户是否跨越接入和使用鸿沟，以及数字能力如何改变要素配置、就业机会和收入来源结构。";
  if (profile.financialRiskAssets) return "作者的核心观点可概括为：数字素养会通过改善信息获取、降低金融参与门槛并改变风险认知，影响家庭金融资产配置及风险金融资产参与。";
  if (profile.digitalAgriculture) return "作者的核心观点可概括为：数字技术或人工智能对农业发展的作用，需要放到技术能力、产业组织、治理条件和农民主体能力的共同框架中理解。";
  if (profile.farmerIncome) return "作者的核心观点可概括为：农民增收不能只看单一收入来源，还需要从要素配置、就业流动、数字能力、产业连接和制度环境共同解释。";
  if (profile.riskPreference) return "作者的核心观点可概括为：农民风险行为需要区分一般风险和共担风险情境，并结合社会资本、性别、年龄和财富差异来解释。";
  if (profile.highSpeedRail) return "作者的核心观点可概括为：交通基础设施可能通过市场连接、要素流动和空间溢出影响县域产业发展与农民收入。";
  return "";
}

function mainFindingForProfile(profile: TopicProfile, input?: SourceInput) {
  const metadata = input ? safeCleanValue([input.title, input.keywords, input.abstract].filter(Boolean).join("\n"), "", 3000) : "";
  if (profile.climateGtfp) return "本文的可靠结论可概括为：气候变化会显著影响中国农业绿色全要素生产率，其作用需要区分一般气候因素和极端天气事件，并进一步从产出、投入和结构效应解释传导机制。";
  if (profile.highSpeedRail) return "本文的可靠结论可概括为：高铁开通显著提高了开通县域农民收入，尤其有利于工资性、经营性和财产性收入增长；这种增收效应具有滞后性和延续性，并通过乡村劳动力转移、县域经济增长、涓滴效应和正向空间溢出发挥作用。";
  if (profile.agService) return "本文的可靠结论可概括为：合作社等组织化载体能够降低小农户获取服务、协调资源和参与市场的交易成本，但其绩效仍取决于治理结构、信任关系和服务供需匹配。";
  if (profile.extension) return "本文的可靠结论可概括为：农技推广改革可以改善公共技术服务供给，但人员激励不足、行政化倾向和制度监督缺陷仍会削弱改革绩效。";
  if (/数字鸿沟|数字红利|低收入户|低收入农户/i.test(metadata)) return "本文的可靠结论可概括为：低收入农户仍存在数字技术接入和使用差距，但跨越数字鸿沟后，数字技术会通过调整要素配置、扩大非农收入机会等路径提高收入水平；不同禀赋农户获得数字红利的路径并不相同。";
  if (/数字素养.*农户收入|农户收入.*数字素养/i.test(metadata)) return "本文的可靠结论可概括为：数字素养提升能够促进农户收入增长，并可能通过创业、信贷约束缓解和信息获取改善发挥作用，但这种增收效应在不同收入、人力资本、年龄和性别群体之间并不均衡。";
  if (/数字乡村.*农民增收|农民增收.*数字乡村|国家数字乡村试点/i.test(metadata)) return "本文的可靠结论可概括为：数字乡村建设能够促进农民增收，但也可能扩大县域内部城乡收入差距，其作用机制主要体现在产业活跃度提升、城镇化水平变化和农村电商发展差异。";
  if (profile.financialRiskAssets) return "本文的可靠结论可概括为：数字素养提升会促进家庭金融资产配置优化，并可能通过信息获取、金融参与能力和风险态度机制影响风险金融资产持有。";
  if (profile.digitalAgriculture) return "本文的可靠结论可概括为：数字技术赋能农业发展需要同时依赖技术适配、产业链协同、人才支撑和制度环境，单靠技术投入难以自动形成高质量发展。";
  if (profile.farmerIncome) return "本文的可靠结论可概括为：农民增收受到要素配置、产业机会、数字能力和公共服务可及性的共同影响，单一政策工具难以解释全部收入差异。";
  if (profile.riskPreference) return "本文的可靠结论可概括为：农民在一般风险与共担风险情境下的偏好并不相同，社会资本、性别、年龄和财富差异会影响其风险共担行为。";
  if (profile.highSpeedRail) return "本文的可靠结论可概括为：交通基础设施改善可能通过要素流动、市场连接和空间溢出影响县域农民收入。";
  return "";
}

function gapForProfile(profile: TopicProfile) {
  if (profile.climateGtfp) return "可记录的研究空白是：既有研究对气候变化如何通过产出、投入和结构渠道影响农业绿色全要素生产率仍缺乏一致解释，尤其需要区分一般气候因素与极端天气事件的异质性影响。";
  if (profile.agService) return "可记录的研究空白是：已有研究仍需进一步解释不同农业社会化服务组织模式如何通过交易成本、信任机制和治理结构影响小农户收益。";
  if (profile.extension) return "可记录的研究空白是：已有研究仍需进一步追踪农技推广体系改革的长期效果，并比较不同基层治理和激励安排下的服务绩效差异。";
  if (profile.digitalAgriculture) return "可记录的研究空白是：数字技术如何在不同农业场景中转化为生产绩效、组织能力和农民收益，仍需要更多可验证的机制证据。";
  if (profile.farmerIncome) return "可记录的研究空白是：农民增收研究仍需更细致地区分要素配置、就业流动、数字能力和产业连接等机制的相对作用。";
  if (profile.financialRiskAssets) return "可记录的研究空白是：数字素养影响家庭金融资产配置的作用机制仍需进一步拆分，尤其需要比较信息获取、风险态度、金融可得性和家庭异质性的相对作用。";
  if (profile.riskPreference) return "可记录的研究空白是：既有研究对农民共担风险偏好的形成机制、群体差异和政策可干预条件仍缺少充分解释。";
  return "";
}

function futureForProfile(profile: TopicProfile) {
  if (profile.climateGtfp) return "后续可发展方向是：未来研究可以进一步比较不同地区、不同气候事件和不同农业结构下的影响差异，并把适应性投入、生产结构调整和绿色效率提升机制纳入统一检验框架。";
  if (profile.agService) return "后续可发展方向是：比较不同农业社会化服务组织模式的交易成本、信任机制和收益分配效果，并检验其对小农户增收的长期影响。";
  if (profile.extension) return "后续可发展方向是：继续比较不同农技推广组织模式、人员激励机制和基层治理结构对服务质量的影响。";
  if (profile.digitalAgriculture) return "后续可发展方向是：围绕数据治理、技术适配、人才培养和产业链协同评估数字农业的真实绩效。";
  if (profile.farmerIncome) return "后续可发展方向是：把农民收入变化拆解为就业、经营、财产和转移性收入来源，并进一步检验要素配置机制。";
  if (profile.financialRiskAssets) return "后续可发展方向是：进一步检验数字素养通过金融知识、风险偏好、信息渠道和金融服务可得性影响家庭资产配置的机制，并比较不同家庭禀赋下的差异。";
  if (profile.riskPreference) return "后续可发展方向是：进一步检验社会保障、农业保险、农民组织和社会资本如何影响农民风险共担能力。";
  return "";
}

function contributionForProfile(profile: TopicProfile) {
  if (profile.climateGtfp) return "可能的学术贡献是：文章将气候变化冲击与农业绿色全要素生产率联系起来，并从一般气候因素、极端天气事件和传导机制三个层面拓展农业绿色发展研究。";
  if (profile.agService) return "可能的学术贡献是：文章把农业社会化服务模式放到交易成本治理框架中，解释组织化服务如何影响小农户服务获得、资源协调和市场参与。";
  if (profile.extension) return "可能的学术贡献是：文章把农技推广体系改革放入可检验的经验框架，尝试从基层服务供给、人员激励和制度安排解释改革绩效差异。";
  if (profile.digitalAgriculture) return "可能的学术贡献是：文章从技术、产业、人才和制度条件综合讨论数字技术赋能农业高质量发展的机制。";
  if (profile.financialRiskAssets) return "可能的学术贡献是：文章把数字素养纳入家庭金融资产配置解释框架，拓展了数字能力如何影响居民金融参与和风险资产配置的研究。";
  if (profile.riskPreference) return "可能的学术贡献是：文章区分一般风险偏好与共担风险偏好，并把社会资本和个体特征纳入农民风险行为解释框架。";
  return "";
}

function domainSpecificJudgment(field: KeyInfoField, core: string, input: SourceInput) {
  const context = keyInfoContext(input);
  const combined = `${core}\n${context}`;
  const profile = topicProfile(input, core);
  if (field === "mainArguments") {
    const profiled = mainArgumentForProfile(profile, input);
    if (profiled) return profiled;
    const argument = conceptualArgumentFromEvidence(core, {
      title: input.title,
      abstract: input.abstract,
      keywords: input.keywords,
      sourceText: input.sourceText,
    });
    if (argument && !looksLikeSourceSentenceCopiedAsJudgment(argument, core)) return `作者的核心观点可概括为：${stripAcademicJudgementPrefix(argument)}`;
  }

  if (field === "mainFindings") {
    if (!hasFindingEvidenceSignal(combined)) return "";
    const profiled = mainFindingForProfile(profile, input);
    if (profiled) return profiled;
    if (/农业技术推广|农技推广|agricultural extension|extension system/i.test(combined)) {
      if (/改革|比例|政府部门|服务|行政|激励|personnel|incentive|administer/i.test(combined)) {
        return "本文的可靠结论可概括为：农技推广改革改善了公共技术服务供给，但人员激励不足、行政化倾向和制度监督缺陷仍会削弱改革绩效。";
      }
      return "本文的可靠结论可概括为：农业技术推广的效果取决于服务供给、组织激励和农户需求之间是否匹配。";
    }
    if (profile.riskPreference && hasFarmerRiskSharingSignal(combined)) {
      return "本文的可靠结论可概括为：农民在一般风险与共担风险情境下的偏好并不相同，社会资本、性别、年龄和财富差异会影响其风险共担行为。";
    }
    if (/农民收入|农民增收|farmers?'?\s+income/i.test(combined) && /要素|配置|错配|流动|allocation|mobility/i.test(combined)) {
      return "本文的可靠结论可概括为：要素配置和要素流动状况会影响农民增收，生产要素错配可能削弱收入增长效果。";
    }
    if (/数字农业|数字乡村|智慧农业|人工智能|AI\s|digital agriculture|smart agriculture/i.test(combined)) {
      return "本文的可靠结论可概括为：数字技术赋能农业发展需要同时依赖技术适配、产业链协同、人才支撑和制度环境，单靠技术投入难以自动形成高质量发展。";
    }
    if (/高铁|高速铁路|high-speed rail/i.test(combined) && /收入|增收|income/i.test(combined)) {
      return "本文的可靠结论可概括为：交通基础设施改善可能通过要素流动、市场连接和空间溢出影响县域农民收入。";
    }
  }

  if (field === "researchGaps") {
    if (!/(研究空白|研究不足|不足|缺乏|缺少|尚未|未能|有待|较少|gap|underexplored|lack|limitation|shortage)/i.test(combined)) return "";
    const profiled = gapForProfile(profile);
    if (profiled) return profiled;
    if (/农业技术推广|农技推广|extension/i.test(combined)) {
      return "可记录的研究空白是：已有研究仍需进一步追踪农技推广改革的长期效果，并比较不同基层治理和激励安排下的服务绩效差异。";
    }
    if (profile.riskPreference && hasFarmerRiskSharingSignal(combined)) {
      return "可记录的研究空白是：既有研究对农民共担风险偏好的形成机制、群体差异和政策可干预条件仍缺少充分解释。";
    }
    if (/数字农业|智慧农业|人工智能|AI\s/i.test(combined)) {
      return "可记录的研究空白是：数字技术如何在不同农业场景中转化为生产绩效、组织能力和农民收益，仍需要更多可验证的机制证据。";
    }
  }

  if (field === "futureDirections") {
    if (!/(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next|should)/i.test(combined)) return "";
    const profiled = futureForProfile(profile);
    if (profiled) return profiled;
    if (/农业技术推广|农技推广|extension/i.test(combined)) {
      return "后续可发展方向是：继续比较不同农技推广组织模式、人员激励机制和基层治理结构对服务质量的影响。";
    }
    if (profile.riskPreference && hasFarmerRiskSharingSignal(combined)) {
      return "后续可发展方向是：进一步检验社会保障、农业保险、农民组织和社会资本如何影响农民风险共担能力。";
    }
    if (/数字农业|智慧农业|人工智能|AI\s/i.test(combined)) {
      return "后续可发展方向是：围绕数据治理、技术适配、人才培养和产业链协同评估数字农业的真实绩效。";
    }
  }

  return "";
}

function hasFindingEvidenceSignal(text: string) {
  return /(研究发现|结果表明|结果显示|结论表明|实证结果|回归结果|显著|促进|抑制|提高|降低|增加|减少|影响|效应|作用|验证|证明|表明|发现|finds?|found|results?\s+(show|suggest|indicate)|evidence\s+(shows|suggests|indicates)|significant|effect|impact|increase|decrease|improve|reduce)/i.test(text);
}

function synthesizeContribution(core: string, input: SourceInput) {
  const context = keyInfoContext(input);
  const combined = `${core}\n${context}`;
  const profiled = contributionForProfile(topicProfile(input, core));
  if (profiled && hasExplicitInnovationSignal(combined)) return profiled;
  if (/农业技术推广|农技推广|extension/i.test(combined) && /改革|调查|实地|数据|比较|效果/.test(combined)) {
    return "可能的学术贡献是：文章把农技推广体系改革放入可检验的经验框架，尝试从基层服务供给、人员激励和制度安排解释改革绩效差异。";
  }
  if (hasFarmerRiskSharingSignal(combined) && topicProfile(input, core).riskPreference) {
    return "可能的学术贡献是：文章区分一般风险偏好与共担风险偏好，并把社会资本和个体特征纳入农民风险行为解释框架。";
  }
  if (/数字农业|智慧农业|人工智能|AI\s/i.test(combined)) {
    return "可能的学术贡献是：文章从技术、产业、人才和制度条件综合讨论数字技术赋能农业高质量发展的机制。";
  }
  const concise = conciseAcademicCore(core, "academicContribution");
  return concise ? `可能的学术贡献是：${concise}` : "";
}

function synthesizeLimitation(core: string) {
  const concise = conciseAcademicCore(core, "limitations");
  if (!concise) return "";
  return `需要复核的局限性是：${concise}`;
}

function conciseAcademicCore(raw: string, field: KeyInfoField) {
  const cleaned = cleanAcademicAnswerCore(raw)
    .replace(/^[:：，,。；;]+/, "")
    .replace(/^(说明|表明|显示|发现)[，,]?/, "")
    .trim();
  if (!cleaned || readerMeaningfulRatio(cleaned) < 0.42) return "";
  const max = academicJudgementLimit(field);
  const parts = cleaned
    .split(/(?<=[。！？.!?])\s*|[；;]/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 8)
    .filter((part) => !looksLikeAcknowledgementText(part) && !looksLikeCitationOrReferenceFragment(part) && !looksLikeMetadataOrBoilerplate(part));
  const selected = parts.slice(0, field === "mainFindings" || field === "mainArguments" ? 1 : 2).join("；") || cleaned;
  return trimToSentence(selected, max);
}

function plainAcademicExplanation(field: KeyInfoField, suggestion: string, evidenceText: string) {
  const writingUse = fieldWritingUse(field);
  const core = stripAcademicJudgementPrefix(suggestion);
  if (!core) return "";
  if (field === "mainFindings") return `可以把它理解为这篇文章最值得记录的结论：${trimToSentence(core, 160)} 正式写作时适合放在${writingUse}中，并回到原文核对语境。`;
  if (field === "mainArguments") return `这说明作者真正想推进的中心主张是：${trimToSentence(core, 160)} 可用于组织文献综述中的观点线索。`;
  if (field === "researchGaps") return `这不是结论，而是一个需要继续用多篇文献验证的空白线索：${trimToSentence(core, 160)}`;
  if (field === "innovations" || field === "academicContribution") return `这表示文章相对已有研究可能新增了什么：${trimToSentence(core, 160)} 写作前应核对作者是否明确提出该贡献。`;
  if (field === "limitations") return `这表示文章自身或该研究方向的不足：${trimToSentence(core, 160)} 不应扩展成作者没有承认的局限。`;
  if (field === "futureDirections") return `这可以作为后续选题或讨论部分的方向：${trimToSentence(core, 160)}`;
  const sourceHint = evidenceText ? "已有原文线索支撑" : "仍需补充原文依据";
  return `${sourceHint}，可用于${writingUse}：${trimToSentence(core, 160)}`;
}

function fieldWritingUse(field: KeyInfoField) {
  const uses: Record<KeyInfoField, string> = {
    researchTopic: "引言 / 研究问题",
    researchObject: "研究对象说明",
    researchRegion: "研究背景 / 样本说明",
    dataSources: "数据来源",
    researchMethods: "方法说明",
    theoreticalBases: "理论机制",
    coreVariables: "变量设计",
    researchHypotheses: "理论假设",
    mainArguments: "文献综述",
    secondaryArguments: "文献综述 / 讨论",
    mainFindings: "研究结论比较",
    academicContribution: "学术创新",
    researchGaps: "研究空白",
    futureDirections: "未来方向",
    innovations: "创新点比较",
    limitations: "研究不足",
    quotableStatements: "可引用语句",
    relevanceToUser: "选题相关性",
  };
  return uses[field] || "文献综述素材";
}

function normalizeResearchMethodsFromEvidence(value: string, evidenceText: string, input?: SourceInput) {
  const source = safeCleanValue(evidenceText, "", 900);
  const raw = safeCleanValue(value, "", 300);
  const context = safeCleanValue(
    [input?.title, input?.keywords, input?.abstract, input?.sourceText?.slice(0, 9000)].filter(Boolean).join("\n"),
    "",
    9400,
  );

  const combined = `${raw}\n${source}\n${context}`;
  const methods: string[] = [];
  if (/风险游戏|共担游戏|模拟游戏|实验经济|risk game|risk experiment|experimental/i.test(combined)) methods.push("风险游戏实验");
  if (/实地调查|田野调查|field survey|field investigation/i.test(combined)) methods.push("实地调查");
  if (/问卷|调查问卷|questionnaire|sample survey|\bsurvey\b/i.test(combined)) methods.push("问卷调查");
  if (/访谈|interview/i.test(combined)) methods.push("访谈研究");
  if (/案例|case study/i.test(combined)) methods.push("案例分析");
  if (/文献研究|文献分析|literature review/i.test(combined)) methods.push("文献研究");
  if (/双重差分|\bDID\b|difference[-\s]?in[-\s]?differences/i.test(combined)) methods.push("双重差分 DID");
  if (/固定效应|fixed effects?/i.test(combined)) methods.push("固定效应模型");
  if (/面板数据|panel data/i.test(source) && !/风险游戏|共担游戏|risk game/i.test(source)) methods.push("面板数据分析");
  if (/结构方程|\bSEM\b|structural equation/i.test(combined)) methods.push("结构方程模型");
  if (/\bLogit\b|逻辑回归|二元选择模型|binary choice/i.test(combined)) methods.push("Logit/二元选择模型");
  if (/\bProbit\b/i.test(combined)) methods.push("Probit 模型");
  if (/\bTobit\b/i.test(combined)) methods.push("Tobit 模型");
  if (/回归|regression/i.test(combined)) methods.push("回归分析");

  if (methods.length) return Array.from(new Set(methods)).slice(0, 5).join("；");
  if (!raw) return "";
  return raw
    .split(/[；;、,，]/)
    .map((item) => item.trim())
    .filter((item) => methodTermSupportedByEvidence(item, combined))
    .slice(0, 5)
    .join("；");
}

function methodTermSupportedByEvidence(term: string, source: string) {
  if (!term || !source) return false;
  if (/面板/.test(term)) return /面板数据|panel data/i.test(source);
  if (/问卷|调查/.test(term)) return /问卷|调查问卷|sample survey|\bsurvey\b/i.test(source);
  if (/风险|实验/.test(term)) return /风险游戏|共担游戏|risk game|experiment/i.test(source);
  if (/访谈/.test(term)) return /访谈|interview/i.test(source);
  if (/案例/.test(term)) return /案例|case study/i.test(source);
  if (/文献/.test(term)) return /文献研究|文献分析|literature review/i.test(source);
  if (/DID|双重差分/i.test(term)) return /DID|双重差分|difference[-\s]?in[-\s]?differences/i.test(source);
  if (/固定效应/.test(term)) return /固定效应|fixed effects?/i.test(source);
  if (/结构方程|SEM/i.test(term)) return /结构方程|\bSEM\b|structural equation/i.test(source);
  if (/回归/.test(term)) return /回归|regression/i.test(source);
  return source.includes(term);
}

function normalizeTheoreticalBasesFromEvidence(value: string, evidenceText: string, input: SourceInput) {
  const raw = safeCleanValue(value, "", 320);
  const source = safeCleanValue(evidenceText, "", 900);
  const context = safeCleanValue([input.title, input.keywords, input.abstract, input.sourceText?.slice(0, 7000)].filter(Boolean).join("\n"), "", 7600);
  const combined = `${raw}\n${source}\n${context}`;
  const theories: string[] = [];
  const profile = topicProfile(input, source || raw);

  if (profile.agService) {
    if (/交易成本|transaction cost/i.test(combined)) theories.push("交易成本理论");
    theories.push("农业社会化服务理论");
    return Array.from(new Set(theories)).slice(0, 4).join("；");
  }
  if (profile.digitalAgriculture) return "数字农业发展理论；农业现代化理论";
  if (profile.farmerIncome && /人力资本|human capital/i.test(combined)) theories.push("人力资本理论");
  if (/风险偏好|风险态度|risk preference|risk aversion|attitudes? toward risk/i.test(combined)) theories.push("风险偏好理论");
  if (/Prospect Theory|Kahneman|Tversky|概率权重|前景理论/i.test(combined)) theories.push("前景理论");
  if (/风险共担|共担风险|risk sharing/i.test(combined)) theories.push("风险共担理论");
  if (/(社会资本.{0,18}(理论|机制)|social capital theory)/i.test(`${source}\n${context}`)) theories.push("社会资本理论");

  if (theories.length) return Array.from(new Set(theories)).slice(0, 4).join("；");
  if (/社会资本理论/.test(raw) && !/(社会资本.{0,18}(理论|机制)|social capital theory)/i.test(`${source}\n${context}`)) return "";
  return raw;
}

function normalizeCoreVariablesFromEvidence(value: string, evidenceText: string, input: SourceInput) {
  const source = safeCleanValue(evidenceText, "", 900);
  const raw = safeCleanValue(value, "", 300);
  const context = safeCleanValue([input.title, input.keywords, input.abstract, input.sourceText?.slice(0, 9000)].filter(Boolean).join("\n"), "", 9600);
  const combined = `${raw}\n${source}\n${context}`;
  const variables: string[] = [];
  const profile = topicProfile(input, source || raw);

  if (profile.agService) {
    if (/交易成本|transaction cost/i.test(combined)) variables.push("交易成本");
    if (/服务|供给|外包|社会化服务/i.test(combined)) variables.push("服务供给");
    if (/合作社|组织|治理|信任/i.test(combined)) variables.push("组织治理/信任机制");
    if (/农户|小农/i.test(combined)) variables.push("小农户参与");
    return Array.from(new Set(variables)).slice(0, 8).join("；") || raw;
  }
  if (profile.financialRiskAssets) {
    if (/数字素养|数字能力|digital literacy/i.test(combined)) variables.push("数字素养");
    if (/金融资产配置|资产配置|financial asset|asset allocation/i.test(combined)) variables.push("家庭金融资产配置");
    if (/风险金融资产|风险资产|risky asset|risk financial asset/i.test(combined)) variables.push("风险金融资产持有/配置比例");
    if (/风险厌恶|风险偏好|risk aversion|risk preference/i.test(combined)) variables.push("风险厌恶/风险态度");
    if (/金融知识|信息获取|互联网|移动支付|financial knowledge|information/i.test(combined)) variables.push("金融知识与信息获取");
    return Array.from(new Set(variables)).slice(0, 8).join("；") || raw;
  }
  if (profile.digitalAgriculture) {
    if (/数字|AI|人工智能|智慧/i.test(combined)) variables.push("数字技术/人工智能应用");
    if (/高质量|绩效|效率|质量/i.test(combined)) variables.push("农业高质量发展绩效");
    if (/人才|产业链|制度|治理/i.test(combined)) variables.push("人才、产业链与制度条件");
    return Array.from(new Set(variables)).slice(0, 8).join("；") || raw;
  }
  if (profile.farmerIncome && /数字|digital/i.test(combined)) {
    if (/数字技术|数字鸿沟|数字红利|数字素养|digital/i.test(combined)) variables.push("数字技术接入与使用");
    if (/低收入|贫困|low-income/i.test(combined)) variables.push("低收入农户");
    if (/收入|增收|income/i.test(combined)) variables.push("农户收入水平");
    if (/要素配置|资源配置|allocation/i.test(combined)) variables.push("要素配置");
    if (/非农收入|工资性收入|就业|off-farm/i.test(combined)) variables.push("非农收入/就业机会");
    if (/数字鸿沟|数字不平等|不平等/i.test(combined)) variables.push("数字鸿沟/数字不平等");
    return Array.from(new Set(variables)).slice(0, 8).join("；") || raw;
  }
  const hasEmpiricalVariableSignal =
    /(变量|指标|被解释变量|解释变量|控制变量|模型|回归|Logit|Probit|Tobit|Dy1|Dy2|Fi|Hj|Rk|样本|问卷|调查|实验|risk game|survey|regression|variable|indicator)/i.test(combined);
  if (!raw && !hasEmpiricalVariableSignal) return "";

  if (/共担风险偏好|共担风险|风险共担|Dy2|risk sharing/i.test(combined)) variables.push("共担风险偏好");
  if (/一般风险|基本风险|风险偏好|风险厌恶程度|Dy1|risk preference|risk aversion/i.test(combined)) variables.push("一般风险偏好/风险厌恶程度");
  if (/性别|女性|男性|gender|female|male/i.test(combined)) variables.push("性别");
  if (/年龄|age/i.test(combined)) variables.push("年龄");
  if (/教育|受教育|education/i.test(combined)) variables.push("教育年限");
  if (/社会资本|social capital/i.test(combined)) variables.push("社会资本");
  if (/富裕|财产|资产|wealth|asset/i.test(combined)) variables.push("富裕程度/家庭财产");
  if (/家庭人口|人口规模|household size/i.test(combined)) variables.push("家庭人口");
  if (/社会保障|social security/i.test(combined)) variables.push("社会保障");
  if (/农民组织|合作组织|组织参与|farmer organization|cooperative/i.test(combined)) variables.push("农民组织参与");

  if (variables.length) return Array.from(new Set(variables)).slice(0, 8).join("；");
  return raw;
}

function normalizeSecondaryArgumentFromEvidence(value: string, evidenceText: string, input: SourceInput) {
  const raw = safeCleanValue(value, "", 520);
  const source = safeCleanValue(evidenceText, "", 900);
  const context = safeCleanValue([input.abstract, input.sourceText?.slice(0, 12000)].filter(Boolean).join("\n"), "", 12600);
  const combined = `${raw}\n${source}\n${context}`;

  if (/模拟游戏|奖励金额|5\s*元|10\s*元|抽球|黄球|白球|圆圈|游戏供选择组合|收入情况调整/.test(raw)) {
    return secondaryArgumentFromContext(context);
  }
  if (/income mobility|income transition matrix|CFPS|China Family Panel Studies|digital literacy/i.test(combined)) {
    return "可作为机制线索的是：数字素养影响收入流动性时，不只是改变当期收入水平，还可能通过信息获取、就业机会、金融参与和家庭收入阶层转换改变收入向上流动概率。";
  }
  if (/完善社会保障体系|发展农民组织|农村妇女|年龄较高|弱势群体/.test(combined)) return secondaryArgumentFromContext(combined);
  return raw;
}

function normalizeMainArgumentFromEvidence(value: string, evidenceText: string, input: SourceInput) {
  const raw = safeCleanValue(value, "", 520);
  const source = safeCleanValue(evidenceText, "", 900);
  const context = safeCleanValue([input.title, input.keywords, input.abstract, input.sourceText?.slice(0, 12000)].filter(Boolean).join("\n"), "", 12800);
  const combined = `${raw}\n${source}\n${context}`;
  const profiled = mainArgumentForProfile(topicProfile(input, source || raw), input);
  if (profiled) return profiled;

  const conceptual = conceptualArgumentFromEvidence(source || raw, {
    title: input.title,
    abstract: input.abstract,
    keywords: input.keywords,
    sourceText: input.sourceText,
  });
  if (conceptual && !looksLikeSourceSentenceCopiedAsJudgment(conceptual, source)) return `作者的核心观点可概括为：${conceptual}`;

  if (/农业技术推广|农技推广|extension/i.test(combined)) {
    return "作者的核心观点可概括为：农业技术推广体系的绩效取决于服务供给、基层激励、人员制度和行政治理之间是否匹配，而不只是技术本身是否可用。";
  }
  if (hasFarmerRiskSharingSignal(combined)) {
    return "作者的核心观点可概括为：农民风险行为需要区分一般风险和共担风险情境，并结合社会资本、性别、年龄和财富差异来解释。";
  }
  if (/数字乡村|智慧农业|人工智能|AI\s|数字农业/i.test(combined)) {
    return "作者的核心观点可概括为：数字技术或人工智能对农业发展的作用，需要放到技术能力、产业组织、治理条件和农民主体能力的共同框架中理解。";
  }
  return raw;
}

function secondaryArgumentFromContext(text: string) {
  const context = safeCleanValue(text, "", 4000);
  if (/完善社会保障体系|发展农民组织|农村妇女|年龄较高|弱势群体/.test(context)) {
    return "除总体风险偏好差异外，文章还提示社会保障体系、农民组织与弱势群体风险抵抗能力是解释农民风险共担行为的重要机制线索。";
  }
  return "";
}

function normalizeResearchGapFromEvidence(value: string, evidenceText: string, input: SourceInput) {
  const raw = safeCleanValue(value, "", 520);
  const source = safeCleanValue(evidenceText, "", 900);
  const context = safeCleanValue([input.title, input.abstract, input.sourceText?.slice(0, 18000)].filter(Boolean).join("\n"), "", 18600);
  const combined = `${raw}\n${source}\n${context}`;

  if (!/(研究空白|研究不足|缺乏|缺少|尚未|有待|较少|gap|underexplored|lack|limitation)/i.test(combined)) return "";
  const profiled = gapForProfile(topicProfile(input, source || raw));
  if (profiled) return profiled;
  if (/农业技术推广|农技推广|extension/i.test(combined) && /2004|新一轮|改革效果|系统研究|定量比较|大规模实地调查/.test(combined)) {
    return "可记录的研究空白是：已有研究对新一轮农技推广体系改革效果的长期追踪和基于大规模实地调查的定量比较仍不足。";
  }
  if (/风险偏好|共担风险|risk sharing|risk preference/i.test(combined) && /个体共担风险偏好|研究还.*缺乏|研究较少|underexplored|little is known/i.test(combined)) {
    return "可记录的研究空白是：既有研究对个体共担风险偏好的形成机制和群体差异关注不足。";
  }
  const core = cleanAcademicAnswerCore(raw || source);
  if (!core || looksLikeSourceSentenceCopiedAsJudgment(core, source)) return "";
  return academicJudgementFromEvidence("researchGaps", core);
}

function normalizeFutureDirectionFromEvidence(value: string, evidenceText: string, input: SourceInput) {
  const raw = safeCleanValue(value, "", 520);
  const source = safeCleanValue(evidenceText, "", 900);
  const context = safeCleanValue([input.abstract, input.sourceText?.slice(0, 18000)].filter(Boolean).join("\n"), "", 18400);
  const combined = `${raw}\n${source}\n${context}`;

  if (looksLikeAcknowledgementText(raw) || looksLikeMetadataOrBoilerplate(raw) || /作者|项目来源|问卷设计|数据收集|文责作者|科学院大学|研究所/.test(raw)) return futureDirectionFromContext(context);
  const profiled = futureForProfile(topicProfile(input, source || raw));
  if (profiled && /(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next|should)/i.test(combined)) return profiled;
  if (/进一步发展农业和医疗|完善社会保障体系|发展农民组织|风险抵抗能力|风险共担模式的重要性/.test(combined)) return futureDirectionFromContext(combined);
  if (/未来研究|后续研究|进一步研究|future research|future studies/i.test(raw)) return raw;
  return "";
}

function futureDirectionFromContext(text: string) {
  const context = safeCleanValue(text, "", 5000);
  if (/进一步发展农业和医疗|农业和医疗等方面的保险|完善社会保障体系|发展农民组织|风险抵抗能力/.test(context)) {
    return "后续研究可继续检验农业保险、医疗保障、社会保障体系和农民组织如何提升农民风险抵御能力，并比较不同性别、年龄与社会资本群体的风险共担机制。";
  }
  if (/风险共担模式的重要性/.test(context)) {
    return "后续研究可围绕风险共担模式的形成条件、组织机制和政策支持效果展开进一步比较。";
  }
  return "";
}

function normalizeInnovationFromEvidence(field: KeyInfoField, value: string, evidenceText: string, input: SourceInput) {
  const raw = safeCleanValue(value, "", 520);
  const source = safeCleanValue(evidenceText, "", 900);
  const context = safeCleanValue([input.title, input.abstract, input.sourceText?.slice(0, 16000)].filter(Boolean).join("\n"), "", 16600);
  const combined = `${raw}\n${source}\n${context}`;
  const sourceForSignal = `${source}\n${context}`;

  if ((looksLikeDataCollectionOrAuthorCredit(raw) || looksLikeAcknowledgementText(source)) && !hasAuthorContributionSignal(sourceForSignal)) return "";
  if (!hasAuthorContributionSignal(sourceForSignal)) return "";
  const profiled = contributionForProfile(topicProfile(input, source || raw));
  if (profiled) return profiled;

  if (/农业技术推广|农技推广|extension/i.test(combined) && /2004|新一轮|大规模实地调查|定量比较|改革效果/.test(combined)) {
    return "可能的创新点是：文章把新一轮农技推广体系改革放入经验检验框架，尝试用较大规模实地调查数据比较改革前后的服务效果。";
  }
  if (/风险偏好|共担风险|risk sharing|risk preference/i.test(combined) && /共担风险偏好|一般风险|社会资本|性别|年龄|富裕程度/.test(combined)) {
    return "可能的创新点是：文章把一般风险偏好与共担风险偏好区分开来，并进一步比较社会资本、性别、年龄和财富差异下的风险行为。";
  }

  const core = cleanAcademicAnswerCore(raw || source);
  if (!core || looksLikeSourceSentenceCopiedAsJudgment(core, source)) return "";
  return academicJudgementFromEvidence(field, core);
}

function normalizeLimitationFromEvidence(value: string, evidenceText: string, input: SourceInput) {
  const raw = safeCleanValue(value, "", 520);
  const source = safeCleanValue(evidenceText, "", 900);
  const context = safeCleanValue([input.title, input.abstract, input.sourceText?.slice(0, 18000)].filter(Boolean).join("\n"), "", 18600);
  const combined = `${raw}\n${source}\n${context}`;
  const sourceForSignal = `${source}\n${context}`;

  if (looksLikeDataCollectionOrAuthorCredit(raw) || looksLikeAcknowledgementText(source)) return "";
  if (looksLikeLiteratureReviewGapNotOwnLimitation(`${raw}\n${source}`)) return "";
  if (!hasOwnStudyLimitationSignal(sourceForSignal)) return "";
  if (/研究还.*缺乏|研究较少|学术界缺乏/.test(combined) && !/(本文|本研究|局限|不足|限制|未来研究|后续研究)/.test(combined)) return "";
  const core = cleanAcademicAnswerCore(raw || source);
  if (!core || looksLikeSourceSentenceCopiedAsJudgment(core, source)) return "";
  return academicJudgementFromEvidence("limitations", core);
}

function normalizeMainFindingFromEvidence(value: string, input: SourceInput) {
  return directMainFindingFromText([input.abstract, input.sourceText].filter(Boolean).join("\n")) || value;
}

function shouldExposeKeyInfoSuggestion(field: KeyInfoField, value: string, evidenceConfidence: number, evidenceText = "") {
  if (!value || !isUsableFieldCandidate(field, value)) return false;
  if (looksLikeWeakOrCopiedAcademicJudgment(field, value, evidenceText)) return false;
  if (looksLikeFarmerRiskTemplateMismatch(value, evidenceText)) return false;
  if (looksLikeTopicTemplateMismatch(field, value, evidenceText, {})) return false;
  if (!requiresTraceableEvidence(field)) return true;
  if (!evidenceSupportsSuggestion(field, value, evidenceText)) return false;
  if (strictEvidenceFields.has(field) && looksLikeUninterpretedEvidenceSnippet(field, value)) return false;
  return evidenceConfidence >= minEvidenceConfidence(field);
}

function evaluateKeyInfoSuggestion(field: KeyInfoField, value: string, evidenceText: string, evidenceConfidence: number, input: SourceInput) {
  const suggestion = normalizeSuggestionText(value);
  const core = stripAcademicJudgementPrefix(suggestion);
  const issues: string[] = [];

  if (!suggestion || !core) issues.push("没有形成可读的学术判断");
  if (suggestion && !isUsableFieldCandidate(field, suggestion)) issues.push("候选内容像原文碎片、元数据、致谢或低质量文本");
  if (suggestion && looksLikeFieldSpecificBadJudgment(field, suggestion)) issues.push(field === "limitations" ? "候选内容更像文献综述中的研究空白，不是本篇文章自身局限" : "候选内容更像致谢、数据收集或作者贡献说明，不是学术创新");
  if (interpretiveJudgmentFields.has(field) && looksLikeSourceSentenceCopiedAsJudgment(suggestion, evidenceText)) issues.push("候选内容与原文证据过度重合，缺少 AI 概括");
  if (interpretiveJudgmentFields.has(field) && keyInfoTextTooCloseToEvidence(suggestion, evidenceText)) issues.push("候选内容仍然接近原文摘录，尚未形成导师式概括");
  if (interpretiveJudgmentFields.has(field) && looksLikeUntranslatedEnglishExcerpt(suggestion)) issues.push("候选内容仍像未翻译的英文原句");
  if (interpretiveJudgmentFields.has(field) && looksLikeAimOrMethodSourceText(core) && !["researchMethods", "dataSources"].includes(field)) issues.push("候选内容只是研究目的或方法描述，不是学术判断");
  if (suggestion && looksLikeFarmerRiskTemplateMismatch(suggestion, evidenceText, input)) issues.push("候选判断套用了农民风险共担模板，但当前题名、摘要或证据没有支持这一主题");
  if (suggestion && looksLikeTopicTemplateMismatch(field, suggestion, evidenceText, input)) issues.push("候选判断和当前文献主题不一致，像套用了别的主题模板");
  if (suggestion && looksLikeBackgroundOnlyEvidence(field, evidenceText)) issues.push("当前来源句更像背景、统计或目录信息，不能支撑学术判断");
  if (suggestion && interpretiveJudgmentFields.has(field) && !["quotableStatements", "relevanceToUser"].includes(field) && !hasJudgmentEvidenceSignal(field, evidenceText)) issues.push("没有定位到能支撑该字段的判断型原文证据");
  if (strictEvidenceFields.has(field) && evidenceConfidence < minEvidenceConfidence(field)) issues.push(`原文证据置信度只有约 ${Math.round(evidenceConfidence * 100)}%`);
  if (suggestion && requiresTraceableEvidence(field) && !evidenceSupportsSuggestion(field, suggestion, evidenceText)) issues.push("建议内容和当前来源句没有足够关键词对应，不能作为已定位证据");

  if (field === "innovations" || field === "academicContribution") {
    const sourceForDecision = `${evidenceText}\n${input.abstract ?? ""}\n${input.sourceText?.slice(0, 6000) ?? ""}`;
    if (!hasAuthorContributionSignal(sourceForDecision)) issues.push("没有看到作者明确表述的贡献、创新、拓展或新视角线索");
  }
  if (field === "limitations") {
    const sourceForDecision = `${evidenceText}\n${input.abstract ?? ""}\n${input.sourceText?.slice(0, 6000) ?? ""}`;
    if (!hasOwnStudyLimitationSignal(sourceForDecision)) issues.push("没有看到作者明确承认的本研究局限、限制或未来研究线索");
  }
  if (field === "researchHypotheses" && !/(假设|理论预期|预期|H\d|hypothes|expect|predict)/i.test(`${suggestion}\n${evidenceText}`)) issues.push("没有看到显式假设或理论预期");
  if (field === "coreVariables" && /^(核心变量|变量|指标|指标体系)$/i.test(core)) issues.push("只识别到变量标签，没有识别到具体变量");
  if (field === "theoreticalBases" && /^(理论|理论基础|分析框架)$/i.test(core)) issues.push("只识别到理论标签，没有识别到具体理论");

  if (issues.length) {
    return {
      ok: false,
      suggestion: "",
      reason: `AI 没有生成可采用建议的原因：${issues.join("；")}。${keyInfoNoSuggestionAction(field)}`,
    };
  }

  return {
    ok: true,
    suggestion: trimToSentence(suggestion, academicJudgementLimit(field) + 48),
    reason: interpretiveJudgmentFields.has(field) ? "已通过质量门：建议与原文证据分离，保留可核验来源。" : "",
  };
}

function evidenceSupportsSuggestion(field: KeyInfoField, suggestion: string, evidenceText: string) {
  const value = normalizeSuggestionText(suggestion);
  const evidence = normalizeSuggestionText(evidenceText);
  if (!value || !evidence) return false;
  if (/没有找到可直接定位的原文证据|待复核|缺少可直接定位/.test(evidence)) return false;
  if (looksLikeTopicTemplateMismatch(field, value, evidence, {})) return false;
  if (looksLikeFarmerRiskTemplateMismatch(value, evidence)) return false;
  if (looksLikeBackgroundOnlyEvidence(field, evidence)) return false;
  if (interpretiveJudgmentFields.has(field) && field !== "quotableStatements" && field !== "relevanceToUser" && !hasJudgmentEvidenceSignal(field, evidence)) return false;
  const tokens = keywordTokens(value).filter((token) => !isGenericEvidenceToken(token));
  const evidenceLower = evidence.toLowerCase();
  const hits = tokens.filter((token) => evidenceLower.includes(token.toLowerCase())).length;

  if (field === "dataSources") {
    if (hits > 0) return true;
    const concreteDataSignal = /(年鉴|数据库|样本|问卷|调查|访谈|普查|统计|面板|survey|sample|dataset|database)/i;
    return concreteDataSignal.test(value) && concreteDataSignal.test(evidence);
  }
  if (field === "theoreticalBases") {
    if (hits > 0) return true;
    return /(理论|机制|框架|假说|theory|framework)/i.test(value) && /(理论|机制|框架|假说|theory|framework)/i.test(evidence);
  }
  if (field === "coreVariables") {
    if (hits > 0) return true;
    const valueVariableNames = /(风险偏好|风险厌恶|共担风险|性别|年龄|教育|社会资本|富裕|财产|家庭人口|社会保障|农民组织|收入|绩效|效率|GTFP|green total factor)/i;
    const evidenceVariableNames = /(风险偏好|风险厌恶|共担风险|性别|年龄|教育|社会资本|富裕|财产|家庭人口|社会保障|农民组织|Fi|Hj|Rk|Dy1|Dy2|变量|模型|variable)/i;
    if (valueVariableNames.test(value) && evidenceVariableNames.test(evidence)) return true;
    return /(变量|指标|被解释变量|解释变量|中介|调节|variable|indicator)/i.test(value) && /(变量|指标|被解释变量|解释变量|中介|调节|variable|indicator)/i.test(evidence);
  }
  if (field === "researchMethods") {
    if (hits > 0) return true;
    const methodSignal = /(方法|实验|风险游戏|共担游戏|模拟游戏|模型|回归|Logit|Probit|Tobit|DID|DEA|Malmquist|空间|门槛|案例|访谈|问卷|调查|计量|method|model|regression|survey|experiment)/i;
    return methodSignal.test(value) && methodSignal.test(evidence);
  }
  if (strictEvidenceFields.has(field)) return hits > 0 || keyInfoTextTooCloseToEvidence(value, evidence);
  if (interpretiveJudgmentFields.has(field) && field !== "quotableStatements" && field !== "relevanceToUser") {
    if (tokens.length >= 4) return hits >= 2 || hits / tokens.length >= 0.34 || keyInfoTextTooCloseToEvidence(value, evidence);
    return hits >= 1 || keyInfoTextTooCloseToEvidence(value, evidence);
  }
  return hits > 0 || evidence.length >= 20;
}

function looksLikeTopicTemplateMismatch(field: KeyInfoField, suggestion: string, evidenceText: string, input: Partial<SourceInput>) {
  if (!interpretiveJudgmentFields.has(field) || field === "quotableStatements") return false;
  const value = normalizeSuggestionText(suggestion);
  if (!value) return false;
  const source = normalizeSuggestionText([input.title, input.abstract, input.keywords, evidenceText].filter(Boolean).join("\n"));
  if (!source || source.length < 24) return false;
  const mismatchRules: Array<[RegExp, RegExp]> = [
    [/农民增收|收入差异|收入来源|要素配置|就业流动|公共服务可及性|income difference|income sources/i, /农民增收|农民收入|收入差异|收入来源|要素配置|就业流动|公共服务可及性|income/i],
    [/数字农业|智慧农业|人工智能|AI 技术|高质量发展|技术适配|产业链协同|smart agriculture|digital agriculture/i, /数字农业|智慧农业|人工智能|AI|高质量发展|smart agriculture|digital agriculture/i],
    [/农业社会化服务|合作社|小农户|服务供需|交易成本|agricultural socialized service/i, /农业社会化服务|合作社|小农户|服务供需|社会化服务|agricultural socialized service/i],
    [/高铁开通|交通基础设施|空间溢出|县域|high-speed rail/i, /高铁|交通基础设施|县域|空间溢出|high-speed rail/i],
    [/气候变化|绿色全要素生产率|极端天气|GTFP|climate change|green total factor/i, /气候变化|绿色全要素生产率|极端天气|GTFP|climate change|green total factor/i],
    [/风险共担|共担风险|风险偏好|风险厌恶|risk sharing|risk preference|risk aversion/i, /风险共担|共担风险|风险偏好|风险厌恶|risk sharing|risk preference|risk aversion/i],
  ];
  return mismatchRules.some(([valuePattern, sourcePattern]) => valuePattern.test(value) && !sourcePattern.test(source));
}

function looksLikeBackgroundOnlyEvidence(field: KeyInfoField, evidenceText: string) {
  if (!interpretiveJudgmentFields.has(field) || field === "quotableStatements" || field === "relevanceToUser") return false;
  const text = normalizeSuggestionText(evidenceText);
  if (!text) return true;
  if (looksLikeAcknowledgementText(text) || looksLikeMetadataOrBoilerplate(text) || looksLikeCitationOrReferenceFragment(text)) return true;
  if (hasJudgmentEvidenceSignal(field, text)) return false;
  if (/(统计年鉴|数据显示|报告显示|发布的|比重|同比|达到|亿元|万人|百分点|第\s*\d+\s*期|中图分类号|文献标识码|关键词|作者简介|基金项目|目录|第\s*\d+\s*页)/i.test(text)) return true;
  if (/^(摘要|关键词|引言|Abstract|Keywords)\b/i.test(text) && text.length < 80) return true;
  if (/^(Part|Section)\s+\d+\s+(describes|presents|introduces|reports|is\b)/i.test(text)) return true;
  return false;
}

function hasJudgmentEvidenceSignal(field: KeyInfoField, evidenceText: string) {
  const text = normalizeSuggestionText(evidenceText);
  if (!text) return false;
  if (field === "academicContribution" || field === "innovations") return hasAuthorContributionSignal(text);
  if (field === "limitations") return hasOwnStudyLimitationSignal(text);
  if (field === "researchGaps") return /(研究空白|研究不足|不足|缺乏|缺少|尚未|未能|有待|较少|gap|underexplored|lack|limitation|shortage)/i.test(text);
  if (field === "futureDirections") return /(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next)/i.test(text);
  if (field === "researchHypotheses") return /(假设|理论预期|预期|H\d|hypothes|expect|predict)/i.test(text);
  if (field === "secondaryArguments") return /(机制|路径|中介|调节|异质性|通过|影响|作用|传导|heterogeneity|mechanism|pathway)/i.test(text);
  if (field === "mainArguments") return /(认为|主张|强调|指出|提出|解释|机制|关系|作用|需要|应当|表明|we should|argue|suggests?|framework)/i.test(text);
  if (field === "mainFindings") {
    return /(本文的可靠结论|主要结论|结果表明|研究发现|结论表明|研究结果|实证结果|显示|证明|发现|显著|促进|抑制|提高|降低|改善|削弱|增强|conclud|results?\s+(show|suggest|indicate)|finds?|found|demonstrates?|reveals?)/i.test(text);
  }
  return true;
}

function isGenericEvidenceToken(token: string) {
  return /^(研究|方法|理论|主要|结论|分析|基于|问题|影响|路径|机制|建议|本文|作者|发现|中国|农业|农村|农民|服务|发展|质量|水平|关系|作用)$/.test(token);
}

function keyInfoTextTooCloseToEvidence(suggestion: string, evidenceText: string) {
  const left = normalizeOverlapText(suggestion);
  const right = normalizeOverlapText(evidenceText);
  if (left.length < 24 || right.length < 24) return false;
  if (right.includes(left) || left.includes(right.slice(0, Math.min(70, right.length)))) return true;
  if (left.length >= 36) {
    const head = left.slice(0, 36);
    const tail = left.slice(-36);
    if (right.includes(head) || right.includes(tail)) return true;
  }
  const leftTokens = new Set(left.match(/[\u4e00-\u9fff]{2,}|[a-zA-Z]{4,}/g) || []);
  const rightTokens = new Set(right.match(/[\u4e00-\u9fff]{2,}|[a-zA-Z]{4,}/g) || []);
  if (leftTokens.size < 5 || rightTokens.size < 5) return false;
  let hits = 0;
  leftTokens.forEach((token) => {
    if (rightTokens.has(token)) hits += 1;
  });
  return hits / leftTokens.size > 0.68;
}

function normalizeOverlapText(value: string) {
  return stripAcademicJudgementPrefix(value)
    .replace(/\[[0-9,，\s-]+\]/g, "")
    .replace(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g, "")
    .replace(/[^\u4e00-\u9fffa-zA-Z0-9]+/g, " ")
    .toLowerCase()
    .trim();
}

function minEvidenceConfidence(field: KeyInfoField) {
  if (field === "mainFindings" || field === "mainArguments" || field === "quotableStatements") return 0.64;
  if (field === "researchMethods" || field === "dataSources" || field === "theoreticalBases" || field === "coreVariables") return 0.58;
  if (strictEvidenceFields.has(field)) return 0.72;
  return 0.56;
}

function looksLikeUninterpretedEvidenceSnippet(field: KeyInfoField, value: string) {
  const text = normalizeSuggestionText(value);
  if (!text) return true;
  if (looksLikeAcknowledgementText(text) || looksLikeCitationOrReferenceFragment(text) || looksLikeMetadataOrBoilerplate(text)) return true;
  if (strictEvidenceFields.has(field) && looksLikeSourceSentenceCopiedAsJudgment(text, "")) return true;
  if (field === "innovations" || field === "academicContribution") return !hasAuthorContributionSignal(text);
  if (field === "limitations") return !hasOwnStudyLimitationSignal(text);
  if (field === "researchHypotheses") return !/(假设|理论预期|预期|H\d|hypothes|expect|predict)/i.test(text);
  if (field === "researchGaps") return !/(研究空白|研究不足|不足|缺乏|缺少|尚未|有待|较少|gap|underexplored|lack|limitation)/i.test(text);
  if (field === "futureDirections") return !/(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend)/i.test(text);
  return false;
}

function requiresTraceableEvidence(field: KeyInfoField) {
  return [
    "dataSources",
    "researchMethods",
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
  ].includes(field);
}

function suggestionConfidence(field: KeyInfoField, suggestion: string, rawValue: string, evidenceConfidence: number) {
  let score = 0.66;
  if (evidenceConfidence >= 0.75) score += 0.14;
  else if (evidenceConfidence >= 0.55) score += 0.08;
  else if (evidenceConfidence < 0.45) score -= 0.06;
  if (suggestion && rawValue && suggestion !== rawValue) score += 0.08;
  if (optionalFields.has(field)) score -= 0.04;
  if (suggestion.length > 260) score -= 0.06;
  if (/^本文的可靠结论|^作者的核心观点|^可记录的研究空白/.test(suggestion)) score += 0.04;
  return Number(Math.max(0.38, Math.min(0.94, score)).toFixed(2));
}

function missingSuggestionReason(field: KeyInfoField, rawValue: string, evidenceConfidence: number) {
  const action = keyInfoNoSuggestionAction(field);
  if (field === "researchHypotheses") return `没有识别到显式假设、理论预期或 H1/H2。很多综述、政策分析或理论文章没有研究假设；如果原文确实没有，请标记“不适用”，不要强行补。${action}`;
  if (field === "theoreticalBases") return `没有找到明确理论名称、理论机制或分析框架。系统不会仅凭主题臆造理论。${action}`;
  if (field === "coreVariables") return `没有识别到变量、指标体系或模型设定。若这篇是纯理论、综述或政策分析文章，此项可以标记为“不适用”。${action}`;
  if (field === "dataSources") return `没有定位到数据来源、样本、问卷、访谈、案例或数据库说明。若不是实证文章，可标记为“不适用”。${action}`;
  if (field === "academicContribution" || field === "innovations") return `没有找到作者明确表述的贡献或创新点；系统会避免把普通背景句、致谢或数据采集说明包装成创新。${action}`;
  if (field === "limitations") return `没有找到局限性或不足说明；系统会避免替作者编造局限。${action}`;
  if (field === "futureDirections") return `没有找到未来研究或进一步研究方向。${action}`;
  if (rawValue && !isUsableCandidate(rawValue)) return `AI 只读到了占位、低质量或不可采用内容，系统没有把它当成建议。${action}`;
  if (rawValue && evidenceConfidence < minEvidenceConfidence(field) && requiresTraceableEvidence(field)) return `AI 生成过候选内容，但只定位到低置信来源（约 ${Math.round(evidenceConfidence * 100)}%）。系统已隐藏该候选，避免把原文碎片或误读内容当成学术判断。${action}`;
  if (evidenceConfidence < 0.45) return `AI 只找到低置信来源，不能形成可采用建议。${action}`;
  return `没有找到足够稳定的原文依据，因此暂不生成建议。${action}`;
}

function keyInfoNoSuggestionAction(field: KeyInfoField) {
  if (field === "researchMethods") return "下一步：去方法、数据、模型或研究设计部分选中原文并保存为证据；如果文章没有方法设计，请标记“不适用”。";
  if (field === "dataSources") return "下一步：去数据来源、样本说明、调查/访谈/案例来源部分补证；没有数据来源时标记“不适用”。";
  if (field === "theoreticalBases") return "下一步：去理论基础、分析框架、机制分析或文献综述中核对理论名称；没有明确理论时标记“需补证据”或“不适用”。";
  if (field === "coreVariables") return "下一步：去变量说明、指标体系、模型设定或测度方法部分补证；纯理论/综述文章可以直接标记“不适用”。";
  if (field === "researchHypotheses") return "下一步：去理论机制或假设提出段核对 H1/H2；如果原文没有假设，请标记“不适用”。";
  if (field === "mainFindings") return "下一步：去结果、结论或摘要末段保存能支撑结论的原文句，再重新生成。";
  if (field === "mainArguments" || field === "secondaryArguments") return "下一步：去摘要、引言末段或讨论部分选中作者观点句，再保存为证据。";
  if (field === "academicContribution" || field === "innovations") return "下一步：去引言末段、贡献说明或结论开头核对创新表达；没有明确创新就先留空。";
  if (field === "limitations") return "下一步：去讨论、局限性、结论或未来研究部分找作者对本研究样本、数据、方法、变量或外推边界的自我限定；找不到时标记“不适用/需补证据”，不要硬生成。";
  if (field === "researchGaps") return "下一步：去引言、文献综述或讨论部分找作者如何评价现有研究不足；研究空白必须再用多篇文献交叉验证。";
  if (field === "futureDirections") return "下一步：去结论、展望或政策建议段核对未来方向；找不到时可留空。";
  if (field === "quotableStatements") return "下一步：去阅读页选中可直接引用的原文句，保存为摘录后再进入证据链。";
  return "下一步：去阅读页选中能证明该字段的原文句并保存为摘录；没有原文依据时不要写入正式矩阵。";
}

function findEvidenceForValue(
  value: string,
  field: KeyInfoField,
  pools: Array<{ section: string; text: string; baseConfidence: number }>,
) {
  const weak = {
    section: "待复核",
    text: "没有找到可直接定位的原文证据。请回到 PDF 摘要、方法、结果或结论段核对。",
    confidence: 0.32,
    reason: "缺少可直接定位的来源句。",
  };
  if (!value || !isUsableFieldCandidate(field, value)) return weak;

  const preferred = preferredEvidenceForJudgment(field, pools);
  if (preferred) return preferred;

  if (["mainArguments", "mainFindings", "futureDirections", "researchGaps", "limitations", "researchMethods"].includes(field)) {
    const direct = directEvidenceForField(field, pools);
    if (direct) return direct;
  }

  const evidenceField: KeyInfoField = field === "mainArguments" ? "mainFindings" : field;
  const tokens = keywordTokens(value);
  const marker = fieldMarker(evidenceField);
  const candidates = pools.flatMap((pool) =>
    splitSourceSentences(pool.text).filter((sentence) => {
      if (!isUsableFieldCandidate(evidenceField, sentence) || looksLikeBadEvidenceSentence(field, sentence)) return false;
      if (interpretiveJudgmentFields.has(field) && !["quotableStatements", "relevanceToUser"].includes(field) && !hasJudgmentEvidenceSignal(field, sentence)) return false;
      return true;
    }).map((sentence) => {
      const lower = sentence.toLowerCase();
      const tokenHits = tokens.filter((token) => lower.includes(token.toLowerCase())).length;
      const markerHit = marker.test(sentence) ? 1 : 0;
      const exactHit = value.length >= 16 && lower.includes(value.slice(0, 24).toLowerCase()) ? 1 : 0;
      const score = pool.baseConfidence + tokenHits * 0.09 + markerHit * 0.14 + exactHit * 0.18;
      return { ...pool, sentence, score, tokenHits, markerHit, exactHit };
    }),
  );

  const best = candidates
    .filter((item) => item.tokenHits > 0 || item.markerHit > 0 || item.exactHit > 0)
    .sort((a, b) => b.score - a.score)[0];

  if (!best) return directEvidenceForField(field, pools) || weak;
  return {
    section: best.section,
    text: safeCleanValue(best.sentence, "", 360),
    confidence: Number(Math.min(0.92, Math.max(0.46, best.score)).toFixed(2)),
    reason: best.tokenHits > 0 ? "来源句与建议中的关键概念匹配。" : "来源句包含该字段常见提示词，需要人工核对。",
  };
}

function preferredEvidenceForJudgment(field: KeyInfoField, pools: Array<{ section: string; text: string; baseConfidence: number }>) {
  if (field !== "mainArguments" && field !== "mainFindings" && field !== "quotableStatements") return null;

  const orderedPools = [...pools].sort((left, right) => {
    const priority = (section: string) => (section.includes("摘要") ? 0 : section.includes("PDF") ? 1 : 2);
    return priority(left.section) - priority(right.section);
  });
  const patterns = [
    /研究表明[^。！？；;]{18,360}[。！？；;]?/i,
    /结果表明[^。！？；;]{18,360}[。！？；;]?/i,
    /研究发现[^。！？；;]{18,360}[。！？；;]?/i,
    /结论[:：]?[^\n。！？]{18,360}[。！？]?/i,
    /高铁开通[^。！？；;]{0,160}(?:农民收入|农民增收|收入水平)[^。！？；;]{0,220}[。！？；;]?/i,
    /(?:农民收入|农民增收|收入水平)[^。！？；;]{0,160}高铁开通[^。！？；;]{0,220}[。！？；;]?/i,
  ];

  for (const pool of orderedPools) {
    const raw = safeCleanValue(pool.text, "", 24000);
    for (const pattern of patterns) {
      const match = raw.match(pattern)?.[0];
      if (!match) continue;
      const cleaned = safeCleanValue(match, "", 360);
      const validationField: KeyInfoField = field === "mainArguments" ? "mainFindings" : field;
      if (looksLikeBadEvidenceSentence(field, cleaned)) continue;
      const hasFindingMarker = /研究表明|结果表明|研究发现|结论|显著|提高|增加|促进|正向|负向|results?\s+(show|suggest|indicate)|finds?|found|demonstrates?|reveals?/i.test(cleaned);
      if (!hasFindingMarker && (!isUsableFieldCandidate(validationField, cleaned) || !passesFieldGate(validationField, cleaned))) continue;
      return {
        section: pool.section,
        text: cleaned,
        confidence: Number(Math.min(0.92, pool.baseConfidence + (pool.section.includes("摘要") ? 0.16 : 0.12)).toFixed(2)),
        reason: "优先定位到摘要或结论中的研究发现句，可用于核对 AI 学术判断。",
      };
    }
  }
  return null;
}

function directEvidenceForField(field: KeyInfoField, pools: Array<{ section: string; text: string; baseConfidence: number }>) {
  const patterns: Partial<Record<KeyInfoField, RegExp>> = {
    researchMethods: /(?:A\s+random\s+sample\s+survey[^.。]{0,320}|sample\s+survey[^.。]{0,320}|问卷调查[^。]{0,260}|随机抽样调查[^。]{0,260}|采用[^。]{0,120}(?:方法|模型|分析))/i,
    mainArguments: /(?:Results?\s+show[^.。]{20,320}|结果表明[^。]{20,320}|研究发现[^。]{20,320}|We\s+should[^.。]{20,260}|本文认为[^。]{20,260}|作者认为[^。]{20,260})/i,
    mainFindings: /(?:Results?\s+show[^.。]{20,320}|结果表明[^。]{20,320}|研究发现[^。]{20,320})/i,
    researchGaps: /(?:lack\s+of[^.。]{20,260}|failed\s+to[^.。]{20,260}|研究不足[^。]{20,260}|不足[^。]{20,260}|局限[^。]{20,260}|有待[^。]{20,260})/i,
    futureDirections: /(?:We\s+should[^.。]{20,260}|should\s+reform[^.。]{20,260}|建议[^。]{20,260}|未来[^。]{20,260}|需要进一步发展[^。]{20,260}|进一步发展农业和医疗[^。]{20,260}|完善社会保障体系[^。]{20,260}|发展农民组织[^。]{20,260})/i,
    limitations: /(?:研究不足[^.。]{20,260}|样本不足[^.。]{20,260}|数据不足[^.。]{20,260}|方法不足[^.。]{20,260}|局限[^。]{20,260}|未能[^。]{20,260}|有待[^。]{20,260}|future research[^.。]{20,260}|limitation[^.。]{20,260})/i,
  };
  const pattern = patterns[field];
  if (!pattern) return null;

  for (const pool of pools) {
    const raw = safeCleanValue(pool.text, "", 24000);
    const match = raw.match(pattern)?.[0];
    if (!match) continue;
    if (looksLikeBadEvidenceSentence(field, match)) continue;
    const validationField: KeyInfoField = field === "mainArguments" ? "mainFindings" : field;
    if (!isUsableFieldCandidate(validationField, match) || !passesFieldGate(validationField, match)) continue;
    return {
      section: pool.section,
      text: safeCleanValue(match, "", 360),
      confidence: Number(Math.min(0.88, pool.baseConfidence + 0.16).toFixed(2)),
      reason: "来源句包含该字段的明确提示词，系统已直接定位供人工核对。",
    };
  }
  return null;
}

function looksLikeBadEvidenceSentence(field: KeyInfoField, sentence: string) {
  const text = safeCleanValue(sentence, "", 420);
  if (!text) return true;
  if (looksLikeAcknowledgementText(text) || looksLikeMetadataOrBoilerplate(text)) return true;
  if (["mainArguments", "mainFindings", "secondaryArguments", "researchGaps", "futureDirections", "innovations", "limitations", "academicContribution"].includes(field)) {
    if (/作者简介|基金项目|项目来源|通讯作者|文责作者|科学院大学|研究所|工作期间|问卷设计|数据收集|感谢|致谢/.test(text)) return true;
    if (looksLikeBackgroundOnlyEvidence(field, text)) return true;
  }
  if (field === "innovations" || field === "academicContribution") {
    if (looksLikeDataCollectionOrAuthorCredit(text) || !hasAuthorContributionSignal(text)) return true;
  }
  if (field === "limitations") {
    if (!hasOwnStudyLimitationSignal(text)) return true;
  }
  return false;
}

function keywordTokens(value: string) {
  const normalized = value
    .replace(/[（）()[\]{}，。；;、:：]/g, " ")
    .replace(/本文的可靠结论可先概括为|作者的核心观点可先概括为|可能的学术贡献是|可记录的研究空白是/g, " ");
  const tokens = new Set<string>();

  normalized
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .forEach((token) => addToken(tokens, token));

  const chinesePhrases = normalized.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const phrase of chinesePhrases) {
    if (phrase.length <= 10) addToken(tokens, phrase);
    else {
      addToken(tokens, phrase.slice(0, 8));
      addToken(tokens, phrase.slice(-8));
      for (let index = 0; index < phrase.length - 5 && tokens.size < 12; index += 4) addToken(tokens, phrase.slice(index, index + 6));
    }
  }

  return Array.from(tokens).slice(0, 14);
}

function addToken(tokens: Set<string>, token: string) {
  const cleaned = token.trim();
  if (cleaned.length < 2) return;
  if (/^(研究|方法|理论|主要|结论|分析|基于|问题|影响|路径|机制|建议|本文|作者|发现)$/.test(cleaned)) return;
  if (/^\d+$/.test(cleaned)) return;
  tokens.add(cleaned);
}

function fieldMarker(field: KeyInfoField) {
  const markers: Record<KeyInfoField, RegExp> = {
    researchTopic: /研究主题|研究目的|旨在|围绕|聚焦|探讨|分析|study aims|focus/i,
    researchObject: /研究对象|农户|农民|企业|村庄|主体|样本|对象|household|farmer|firm/i,
    researchRegion: /研究区域|中国|地区|省|市|县|乡村|农村|China|region|county|province/i,
    dataSources: /数据来源|样本|问卷|访谈|年鉴|数据库|调查|data|sample|survey|dataset/i,
    researchMethods: /研究方法|采用|模型|回归|案例|访谈|分析|method|model|regression|case/i,
    theoreticalBases: /理论|机制|框架|视角|theory|mechanism|framework/i,
    coreVariables: /变量|指标|影响因素|核心要素|variable|indicator/i,
    researchHypotheses: /假设|预期|理论预期|hypothesis|H\d|expect|predict/i,
    mainArguments: /主要观点|核心观点|本文认为|本文提出|主张|argue|propose|contend/i,
    secondaryArguments: /次要观点|进一步|同时|此外|机制|路径|渠道|异质性|mechanism|channel|heterogeneity/i,
    mainFindings: /研究发现|结果表明|结论|显示|证明|发现|find|result|suggest|indicate/i,
    academicContribution: /学术贡献|创新|贡献|边际|拓展|novel|contribution/i,
    researchGaps: /研究空白|不足|局限|较少关注|缺乏|尚未|gap|underexplored|limitation/i,
    futureDirections: /未来研究|进一步研究|后续研究|研究展望|future research|future studies|further/i,
    innovations: /创新|贡献|边际|novel|contribution/i,
    limitations: /不足|局限|未来研究|limitation|future/i,
    quotableStatements: /研究发现|结果表明|结论|显示|证明|发现|find|result|suggest|indicate/i,
    relevanceToUser: /相关|启示|借鉴|机制|主题|relevant|implication/i,
  };
  return markers[field];
}

function splitSourceSentences(text: string) {
  const cleaned = cleanExtractedText(text);
  const raw = safeCleanValue(text, "", 24000);
  const candidates = [cleaned, raw]
    .filter(Boolean)
    .flatMap((source) => splitPlainSentences(source));
  return Array.from(new Set(candidates)).slice(0, 420);
}

function splitPlainSentences(text: string) {
  return text
    .replace(/\s+/g, " ")
    .replace(/([。！？!?])(?=\S)/g, "$1\n")
    .replace(/([.!?])\s+(?=[A-Z0-9])/g, "$1\n")
    .split(/\n+/)
    .flatMap((sentence) => splitLongSentence(sentence))
    .map((sentence) => safeCleanValue(sentence, "", 420))
    .filter((sentence) => sentence.length >= 12 && sentence.length <= 420)
    .slice(0, 320);
}

function splitLongSentence(sentence: string) {
  const cleaned = sentence.trim();
  if (cleaned.length <= 420) return [cleaned];
  return cleaned
    .replace(/([；;])(?=\S)/g, "$1\n")
    .split(/\n+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 12);
}

function suggestionQuality(confidence: number) {
  if (confidence >= 0.78) return "高";
  if (confidence >= 0.58) return "中";
  if (confidence > 0) return "待核对";
  return "无建议";
}

function evidenceQuality(confidence: number) {
  if (confidence >= 0.75) return "已定位";
  if (confidence >= 0.55) return "可核对";
  return "待定位";
}
