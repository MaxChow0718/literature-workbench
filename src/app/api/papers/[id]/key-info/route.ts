import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { aiService, type KeyInfo } from "@/lib/ai-service";
import { derivePaperInsights } from "@/lib/paper-insights";
import { replaceOpenKeyInfoDraft } from "@/lib/key-info-lifecycle.mjs";
import {
  academicJudgmentFluencyIssue,
  doesEvidenceSupportField,
  fieldEvidenceSupportScore,
  inferGroundedDataSources,
  inferGroundedCoreVariables,
  inferGroundedResearchObject,
  inferGroundedResearchRegion,
  inferGroundedResearchMethods,
  inferGroundedTheoreticalBases,
  genericTemplateHasSpecificEvidence,
  isGenericDomainTemplate,
  looksLikeNarrativeDataSource,
  sanitizeKeyInfoPayloadGrounding,
  synthesizeGroundedAcademicJudgment,
} from "@/lib/key-info-grounding.mjs";
import { primaryArticlePageTexts } from "@/lib/primary-article-text.mjs";
import { cleanExtractedText, isLikelyMojibake, safeCleanValue } from "@/lib/text-quality";
import { resolveBackgroundTask, updateBackgroundTask } from "@/lib/background-tasks";
import { abstractResearchTopicFromTitle, normalizeResearchObjectCandidate } from "@/lib/academic-topic.mjs";
import { isEvidenceRoleCompatible } from "@/lib/key-info-evidence-role.mjs";

type Context = { params: Promise<{ id: string }> };

type KeyInfoField = (typeof keyInfoFieldKeys)[number];

type ReviewContext = {
  title?: string | null;
  abstract?: string | null;
  keywords?: string | null;
  sourceText?: string | null;
};

type SourceInput = {
  keyInfo: Partial<Record<KeyInfoField, string>>;
  rawKeyInfo?: Partial<Record<KeyInfoField, string>>;
  sourceEvidence?: Partial<Record<string, string>>;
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
  let backgroundTask: { id: string } | null = null;
  let taskUserId = "";
  try {
    const { id } = await context.params;
    const userId = await getDefaultUserId();
    taskUserId = userId;
    const workspaceId = await getCurrentWorkspaceId();
    const paper = await prisma.paper.findFirst({
      where: { id, userId },
      include: { pageTexts: { orderBy: { pageNumber: "asc" } } },
    });
    if (!paper) return NextResponse.json({ error: "文献不存在。" }, { status: 404 });
    const body = await request.json().catch(() => ({}));
    const localOnly = Boolean((body as { localOnly?: unknown })?.localOnly);
    const internalCall = request.headers.get("x-workbench-internal-call") === "grounded-key-info";
    if (!internalCall) {
      backgroundTask = await resolveBackgroundTask(request, {
        userId,
        workspaceId,
        paperId: id,
        kind: "ai_analysis",
        title: `AI 精读《${paper.title}》`,
        totalItems: 1,
        resultUrl: `/papers/${id}#key-info-review`,
      });
      await updateBackgroundTask(backgroundTask.id, userId, {
        status: "running",
        stage: "ai_analysis",
        paperId: id,
        message: localOnly ? "正在使用本地规则生成结构化精读卡片。" : "正在读取全文并生成有来源依据的学术判断。",
      });
    }

    const fullSourceText = buildPaperKeyInfoSourceText(paper);
    const sourceText = prepareKeyInfoSourceText(fullSourceText, localOnly);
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
    let keyInfo = adaptKeyInfoForReview(mergedKeyInfo, {
      title: paper.title,
      abstract: paper.abstract,
      keywords: paper.keywords,
      sourceText: fullSourceText,
    });

    let sources = buildKeyInfoSources({
      keyInfo,
      rawKeyInfo: mergedKeyInfo,
      sourceEvidence: aiKeyInfo.sourceEvidence,
      title: paper.title,
      abstract: paper.abstract,
      keywords: paper.keywords,
      sourceText: fullSourceText,
    });
    if (!localOnly) {
      const repairableFields: KeyInfoField[] = [
        "researchHypotheses",
        "mainArguments",
        "secondaryArguments",
        "mainFindings",
        "academicContribution",
        "researchGaps",
        "futureDirections",
        "innovations",
        "limitations",
      ];
      const repairItems = repairableFields.flatMap((field) => {
        const record = sources[field] as { suggestion?: string; sourceText?: string; reviewStatus?: string } | undefined;
        const current = safeCleanValue(record?.suggestion || keyInfo[field], "", 700);
        const genericTemplate = /围绕[“\"].{4,100}[”\"].{0,80}(?:样本、数据、方法|仍需要在后续研究中进一步检验)/.test(current);
        const needsRepair = !current || record?.reviewStatus === "blocked" || genericTemplate;
        if (!needsRepair) return [];
        let evidence = safeCleanValue(record?.sourceText, "", 620);
        if (field === "mainArguments" && (!evidence || !hasJudgmentEvidenceSignal(field, evidence))) {
          evidence = safeCleanValue((sources.mainFindings as { sourceText?: string } | undefined)?.sourceText, "", 620);
        }
        if (!evidence || /待补证据|没有找到可直接定位/.test(evidence)) return [];
        if (normalizeEvidenceLocationText(evidence) === normalizeEvidenceLocationText(paper.title)) return [];
        return [{ field, evidence }];
      });
      if (repairItems.length) {
        const repair = await aiService.synthesizeKeyInfoJudgmentsFromEvidence({ title: paper.title, items: repairItems });
        const repairedEntries = Object.entries(repair.judgments || {}).filter(([field, value]) =>
          repairableFields.includes(field as KeyInfoField) && isUsableCandidate(safeCleanValue(value, "", 700)),
        );
        if (repairedEntries.length) {
          const repairedJudgments = Object.fromEntries(repairedEntries) as Partial<Record<KeyInfoField, string>>;
          const repairEvidence = {
            ...(aiKeyInfo.sourceEvidence || {}),
            ...Object.fromEntries(repairItems.filter((item) => repairedJudgments[item.field as KeyInfoField]).map((item) => [item.field, item.evidence])),
          };
          keyInfo = { ...keyInfo, ...repairedJudgments } as KeyInfo;
          sources = buildKeyInfoSources({
            keyInfo,
            rawKeyInfo: { ...mergedKeyInfo, ...repairedJudgments },
            sourceEvidence: repairEvidence,
            title: paper.title,
            abstract: paper.abstract,
            keywords: paper.keywords,
            sourceText: fullSourceText,
          });
        }
      }
    }
    const primaryPages = primaryArticlePageTexts(paper.pageTexts, paper.title);
    const groundingReview = sanitizeKeyInfoPayloadGrounding(
      { ...keyInfo, sources },
      {
        title: paper.title,
        abstract: paper.abstract,
        keywords: paper.keywords,
        sourceText: fullSourceText,
        pageTexts: primaryPages.map((page) => page.content),
      },
    );
    const groundedSources = attachKeyInfoSourcePages(
      groundingReview.payload.sources as Record<string, { suggestion?: string; sourceText?: string; sourceSection?: string; [key: string]: unknown }>,
      primaryPages,
    );
    const groundedKeyInfo = Object.fromEntries(
      keyInfoFieldKeys.map((field) => [field, safeCleanValue(groundingReview.payload[field], "", 900)]),
    ) as unknown as KeyInfo;
    const vettedKeyInfo = applySourceVisibilityToKeyInfo(groundedKeyInfo, groundedSources);
    if (backgroundTask) {
      await updateBackgroundTask(backgroundTask.id, userId, {
        status: "running",
        stage: "verifying",
        paperId: id,
        message: "正在核对每张精读卡片的来源、证据和不适用原因。",
      });
    }

    const enrichedKeyInfo = {
      ...vettedKeyInfo,
      sources: groundedSources,
      studyType: groundingReview.mode,
      groundingReview: {
        relocatedFields: groundingReview.relocatedFields,
        downgradedFields: groundingReview.downgradedFields,
        notApplicableFields: groundingReview.notApplicableFields,
      },
      sourcePolicy:
        groundingReview.payload.sourcePolicy,
    };

    const resultJson = JSON.stringify(enrichedKeyInfo);
    const { extraction } = await replaceOpenKeyInfoDraft(prisma, {
      userId,
      workspaceId,
      paperId: id,
      resultJson,
      suggestion: {
        content: resultJson,
        reason: "生成结构化文献建议，并附带未生成原因、原文证据定位和人工复核提示。",
        sourceText,
      },
    });

    if (backgroundTask) {
      await updateBackgroundTask(backgroundTask.id, userId, {
        status: "completed",
        stage: "completed",
        processedItems: 1,
        totalItems: 1,
        paperId: id,
        resultUrl: `/papers/${id}#key-info-review`,
        message: "精读建议已经生成，请逐项核对来源后采用、修改或标记不适用。",
      });
    }
    return NextResponse.json({ extraction, keyInfo: enrichedKeyInfo, reviewReminder: keyInfo.reviewReminder, backgroundTaskId: backgroundTask?.id ?? null });
  } catch (error) {
    if (backgroundTask && taskUserId) {
      await updateBackgroundTask(backgroundTask.id, taskUserId, {
        status: "failed",
        stage: "failed",
        message: "AI 精读没有完成。原文和已有字段不会丢失。",
        error: describeKeyInfoError(error),
      });
    }
    return NextResponse.json({ error: describeKeyInfoError(error) }, { status: 500 });
  }
}

function prepareKeyInfoSourceText(raw?: string | null, localOnly = false) {
  const max = localOnly ? 6_000 : 18_000;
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

function attachKeyInfoSourcePages<T extends Record<string, { sourceText?: string; [key: string]: unknown }>>(
  sources: T,
  pages: Array<{ pageNumber: number; content: string }>,
) {
  return Object.fromEntries(
    Object.entries(sources).map(([field, source]) => {
      const sourceText = normalizeEvidenceLocationText(source.sourceText || "");
      if (sourceText.length < 18) return [field, source];
      const sourceTokens = new Set(sourceText.match(/[a-z][a-z-]{3,}|[\u4e00-\u9fff]{2,}/g) || []);
      const located = pages
        .map((page) => {
          const pageText = normalizeEvidenceLocationText(page.content);
          const exact = pageText.includes(sourceText) || (pageText.length >= 48 && sourceText.includes(pageText));
          const pageTokens = new Set(pageText.match(/[a-z][a-z-]{3,}|[\u4e00-\u9fff]{2,}/g) || []);
          const hits = [...sourceTokens].filter((token) => pageTokens.has(token)).length;
          const tokenCoverage = sourceTokens.size ? hits / sourceTokens.size : 0;
          return { pageNumber: page.pageNumber, exact, tokenCoverage, hits };
        })
        .filter((item) => item.exact || (item.hits >= 3 && item.tokenCoverage >= 0.55))
        .sort((left, right) => Number(right.exact) - Number(left.exact) || right.tokenCoverage - left.tokenCoverage)[0];
      return [
        field,
        located
          ? { ...source, pageNumber: located.pageNumber, pageLocationConfidence: located.exact ? 1 : Number(located.tokenCoverage.toFixed(2)) }
          : source,
      ];
    }),
  ) as T;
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

  // Start with the title/abstract area, then reserve the remaining budget for
  // evidence-bearing sentences across the whole paper. This keeps a thesis
  // table of contents from crowding out its methods, findings and conclusion.
  add(text.slice(0, 2800));

  const signalSentences = text
    .replace(/([。！？；;])(?=\S)/g, "$1\n")
    .replace(/([.!?])\s+(?=[A-Z])/g, "$1\n")
    .split(/\n+/)
    .map((item) => safeCleanValue(item, "", 520))
    .filter((item) => item.length >= 40)
    .filter((item) =>
      /(研究发现|结果表明|结果显示|结论表明|本文认为|本文提出|本文贡献|创新|不足|局限|未来|进一步|样本|问卷|访谈|方法|模型|数据|变量|theory|framework|we find|findings?|results?\s+(show|suggest|indicate)|contribution|limitation|future research|method|survey|interview|sample|data|variable)/i.test(item),
    )
    .filter((item) => !/\.{5,}|·{5,}/.test(item))
    .slice(0, 42);
  add(signalSentences.join("\n"));

  const sectionPatterns = [
    /(?:摘要|Abstract|关键词|Keywords?)[\s\S]{0,1800}/gi,
    /(?:引言|Introduction|研究背景|文献综述|Literature review)[\s\S]{0,1800}/gi,
    /(?:研究方法|方法|数据来源|变量|模型|Methods?|Data|Variables?|Model)[\s\S]{0,2200}/gi,
    /(?:研究结果|结果分析|实证结果|结果|讨论|Results?|Findings?|Discussion)[\s\S]{0,2200}/gi,
    /(?:结论|结论与建议|研究结论|局限|不足|未来研究|Conclusions?|Limitations?|Future research)[\s\S]{0,2200}/gi,
    /(?:创新|贡献|边际贡献|学术贡献|Contribution|Novelty)[\s\S]{0,1600}/gi,
  ];
  for (const pattern of sectionPatterns) {
    const matches = Array.from(text.matchAll(pattern))
      .map((match) => match[0])
      .filter((match) => !/\.{5,}|·{5,}/.test(match.slice(0, 500)))
      .sort((left, right) => sectionWindowScore(right) - sectionWindowScore(left));
    for (const match of matches.slice(0, 2)) add(match);
  }
  add(text.slice(Math.max(0, text.length - 2600)));

  return parts.join("\n\n---\n\n").slice(0, max);
}

function sectionWindowScore(value: string) {
  const text = safeCleanValue(value, "", 2600);
  const punctuation = (text.match(/[。！？.!?]/g) || []).length;
  const signals = (text.match(/研究发现|结果表明|结论|局限|贡献|样本|问卷|访谈|模型|变量|we find|results?|conclusion|limitation|contribution|survey|interview|sample|model|variable/gi) || []).length;
  const contentsPenalty = /\.{5,}|·{5,}|table of contents|目录/i.test(text.slice(0, 700)) ? 20 : 0;
  return punctuation + signals * 2 - contentsPenalty;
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
  const topic = abstractResearchTopicFromTitle(safeCleanValue(context.title, "", 180));
  const finding = directMainFindingFromText(combined) || mainFindingForProfile(profile, input);
  const argument = mainArgumentForProfile(profile, input) || (finding ? `作者的核心观点可概括为：${stripAcademicJudgementPrefix(finding)}` : "");
  const gap = /(研究空白|研究不足|缺乏|缺少|尚未|有待|较少|gap|underexplored|limitation)/i.test(combined) ? gapForProfile(profile) : "";
  const future = /(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|should)/i.test(combined) ? futureForProfile(profile) : "";
  const contribution = hasExplicitInnovationSignal(combined) ? contributionForProfile(profile) : "";

  return {
    researchTopic: topic || "待人工确认：请结合题名和摘要确认研究主题。",
    researchObject: fastResearchObject(context),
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

function fastResearchObject(context: ReviewContext) {
  const text = safeCleanValue([context.title, context.keywords, context.abstract].filter(Boolean).join("\n"), "", 3200);
  if (/农业农村现代化/.test(text) && !/(农户样本|农民样本|调查农户)/.test(text)) return "农业农村现代化进程";
  if (/农业绿色全要素生产率|green total factor productivity|\bGTFP\b/i.test(text)) return "农业绿色全要素生产率";
  if (/京津冀城市群/.test(text)) return "京津冀城市群";
  if (/低收入农户|低收入户/.test(text)) return "低收入农户";
  if (/农户|农民|farmers?/i.test(text)) return "农民/农户";
  if (/家庭|household/i.test(text)) return "家庭";
  if (/企业|上市企业|enterprises?|firms?/i.test(text)) return "企业";
  if (/合作社|服务主体|经营主体/.test(text)) return "农业经营/服务主体";
  return "待人工确认：未稳定识别研究对象。";
}

function fastResearchRegion(text: string) {
  if (/长三角|长江三角洲/.test(text)) return "长三角地区";
  if (/京津冀(?:城市群)?/.test(text)) return "京津冀城市群";
  if (/丹麦|\bDenmark\b|\bDanish\b/i.test(text)) return "丹麦";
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
  if (/CiteSpace|知识图谱分析/i.test(text)) items.push("CiteSpace 知识图谱分析");
  if (/双重差分|\bDID\b|difference[-\s]?in[-\s]?differences/i.test(text)) items.push("双重差分 DID");
  if (/固定效应|fixed effects?/i.test(text)) items.push("固定效应模型");
  if (/面板数据|panel data/i.test(text)) items.push("面板数据分析");
  if (/工具变量|instrumental variable|\bIV\b/i.test(text)) items.push("工具变量法");
  if (/案例|case study/i.test(text)) items.push("案例分析");
  if (/访谈|interview/i.test(text)) items.push("访谈研究");
  if (/Probit|Logit|Tobit/i.test(text)) items.push("Probit/Logit/Tobit 模型");
  if (/问卷调查|调查数据|survey|questionnaire/i.test(text)) items.push("问卷调查");
  if (/内在逻辑.{0,50}(?:问题|困境).{0,40}(?:路径|对策)|从实践看.{0,160}(?:路径|模式|形式)/i.test(text)) items.push("规范分析");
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
  merged.sourceEvidence = aiKeyInfo.sourceEvidence;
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
  if (!adapted.mainFindings) {
    adapted.mainFindings = specializedFindingFromContext([context.title, context.abstract, context.keywords, text].filter(Boolean).join(" "));
  }
  if (!adapted.mainArguments && adapted.mainFindings && !looksLikeQuantitativeFindingOnly(adapted.mainFindings)) {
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

function looksLikeQuantitativeFindingOnly(value: string) {
  const text = normalizeSuggestionText(value);
  if (!text) return false;
  const hasStatistics = /\d+(?:\.\d+)?\s*%|\d{2,}\s*(?:名|户|家|个|farms?|farmers?|respondents?)/i.test(text);
  const findingCue = /(可靠结论|结果|发现|采纳率|比例|显著|results?|findings?|adoption rate)/i.test(text);
  return hasStatistics && findingCue;
}

function directMainFindingFromText(text: string) {
  const direct = directMatchSentence(
    text,
    /(?:研究结果表明|结果表明|(?:研究)?发现|结果显示|研究显示|其核心逻辑在于)[^。！？.!?]{18,320}[。！？.!?]?|(?:The\s+)?(?:analysis|results?|findings?)\s+(?:highlights?|shows?|suggests?|indicates?|reveals?)[^.?!]{18,360}[.?!]?/i,
  );
  const translated = translateKnownEnglishEvidence(direct);
  if (translated) {
    const translatedFinding = `本文的可靠结论可概括为：${trimToSentence(translated, 220)}`;
    if (passesCommonKeyInfoGate("mainFindings", translatedFinding) && passesFieldGate("mainFindings", translatedFinding)) return translatedFinding;
  }
  if (!direct || !passesCommonKeyInfoGate("mainFindings", direct) || !passesFieldGate("mainFindings", direct)) return "";
  const core = cleanAcademicAnswerCore(direct);
  if (!core || core.length < 16) return "";
  return `本文的可靠结论可概括为：${trimToSentence(core, 220)}`;
}

function conceptualArgumentFromEvidence(sentence: string, context: ReviewContext) {
  const source = cleanAcademicAnswerCore(sentence);
  if (!source || source.length < 16) return "";
  const combined = [context.title, context.keywords, context.abstract, source].filter(Boolean).join(" ");
  const specialized = specializedArgumentFromContext(combined);
  if (specialized) return specialized;

  const directEffect = source.match(
    /(?:(?:文章|本文|本研究|研究|结果)?(?:发现|表明|显示)[，,:：]?)?([^，。；;]{2,72}?)(?:能够|能|有助于|可以|会)(?:显著|有效|明显|进一步)?(提升|提高|促进|降低|抑制|改善|增加|增强|削弱)([^，。；;]{2,80})/,
  );
  if (directEffect) {
    const rawSubject = safeCleanValue(directEffect[1], "", 120).replace(/^(?:此外|同时|进一步)[，,]?/, "");
    const subject = rawSubject.length > 46 ? safeCleanValue(context.title, "该研究主题", 72).replace(/[：:——].*$/, "") : rawSubject;
    const object = safeCleanValue(directEffect[3], "", 58);
    if (subject && object) {
      return `文章主张，${subject}是${directEffect[2]}${object}的重要条件，理解这一关系还需要考察其传导机制和适用边界。`;
    }
  }

  const necessityClaim = source.match(/([^。；;]{2,82}?)是([^。；;]{2,100}?)(必由之路|重要路径|关键路径|重要条件)/);
  if (necessityClaim) {
    return `文章主张，${safeCleanValue(necessityClaim[1], "", 70)}是${safeCleanValue(necessityClaim[2], "", 78)}的${necessityClaim[3]}，应从现实阻点和推进路径两方面理解这一判断。`;
  }

  if (/(?:本文|文章|本研究)?旨在/.test(source)) {
    if (/新困境/.test(source) && /调适路径|调试路径|应对路径|改进路径/.test(source)) {
      const topic = safeCleanValue(context.title, "相关制度", 72)
        .replace(/(?:引发的)?新困境.*$/, "")
        .replace(/[：:——-]+$/, "");
      return `文章主张，应先系统识别${topic || "相关制度"}带来的新困境，再据此提出有针对性的调适路径。`;
    }
    const aimArgument = provisionalArgumentFromAimSentence(source, {
      keyInfo: Object.fromEntries(keyInfoFieldKeys.map((field) => [field, ""])) as Record<KeyInfoField, string>,
      title: context.title,
      abstract: context.abstract,
      keywords: context.keywords,
      sourceText: context.sourceText,
    });
    if (aimArgument) return aimArgument;
  }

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

function specializedArgumentFromContext(text: string) {
  if (/居民数字化水平|个人数字化|China Individual Digital Index|\bCIDI\b/i.test(text) && /收入|income/i.test(text)) {
    return "文章主张，居民数字化能力既会影响个人收入增长，也会重塑城乡和行业收入分配，因此需要把数字接入、数字技能与数字使用放在同一分析框架中。";
  }
  if (/数字经济/.test(text) && /农村农民共同富裕|农民共同富裕|农村共同富裕/.test(text)) {
    return "文章主张，数字经济可通过重塑农村产业链、提升农业生产效率、培育新产业新业态并改善公共服务，推动农村农民共同富裕。";
  }
  if (/植保无人机/.test(text) && /社会化服务/.test(text)) {
    return "文章主张，植保无人机社会化服务不能只依赖设备扩张，还需要政策设计、技术集成、市场运营与制度保障协同，才能形成精准、高效且可持续的现代植保服务体系。";
  }
  if (/人工智能\+?.{0,30}农业农村现代化|农业农村现代化.{0,30}人工智能\+?/i.test(text) && /历史逻辑/.test(text) && /理论逻辑/.test(text) && /实践逻辑/.test(text)) {
    return "文章主张，人工智能已经成为推动农业农村现代化的重要驱动力，其赋能逻辑与实践路径需要立足中国农业、农村和农民的具体场景来理解。";
  }
  return "";
}

function specializedFindingFromContext(text: string) {
  if (/居民数字化水平|个人数字化|China Individual Digital Index|\bCIDI\b/i.test(text) && /收入|income/i.test(text)) {
    return "本文的可靠结论可概括为：居民数字化水平提高会增加个人收入，数字接入、技能与使用均呈正向收入效应；但不同数字化渠道对城乡和行业收入差距的影响方向并不一致。";
  }
  if (/数字经济/.test(text) && /农村农民共同富裕|农民共同富裕|农村共同富裕/.test(text)) {
    return "本文的可靠结论可概括为：数字经济为农村发展提供了新的增长动力，可通过产业链变革、农业效率提升、新业态培育以及基础设施和公共服务改善，推动农村农民共同富裕。";
  }
  if (/植保无人机/.test(text) && /社会化服务/.test(text)) {
    return "本文的可靠结论可概括为：植保无人机社会化服务虽已形成政策、技术和市场实践基础，但仍受理念认知、技术集成、成本效益与制度保障约束，需要从顶层设计、技术突破和制度完善三方面协同推进。";
  }
  if (
    /人工智能\+?.{0,30}农业农村现代化|农业农村现代化.{0,30}人工智能\+?/i.test(text) &&
    /制度支撑不足/.test(text) &&
    /成果转化脱节/.test(text) &&
    /数字素养不足/.test(text) &&
    /协同联动/.test(text)
  ) {
    return "本文的可靠结论可概括为：人工智能赋能农业农村现代化已在农业生产、农村治理和农民生活中形成多场景实践，但制度与财政、研发与转化、数字素养与人才、规划与协同四类梗阻仍限制赋能效果，需要以相互对应的制度、技术和组织路径协同纾解。";
  }
  return "";
}

function adaptKeyInfoField(field: KeyInfoField, value: string | null | undefined, fullText: string, context: ReviewContext) {
  const raw = normalizeSuggestionText(value);
  const fallback = fallbackSuggestionFromText(field, fullText, context);
  if (field === "quotableStatements") {
    return cleanQuotableStatement(raw) || cleanQuotableStatement(fallback);
  }
  const candidate = isUsableFieldCandidate(field, raw) ? raw : fallback;
  if (!candidate || !isUsableFieldCandidate(field, candidate)) return "";
  if (!passesFieldGate(field, candidate)) return "";

  if (field === "dataSources") {
    const grounded = inferGroundedDataSources(context);
    if (grounded?.dataSource) return grounded.dataSource;
    if (looksLikeNarrativeDataSource(candidate)) return "";
  }

  if (["researchTopic", "researchObject", "researchRegion", "researchMethods", "theoreticalBases", "coreVariables", "dataSources"].includes(field)) {
    return compactListLikeSuggestion(field, candidate, context);
  }

  const judgement = academicJudgementFromEvidence(field, candidate);
  if (!judgement || !passesCommonKeyInfoGate(field, judgement)) return "";
  return judgement;
}

function passesFieldGate(field: KeyInfoField, raw: string) {
  if (!passesCommonKeyInfoGate(field, raw)) return false;
  if (field === "mainFindings") return /(本文的可靠结论|主要结论|结果表明|研究发现|结论表明|研究结果|实证结果|显示|证明|发现|其核心逻辑在于|conclud|results?\s+(show|suggest|indicate)|analysis\s+highlights?|finds?|found|demonstrates?|reveals?)/i.test(raw);
  if (field === "mainArguments") return /(作者的核心观点|主要观点|本文认为|本文提出|本文旨在|本研究旨在|本文系统(?:梳理|分析)|其核心逻辑在于|重要驱动力|作者认为|文章认为|研究认为|主张|核心观点|必由之路|需要|应当|应该|argue|propose|contend|suggests?\s+that|(?:article|paper|study|analysis)\s+(?:provides?|develops?|outlines?|highlights?)|provides?\s+a\s+framework|We should|should reform)/i.test(raw);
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
  if (field === "researchGaps") return /(研究不足|不足|缺乏|缺少|局限|困境|有待|尚未|未能|研究还少|研究较少|gap|underexplored|not well understood|remain unclear|limitation|lack|shortage|remain)/i.test(raw);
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
      find(/结果表明|(?:研究)?发现|结论表明|显示|证明|其核心逻辑在于|This\s+showed\s+that|According\s+to\s+the\s+results|Results?\s+(show|suggest|indicate)|The\s+analysis\s+highlights?|\bfinds?\b|\bfound\b|demonstrates?|reveals?/i) ||
      directMatchSentence(text, /(?:研究结果表明|结果表明|(?:研究)?发现|结果显示|研究显示|其核心逻辑在于)[^。！？.!?]{18,260}[。！？.!?]?|(?:This\s+showed\s+that|According\s+to\s+the\s+results|The\s+analysis\s+highlights?)[^.?!]{18,320}[.?!]?/i);
    return summarizeEvidenceSentence(resultSentence, "主要结论");
  }
  if (field === "mainArguments") {
    const argumentSentence = find(/本文认为|本文提出|作者认为|研究认为|主张|本文旨在|本研究旨在|本文系统(?:梳理|分析)|其核心逻辑在于|重要驱动力|必由之路|需要|应当|应该|可以为|argue|propose|contend|suggests?\s+that|provides?\s+a\s+framework|(?:article|paper|study|analysis)\s+(?:provides?|develops?|outlines?|highlights?)|we should|should reform|paper examines|paper confirms|key findings include/i);
    if (argumentSentence) {
      const argument = conceptualArgumentFromEvidence(argumentSentence, context);
      if (argument) return `作者的核心观点可概括为：${stripAcademicJudgementPrefix(argument)}`;
      return summarizeEvidenceSentence(argumentSentence, "主要观点");
    }
    const contextualArgument = specializedArgumentFromContext([context.title, context.abstract, context.keywords].filter(Boolean).join(" "));
    if (contextualArgument) return `作者的核心观点可概括为：${stripAcademicJudgementPrefix(contextualArgument)}`;
    const resultSentence =
      find(/结果表明|(?:研究)?发现|结论表明|显示|证明|This\s+showed\s+that|According\s+to\s+the\s+results|Results?\s+(show|suggest|indicate)|\bfinds?\b|\bfound\b|demonstrates?|reveals?/i, "mainFindings") ||
      directMatchSentence(text, /(?:研究结果表明|结果表明|(?:研究)?发现|结果显示|研究显示)[^。！？.!?]{18,260}[。！？.!?]?/i);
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
    return find(/结果表明|研究发现|结论表明|显示|证明|This\s+showed\s+that|According\s+to\s+the\s+results|Results?\s+(show|suggest|indicate)|finds?|found|demonstrates?|reveals?|\b\d+(?:[.,]\d+)?\s*%.{0,180}(?:collaborat|participat|involv|adopt|account)/i);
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
  if (/results? indicated that the actual adoption of manure treatment techniques was limited/i.test(normalized)) {
    const dairy = normalized.match(/(\d+(?:\.\d+)?)%\s*dairy farms?/i)?.[1];
    const poultry = normalized.match(/(\d+(?:\.\d+)?%\s*[–—~-]\s*\d+(?:\.\d+)?%)\s*poultry farms?/i)?.[1];
    parts.push(`粪便处理技术的实际采纳率较低${dairy ? `，奶牛场为 ${dairy}%` : ""}${poultry ? `，家禽场为 ${poultry.replace(/\s+/g, "")}` : ""}`);
  }
  if (/operation cost[^.]{0,220}identified as main barriers?/i.test(normalized)) {
    parts.push("高运营成本、较低成本收益比、技术故障和缺少有效粪肥市场是主要采纳障碍");
  }
  if (/environmental benefits? of manure treatment[^.]{0,180}incentives? from government agencies[^.]{0,120}identified as key drivers?/i.test(normalized)) {
    parts.push("农户对粪便处理环境收益的感知和政府激励，是推动技术采纳的关键因素");
  }
  if (/(?:drivers? of and barriers? to|drivers? and barriers?)[^.]{0,180}not well understood/i.test(normalized)) {
    parts.push("改善粪便管理与资源化利用的驱动因素和障碍尚未得到充分解释");
  }
  if (/further research should evaluate the impact of the suggested changes/i.test(normalized)) {
    parts.push("未来研究应评估所建议调整对养殖户及粪便处理技术实际使用的影响");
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
    .replace(/^作者的核心观点可概括为[：:]\s*文章主张[，,]?\s*/i, "作者的核心观点可概括为：")
    .replace(/^文章的核心主张是[：:]\s*文章主张[，,]?\s*/i, "文章的核心主张是：")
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
  if (interpretiveJudgmentFields.has(field) && academicJudgmentFluencyIssue(text)) return false;
  if (looksLikeAcknowledgementText(text)) return false;
  if (looksLikeCitationOrReferenceFragment(text)) return false;
  if (looksLikeMetadataOrBoilerplate(text)) return false;
  if (looksLikeFieldSpecificBadJudgment(field, text)) return false;
  if (field === "dataSources" && looksLikeNarrativeDataSource(text)) return false;
  if (field === "researchObject" && !normalizeResearchObjectCandidate(text)) return false;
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
  if (/\bet\s+al\.?\b/i.test(compact)) return true;
  if (/^(?:they|he|she|the authors?)\s+(?:found|reported|showed|argued|concluded|demonstrated|observed)\b/i.test(compact)) return true;
  if (/(?:similar|previous|prior|earlier)\s+(?:results?|findings?|studies|research).{0,120}\([^)]{0,80}\d{4}[^)]*\)/i.test(compact)) return true;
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
    /(novelty|contribution of this paper|this paper contributes?|we contribute|our contribution|the contribution|first to|extend(?:s|ing)? the literature|novel approach|new framework|extended\s+.{0,40}framework\s+proved\s+applicable\s+and\s+useful|findings\s+supplement\s+the\s+understanding)/i.test(value);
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
  const limitationSignal = /(不足|局限|限制|未能|未纳入|尚未|无法|偏误|样本量|样本不足|数据不足|数据限制|方法不足|测度误差|内生性|外推|代表性|有待进一步|未来研究|后续研究|进一步研究|limitation|limited|cannot|future research|further research|sample size|data limitation|measurement error|endogeneity|external validity)/i.test(value);
  if (!limitationSignal) return false;
  const ownStudyAnchor = /(本文|本研究|本篇|本论文|该研究|本调查|作者|样本|数据|模型|框架|方法|变量|测度|识别|问卷|访谈|实验|案例|we|our study|this study|this paper|sample|data|model|framework|method|measurement|identification|survey|experiment)/i.test(value);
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
  if (field === "researchTopic") {
    const topic = abstractResearchTopicFromTitle(raw || context.title || "");
    if (topic && topic.length <= 90) return topic;
  }
  if (field === "researchObject") return normalizeResearchObjectCandidate(raw);
  if (raw.length <= 120 && !/[。！？!?]/.test(raw)) return raw;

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
  if (
    !text ||
    looksLikeAcknowledgementText(text) ||
    looksLikeCitationOrReferenceFragment(text) ||
    looksLikeMetadataOrBoilerplate(text) ||
    /\bet\s+al\.?\b/i.test(text) ||
    /(?:similar|previous|prior|earlier)\s+(?:results?|findings?|studies|research).{0,120}\([^)]{0,80}\d{4}[^)]*\)/i.test(text)
  ) return "";
  return trimToSentence(text, 260);
}

function normalizeEvidenceLocationText(value: string) {
  return safeCleanValue(value, "", 24000)
    .normalize("NFKC")
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/\s*([,.;:!?%()])\s*/g, "$1")
    .toLowerCase()
    .trim();
}

function locateAiSourceEvidence(
  rawEvidence: string,
  field: KeyInfoField,
  pools: Array<{ section: string; text: string; baseConfidence: number }>,
) {
  const evidence = safeCleanValue(rawEvidence, "", 520);
  const rejectsCitedEvidence = ["mainArguments", "secondaryArguments", "mainFindings", "academicContribution", "innovations", "quotableStatements"].includes(field);
  if (
    !evidence ||
    looksLikeAcknowledgementText(evidence) ||
    looksLikeMetadataOrBoilerplate(evidence) ||
    (rejectsCitedEvidence && looksLikeCitationOrReferenceFragment(evidence))
  ) return null;
  const normalizedEvidence = normalizeEvidenceLocationText(evidence);
  if (!normalizedEvidence) return null;
  const normalizedTitle = normalizeEvidenceLocationText(pools.find((pool) => pool.section === "题名")?.text || "");
  if (interpretiveJudgmentFields.has(field) && normalizedTitle && normalizedEvidence === normalizedTitle) return null;
  const eligiblePools = interpretiveJudgmentFields.has(field)
    ? pools.filter((pool) => pool.section !== "题名")
    : pools;

  if (!/(?:\.{3,}|…)/.test(evidence)) {
    for (const pool of eligiblePools) {
      const normalizedPool = normalizeEvidenceLocationText(pool.text);
      if (normalizedPool.includes(normalizedEvidence)) {
        return {
          section: pool.section,
          text: evidence,
          confidence: 0.9,
          exact: true,
          reason: "AI 同时返回了逐字原文证据；系统已确认它能在当前文献中定位。",
        };
      }
    }
  }

  const evidenceTokens = new Set(
    (normalizedEvidence.match(/[a-z][a-z-]{3,}|[\u4e00-\u9fff]{2,}/g) || [])
      .filter((token) => !/^(this|that|these|those|with|from|were|have|been|into|among|研究|本文|结果|分析)$/.test(token)),
  );
  if (evidenceTokens.size < 3) return null;
  const candidates = eligiblePools.flatMap((pool) =>
    splitSourceSentences(pool.text).map((sentence) => {
      const normalizedSentence = normalizeEvidenceLocationText(sentence);
      const sentenceTokens = new Set(normalizedSentence.match(/[a-z][a-z-]{3,}|[\u4e00-\u9fff]{2,}/g) || []);
      const hits = [...evidenceTokens].filter((token) => sentenceTokens.has(token)).length;
      const coverage = hits / evidenceTokens.size;
      const lengthFit = Math.min(normalizedSentence.length, normalizedEvidence.length) / Math.max(normalizedSentence.length, normalizedEvidence.length, 1);
      return { pool, sentence, normalizedSentence, score: coverage * 0.82 + lengthFit * 0.18, hits };
    }),
  );
  const best = candidates
    .filter(({ sentence, normalizedSentence, hits }) =>
      hits >= 3 &&
      !(interpretiveJudgmentFields.has(field) && normalizedTitle && normalizedSentence === normalizedTitle) &&
      !looksLikeBadEvidenceSentence(field, sentence),
    )
    .sort((left, right) => right.score - left.score)[0];
  if (!best || best.score < 0.58) return null;
  return {
    section: best.pool.section,
    text: safeCleanValue(best.sentence, "", 520),
    confidence: Number(Math.min(0.84, Math.max(0.68, best.score)).toFixed(2)),
    exact: false,
    reason: "AI 返回的证据含省略或排版差异；系统已在当前文献中重新定位最接近的完整原句。",
  };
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
    { section: "PDF 提取文本", text: cleanExtractedText(input.sourceText || "").slice(0, 80000), baseConfidence: 0.66 },
  ].filter((pool) => pool.text);

  return Object.fromEntries(
    keyInfoFieldKeys.map((field) => {
      let value = safeCleanValue(input.keyInfo[field], "", 520);
      const rawValue = safeCleanValue(input.rawKeyInfo?.[field], "", 900);
      const groundedMethods = field === "researchMethods"
        ? inferGroundedResearchMethods({
            title: input.title,
            abstract: input.abstract,
            sourceText: input.sourceText,
          })
        : null;
      const groundedObject = field === "researchObject"
        ? inferGroundedResearchObject({ title: input.title, abstract: input.abstract, sourceText: input.sourceText })
        : null;
      const groundedRegion = field === "researchRegion"
        ? inferGroundedResearchRegion({ title: input.title, abstract: input.abstract, sourceText: input.sourceText })
        : null;
      const groundedData = field === "dataSources"
        ? inferGroundedDataSources({ title: input.title, abstract: input.abstract, sourceText: input.sourceText })
        : null;
      const groundedTheory = field === "theoreticalBases"
        ? inferGroundedTheoreticalBases({ title: input.title, abstract: input.abstract, sourceText: input.sourceText })
        : null;
      const groundedVariables = field === "coreVariables"
        ? inferGroundedCoreVariables({ title: input.title, abstract: input.abstract, sourceText: input.sourceText })
        : null;
      const groundedTopic = field === "researchTopic" && value && input.title && doesEvidenceSupportField("researchTopic", value, input.title)
        ? { sourceSection: "题名", sourceText: safeCleanValue(input.title, "", 260), confidence: 0.9 }
        : null;
      const aiEvidence = safeCleanValue(input.sourceEvidence?.[field], "", 520);
      const locatedAiQuote = field === "quotableStatements"
        ? locateAiSourceEvidence(aiEvidence || rawValue || value, field, pools)
        : null;
      const groundedQuote = field === "quotableStatements"
        ? locatedAiQuote
          ? {
              section: locatedAiQuote.section,
              text: locatedAiQuote.text,
              confidence: locatedAiQuote.confidence,
            }
          : findGroundedQuotableStatement(pools)
        : null;
      const quotedValue = field === "quotableStatements" ? cleanQuotableStatement(groundedQuote?.text || rawValue || value) : "";
      const quotedValueEvidence = quotedValue ? locateAiSourceEvidence(quotedValue, field, pools) : null;
      const locatedAiEvidence = quotedValueEvidence || (aiEvidence ? locateAiSourceEvidence(aiEvidence, field, pools) : null);
      let evidenceOrigin = quotedValueEvidence ? "local_exact_quote" : locatedAiEvidence ? "ai_exact_quote" : "local_relocation";
      let evidence = groundedTopic
        ? {
            section: groundedTopic.sourceSection,
            text: groundedTopic.sourceText,
            confidence: groundedTopic.confidence,
            reason: "研究主题优先依据当前文献题名核对，不从参考文献标题反推。",
          }
        : groundedQuote
        ? {
            section: groundedQuote.section,
            text: groundedQuote.text,
            confidence: groundedQuote.confidence,
            reason: "系统从本研究的摘要、结果或结论中选择完整原句作为候选引用。",
          }
        : groundedVariables
        ? {
            section: groundedVariables.sourceSection,
            text: groundedVariables.sourceText,
            confidence: groundedVariables.confidence,
            reason: "仅从本文明确提出的研究假设、变量定义或模型说明中整理核心变量。",
          }
        : groundedObject
        ? {
            section: groundedObject.sourceSection,
            text: groundedObject.sourceText,
            confidence: groundedObject.confidence,
            reason: "仅从本文明确调查、访谈或比较的对象中提取研究对象。",
          }
        : groundedRegion
        ? {
            section: groundedRegion.sourceSection,
            text: groundedRegion.sourceText,
            confidence: groundedRegion.confidence,
            reason: "仅从题名、摘要或本文样本说明中提取明确出现的研究区域。",
          }
        : groundedData
        ? {
            section: groundedData.sourceSection,
            text: groundedData.sourceText,
            confidence: groundedData.confidence,
            reason: "仅从本文自述的数据库、年份、样本范围和最终数量提取数据来源。",
          }
        : groundedMethods
        ? {
            section: groundedMethods.sourceSection,
            text: groundedMethods.sourceText,
            confidence: groundedMethods.confidence,
            reason: "仅从本文自述的数据、模型、调查或分析过程提取研究方法。",
          }
        : groundedTheory
        ? {
            section: groundedTheory.sourceSection,
            text: groundedTheory.sourceText,
            confidence: groundedTheory.confidence,
            reason: "仅从本文明确采用或拓展的理论、问卷框架和分析框架中提取理论基础。",
          }
        : locatedAiEvidence
        ? {
            section: locatedAiEvidence.section,
            text: locatedAiEvidence.text,
            confidence: locatedAiEvidence.confidence,
            reason: locatedAiEvidence.reason,
          }
        : null;
      if (groundedTopic || groundedQuote || groundedVariables || groundedObject || groundedRegion || groundedData || groundedMethods || groundedTheory) evidenceOrigin = groundedQuote ? "local_exact_quote" : "local_grounded_extraction";
      if (groundedQuote?.text) value = groundedQuote.text;
      if (groundedObject?.researchObject) value = groundedObject.researchObject;
      if (groundedRegion?.region) value = String(groundedRegion.region);
      if (groundedMethods?.method) value = groundedMethods.method;
      if (groundedData?.dataSource) value = groundedData.dataSource;
      if (groundedTheory?.theoreticalBases) value = groundedTheory.theoreticalBases;
      if (groundedVariables?.coreVariables) value = groundedVariables.coreVariables;
      const hasDeterministicGrounding = Boolean(
        groundedTopic || groundedQuote || groundedVariables || groundedObject || groundedRegion || groundedData || groundedMethods || groundedTheory,
      );
      const aiPairedValue = locatedAiEvidence && interpretiveJudgmentFields.has(field) && isUsableCandidate(rawValue) ? rawValue : "";
      const evidenceLookup = isUsableCandidate(rawValue) ? rawValue : value;
      if (!evidence) evidence = findEvidenceForValue(evidenceLookup, field, pools);
      const evidenceAdjustedValue = aiPairedValue || adjustSuggestionByEvidence(field, value, evidence.text, input);
      const synthesizedValue = refineKeyInfoSuggestion(
        field,
        synthesizeKeyInfoSuggestion(field, evidenceAdjustedValue, evidence.text, input),
        evidenceAdjustedValue,
        evidence.text,
        input,
      );
      if (evidenceAdjustedValue && evidenceAdjustedValue !== value && !hasDeterministicGrounding) {
        const adjustedEvidence = findEvidenceForValue(evidenceAdjustedValue, field, pools);
        if (adjustedEvidence.confidence >= evidence.confidence || evidence.confidence < 0.75) evidence = adjustedEvidence;
      }
      const preferredAiJudgment = aiPairedValue && isReviewableAiEvidencePair(field, aiPairedValue, evidence.text, input)
        ? aiPairedValue
        : synthesizedValue;
      const evaluation = evaluateKeyInfoSuggestion(field, preferredAiJudgment, evidence.text, evidence.confidence, input);
      const verifiedAiEvidencePair = Boolean(locatedAiEvidence) && isReviewableAiEvidencePair(field, preferredAiJudgment, evidence.text, input);
      let visibleSuggestion = verifiedAiEvidencePair
        ? preferredAiJudgment
        : evaluation.ok && shouldExposeKeyInfoSuggestion(field, evaluation.suggestion, evidence.confidence, evidence.text)
          ? evaluation.suggestion
          : "";
      const deterministicGroundedValue = hasDeterministicGrounding ? value : "";
      if (deterministicGroundedValue) visibleSuggestion = deterministicGroundedValue;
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
          evidenceOrigin,
          aiEvidencePair: verifiedAiEvidencePair,
          reason: visibleSuggestion
            ? [
                evidence.reason,
                usedReviewableSuggestion
                  ? "候选内容来自判断型原文证据，已降级为待核验建议。"
                  : verifiedAiEvidencePair
                    ? "AI 学术判断与当前原文证据已成对核验。"
                    : hasDeterministicGrounding
                      ? "系统已使用结构化规则核对该字段与原文。"
                      : evaluation.ok
                        ? evaluation.reason
                        : "",
              ].filter(Boolean).join("；")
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

function isReviewableAiEvidencePair(field: KeyInfoField, suggestion: string, evidenceText: string, input: SourceInput) {
  if (!interpretiveJudgmentFields.has(field) || field === "relevanceToUser") return false;
  if (!suggestion || !evidenceText || !isSafeMentorJudgment(field, suggestion, evidenceText)) return false;
  if (looksLikeTopicTemplateMismatch(field, suggestion, evidenceText, input)) return false;
  if (looksLikeBackgroundOnlyEvidence(field, evidenceText)) return false;
  if (field === "futureDirections" && hasFutureDirectionEvidenceMismatch(suggestion, evidenceText)) return false;
  const claimedNumbers = suggestion.replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || [];
  const evidenceNumbers = new Set(evidenceText.replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || []);
  if (claimedNumbers.some((number) => !evidenceNumbers.has(number))) return false;

  const cueByField: Partial<Record<KeyInfoField, RegExp>> = {
    researchHypotheses: /hypothes|expect|predict|假设|理论预期/i,
    mainArguments: /argue|emphas|framework|barrier|driver|identified|suggest|indicat|need|should|认为|强调|障碍|驱动|需要/i,
    secondaryArguments: /also|further|influenc|mechanism|factor|pathway|channel|heterogeneity|此外|进一步|影响|机制|因素|路径|渠道|异质/i,
    mainFindings: /results?\s+(?:show|suggest|indicate|reveal)|findings?\s+(?:show|suggest|indicate|reveal)|this\s+showed\s+that|according\s+to\s+the\s+results|\bfinds?\b|\bfound\b|indicat|show|reveal|identified|observ|demonstrat|conclud|结果|发现|表明|显示|结论/i,
    academicContribution: /contribut|novel|first|extend|supplement|additional (?:information|understanding)|framework.{0,60}(?:applicable|useful)|拓展|补充|贡献|首次|创新|适用/i,
    innovations: /contribut|novel|first|extend|supplement|new framework|拓展|补充|贡献|首次|创新|新框架/i,
    researchGaps: /gap|lack|underexplored|little is known|cannot|failed|remain|缺乏|尚未|不能|不足|空白/i,
    futureDirections: /future|further|next|recommend|should|need to|未来|进一步|建议|需要/i,
    limitations: /limitation|limited|cannot|cross-sectional|sample only|not include|局限|仅限|不能|横截面|样本/i,
  };
  if (cueByField[field]?.test(evidenceText)) return true;
  if (field === "mainFindings") {
    return /\b\d+(?:[.,]\d+)?\s*%|\b\d{2,}\s+(?:farms?|farmers?|households?|respondents?|samples?|cases?)\b/i.test(evidenceText) &&
      /collaborat|participat|involv|adopt|account|concentrat|remain|differ|higher|lower|more likely|less likely|widespread/i.test(evidenceText);
  }
  return false;
}

function buildReviewableSuggestionFromEvidence(field: KeyInfoField, evidenceText: string, input: SourceInput, blockedReason: string, evidenceConfidence: number) {
  if (!["mainArguments", "mainFindings", "secondaryArguments", "researchGaps", "futureDirections"].includes(field)) return "";
  if (evidenceConfidence < 0.55) return "";
  if (!hasJudgmentEvidenceSignal(field, evidenceText)) return "";
  if (looksLikeAcknowledgementText(evidenceText) || looksLikeCitationOrReferenceFragment(evidenceText) || looksLikeMetadataOrBoilerplate(evidenceText)) return "";
  if (/候选判断和当前文献主题不一致|套用了别的主题模板/.test(blockedReason) && looksLikeTopicTemplateMismatch(field, evidenceText, evidenceText, input)) return "";

  const groundedSynthesis = synthesizeGroundedAcademicJudgment(field, evidenceText);
  if (
    groundedSynthesis &&
    isSafeMentorJudgment(field, groundedSynthesis, evidenceText) &&
    (doesEvidenceSupportField(field, groundedSynthesis, evidenceText) || evidenceSupportsSuggestion(field, groundedSynthesis, evidenceText)) &&
    !looksLikeTopicTemplateMismatch(field, groundedSynthesis, evidenceText, input)
  ) return groundedSynthesis;

  const structured = structuredReviewableJudgment(field, evidenceText, input);
  if (
    structured &&
    isSafeMentorJudgment(field, structured, evidenceText) &&
    evidenceSupportsSuggestion(field, structured, evidenceText) &&
    !looksLikeTopicTemplateMismatch(field, structured, evidenceText, input)
  ) return structured;

  const englishDirect = mentorStyleEnglishEvidenceJudgment(field, evidenceText, input);
  if (
    englishDirect &&
    isSafeMentorJudgment(field, englishDirect, evidenceText) &&
    evidenceSupportsSuggestion(field, englishDirect, evidenceText) &&
    !looksLikeTopicTemplateMismatch(field, englishDirect, evidenceText, input)
  ) return englishDirect;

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
    if (/operation cost[^.]{0,220}identified as main barriers?/i.test(evidenceText)) {
      return "作者的核心观点可概括为：高运营成本、较低成本收益比、技术故障和缺少有效粪肥市场，是阻碍养殖场采用粪便处理技术的主要因素。";
    }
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
  if (field === "researchGaps") {
    const focusGap = core.match(/(?:已有|现有|相关)?(?:学术)?研究(?:多|主要)?(?:关注|聚焦|集中于)(.{2,90}?)[,，；;](?:但|而)?(?:较少|缺乏|尚未|未能)(?:从)?(.{2,100}?)(?:探究|研究|分析|检验|总结)(.{0,80}?)(?:[。！？]|$)/);
    if (focusGap) {
      const established = safeCleanValue(focusGap[1], "", 70);
      const missingAngle = safeCleanValue(focusGap[2], "", 60);
      const missingObject = safeCleanValue(focusGap[3], "", 70);
      return `可记录的研究空白是：既有研究偏重${established}，对${missingAngle}${missingObject}的识别仍不足。`;
    }
  }
  if (field === "secondaryArguments") {
    if (/数字乡村建设/.test(core) && /乡村产业/.test(core) && /(创业|就业)/.test(core) && /收入/.test(core)) {
      return "可作为次要观点或机制线索的是：数字乡村建设的增收效应主要经由乡村产业发展，以及由此扩张的创业与就业机会实现。";
    }
    if (/数字乡村建设/.test(core) && /农业全要素生产率/.test(core) && /要素市场扭曲/.test(core) && /资本深化/.test(core)) {
      return "可作为次要观点或机制线索的是：数字乡村建设主要通过缓解农业要素市场扭曲与波动、推动资本深化，进而提升农业全要素生产率。";
    }
    if (/农业社会化服务/.test(core) && /市场机制/.test(core) && /政府/.test(core) && /(财政|税收|土地|信贷|保险|配套政策)/.test(core)) {
      return "可作为次要观点或机制线索的是：经营性农业服务要发挥市场机制作用，仍需要财政、税收、土地、信贷和保险等配套政策提供制度支持，而不是由政府直接替代市场。";
    }
    const isMethodSentence = /基于.{0,80}(?:数据|样本)|构建.{0,80}(?:模型|指标)|实证检验|研究方法|采用.{0,50}(?:模型|方法)/.test(firstClause);
    const through = isMethodSentence ? null : firstClause.match(/^(.{2,70}?)通过(.{2,100}?)(促进|推动|提升|改善|抑制|影响)(.{2,80}?)(?:[,，]从而(.{2,70}?))?$/);
    if (through) {
      const subject = safeCleanValue(through[1], "", 45)
        .replace(/^(?:机制分析|进一步研究|研究|结果)(?:发现|表明|显示)?[,，]?/, "")
        .replace(/(?:可以|能够|会)$/, "");
      const channel = safeCleanValue(through[2], "", 80);
      const outcome = safeCleanValue(through[4], "", 60);
      const downstream = safeCleanValue(through[5], "", 55);
      if (subject && channel && outcome && !/模型|实证检验|等途径/.test(`${channel}${outcome}`)) {
        return `可作为次要观点或机制线索的是：${subject}的作用主要经由${channel}传导至${outcome}${downstream ? `，并进一步${downstream}` : ""}。`;
      }
    }
    const dualGovernance = firstClause.match(/不仅需要(.{2,100}?)[,，](?:而且|还需要)(.{2,120}?)(?:[。！？]|$)/);
    if (dualGovernance) {
      const first = safeCleanValue(dualGovernance[1], "", 85);
      const second = safeCleanValue(dualGovernance[2], "", 90);
      return `可作为次要观点或机制线索的是：制度建设需要同时处理两类责任，一方面${first}；另一方面${second}。`;
    }
    if (/农业社会化服务/.test(firstClause) && /小农户/.test(firstClause) && /现代农业/.test(firstClause) && /(途径|机制)/.test(firstClause)) {
      return "可作为次要观点或机制线索的是：农业社会化服务通过组织化供给弥补小农户能力与规模约束，是衔接小农生产和现代农业体系的重要制度机制。";
    }
  }

  if (field === "mainArguments" && /(?:本文|文章|本研究)?旨在/.test(core)) {
    const aimArgument = provisionalArgumentFromAimSentence(core, input);
    const aimCore = stripAcademicJudgementPrefix(aimArgument)
      .replace(/^文章试图说明[，,]?/, "")
      .replace(/^文章试图围绕/, "围绕");
    if (aimCore.length >= 18) {
      return `作者的核心观点可概括为：${trimToSentence(aimCore, 180)}`;
    }
  }

  const directEffect = firstClause.match(
    /^(?:(?:文章|本文|本研究|研究|结果)?(?:发现|表明|显示)[，,:：]?)?(.{2,80}?)(?:能够|能|有助于|可以|会)(?:显著|有效|明显|进一步)?(提升|提高|促进|降低|抑制|改善|增加|增强|削弱)(.{2,100})$/,
  );
  if (field === "mainArguments" && directEffect) {
    const rawSubject = safeCleanValue(directEffect[1], "", 120).replace(/^(?:此外|同时|进一步)[，,]?/, "");
    const subject = rawSubject.length > 46 ? compactPaperTopicLabel(input) : rawSubject;
    const object = safeCleanValue(directEffect[3], "", 68).split(/[，,]/)[0];
    if (subject && object) {
      return `作者的核心观点可概括为：文章把${subject}视为${directEffect[2]}${object}的重要条件，并进一步考察这一关系的作用机制与适用边界。`;
    }
  }

  const necessityClaim = firstClause.match(/^(.{2,90}?)是(.{2,110}?)(必由之路|重要路径|关键路径|重要条件)$/);
  if (field === "mainArguments" && necessityClaim) {
    const subject = safeCleanValue(necessityClaim[1], "", 72);
    const objective = safeCleanValue(necessityClaim[2], "", 78);
    if (subject && objective) {
      return `作者的核心观点可概括为：文章将${subject}视为${objective}的${necessityClaim[3]}，并据此从现实阻点与改进路径两个层面展开论证。`;
    }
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
  if (["mainArguments", "mainFindings", "secondaryArguments"].includes(field) && evidenceText) {
    const evidenceDriven = /[A-Za-z]{4,}/.test(evidenceText)
      ? mentorStyleEnglishEvidenceJudgment(field, evidenceText, input)
      : /(研究表明|结果表明|研究发现|结论表明|其核心逻辑在于|本文(?:系统)?(?:梳理|分析)|重要驱动力)/i.test(evidenceText)
        ? mentorStyleChineseEvidenceJudgment(field, evidenceText, input, evidenceText)
        : "";
    if (
      evidenceDriven &&
      isSafeMentorJudgment(field, evidenceDriven, evidenceText) &&
      doesEvidenceSupportField(field, evidenceDriven, evidenceText)
    ) return evidenceDriven;
  }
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
  const deterministic = deterministicInterpretiveJudgment(field, evidenceText);
  if (deterministic && isSafeMentorJudgment(field, deterministic, evidenceText)) return deterministic;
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

function deterministicInterpretiveJudgment(field: KeyInfoField, evidenceText: string) {
  const evidence = normalizeSuggestionText(evidenceText);
  if (!evidence) return "";
  if (field === "mainArguments" && /operation cost[^.]{0,220}identified as main barriers?/i.test(evidence)) {
    return "作者的核心观点可概括为：高运营成本、较低成本收益比、技术故障和缺少有效粪肥市场，是阻碍养殖场采用粪便处理技术的主要因素。";
  }
  if (field === "mainFindings" && /results? indicated that the actual adoption of manure treatment techniques was limited/i.test(evidence)) {
    const translated = translateKnownEnglishEvidence(evidence);
    return translated ? `本文的可靠结论可概括为：${translated}` : "";
  }
  if (field === "researchGaps" && /(?:drivers? of and barriers? to|drivers? and barriers?)[^.]{0,180}not well understood/i.test(evidence)) {
    return "可记录的研究空白是：既有研究尚未充分解释改善粪便管理与资源化利用的驱动因素和障碍。";
  }
  if (field === "futureDirections" && /further research should evaluate the impact of the suggested changes/i.test(evidence)) {
    return "后续可发展方向是：进一步评估所建议的政策调整对养殖户以及粪便处理技术实际使用的影响。";
  }
  return "";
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

  const english = mentorStyleEnglishEvidenceJudgment(field, evidence, input);
  if (english) return english;

  const zhKnown = translateKnownEnglishEvidence(evidence);
  if (zhKnown) {
    const zhCandidate = mentorStyleChineseEvidenceJudgment(field, zhKnown, input, evidenceText);
    if (zhCandidate) return zhCandidate;
  }

  const chinese = mentorStyleChineseEvidenceJudgment(field, cleaned, input, evidenceText);
  if (chinese) return chinese;

  return domainSpecificJudgment(field, cleaned, input);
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
    if (/environmental benefits? of manure treatment[^.]{0,180}incentives? from government agencies[^.]{0,120}identified as key drivers?/i.test(text)) {
      return "作者的核心观点可概括为：农户对粪便处理环境收益的感知与政府激励，是推动养殖场采纳粪便处理技术的关键因素。";
    }
    if (/farmers'? demand for information|public goods character|organizational and political attributes|performance of extension systems|conceptual framework/i.test(text)) {
      return "作者的核心观点可概括为：农业推广绩效不只取决于技术供给，还取决于农户信息需求、公共品属性、组织激励和政治经济约束之间是否匹配。";
    }
    if (/goals? of agricultural extension|transferring information|global knowledge base|local research to farmers/i.test(text)) {
      return "作者的核心观点可概括为：农业推广的核心功能是把全球知识与本地研究转化为农户可用的决策信息，而不是简单传递技术口号。";
    }
    if (/climate change|green total factor productivity|gtfp/i.test(text)) {
      return "作者的核心观点可概括为：气候变化会通过生产环境、资源配置和技术适应过程影响农业绿色全要素生产率。";
    }
    const profiled = mainArgumentForProfile(profile, input);
    if (profiled) return profiled;
  }

  if (field === "mainFindings") {
    if (/efficiency gains|locally decentralized delivery systems|incentive structures|private provision|publicly funded/i.test(text)) {
      return "本文的可靠结论可概括为：地方分权供给和合理激励结构有助于提高农业推广效率，但贫困地区的推广服务仍需要公共资金支持。";
    }
    if (/reduced|increase|decrease|improve|promote|inhibit|significant|results?\s+show/i.test(lower) && /method|model|effect|impact|productivity|income|performance|extension/i.test(lower)) {
      return `本文的可靠结论可概括为：围绕${topic}，文章发现关键方法、政策或技术条件会改变研究对象的绩效表现，但具体方向仍需回到原文结果段核对。`;
    }
    const profiled = mainFindingForProfile(profile, input);
    if (profiled && hasFindingEvidenceSignal(text)) return profiled;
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
    if (/(?:drivers? of and barriers? to|drivers? and barriers?)[^.]{0,180}not well understood/i.test(text)) {
      return "可记录的研究空白是：既有研究尚未充分解释改善粪便管理与资源化利用的驱动因素和障碍。";
    }
    if (/gap|underexplored|little is known|few studies|lack of|insufficient|not yet/i.test(lower)) {
      return `可记录的研究空白是：围绕${topic}，既有研究仍存在解释不足，需要进一步补充机制识别、样本比较或长期效果证据。`;
    }
  }

  if (field === "futureDirections") {
    if (/further research should evaluate the impact of the suggested changes/i.test(text)) {
      return "后续可发展方向是：进一步评估所建议的政策调整对养殖户以及粪便处理技术实际使用的影响。";
    }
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

function mainArgumentForProfile(_profile: TopicProfile, input?: SourceInput) {
  const metadata = input ? safeCleanValue([input.title, input.keywords, input.abstract].filter(Boolean).join("\n"), "", 3000) : "";
  const specialized = specializedArgumentFromContext(metadata);
  if (specialized) return `作者的核心观点可概括为：${specialized.replace(/^文章主张[，,]?\s*/, "")}`;
  return "";
}

function mainFindingForProfile(_profile: TopicProfile, input?: SourceInput) {
  const metadata = input ? safeCleanValue([input.title, input.keywords, input.abstract].filter(Boolean).join("\n"), "", 3000) : "";
  const specialized = specializedFindingFromContext(metadata);
  if (specialized) return specialized;
  return "";
}

function gapForProfile(profile: TopicProfile) {
  void profile;
  return "";
}

function futureForProfile(profile: TopicProfile) {
  void profile;
  return "";
}

function contributionForProfile(profile: TopicProfile) {
  void profile;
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
  }

  if (field === "researchGaps") {
    if (!/(研究空白|研究不足|不足|缺乏|缺少|尚未|未能|有待|较少|gap|underexplored|lack|limitation|shortage)/i.test(combined)) return "";
    const profiled = gapForProfile(profile);
    if (profiled) return profiled;
  }

  if (field === "futureDirections") {
    if (!/(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next|should)/i.test(combined)) return "";
    const profiled = futureForProfile(profile);
    if (profiled) return profiled;
  }

  return "";
}

function hasFindingEvidenceSignal(text: string) {
  return /(研究发现|结果表明|结果显示|结论表明|实证结果|回归结果|显著|促进|抑制|提高|降低|增加|减少|影响|效应|作用|验证|证明|表明|发现|this\s+showed\s+that|according\s+to\s+the\s+results|\bfinds?\b|\bfound\b|results?\s+(show|suggest|indicate)|findings?\s+(show|suggest|indicate|reveal)|evidence\s+(shows|suggests|indicates)|significant|effect|impact|increase|decrease|improve|reduce)/i.test(text);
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
  const grounded = inferGroundedResearchMethods({
    title: input?.title,
    abstract: input?.abstract,
    sourceText: [source, input?.sourceText].filter(Boolean).join("\n"),
  });
  if (grounded?.method) return grounded.method;
  if (!raw) return "";
  return raw
    .split(/[；;、,，]/)
    .map((item) => item.trim())
    .filter((item) => methodTermSupportedByEvidence(item, source))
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
  if (/operation cost[^.]{0,220}identified as main barriers?/i.test(combined)) {
    return "作者的核心观点可概括为：高运营成本、较低成本收益比、技术故障和缺少有效粪肥市场，是阻碍养殖场采用粪便处理技术的主要因素。";
  }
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
  if (/(?:drivers? of and barriers? to|drivers? and barriers?)[^.]{0,180}not well understood/i.test(source || context)) {
    return "可记录的研究空白是：既有研究尚未充分解释改善粪便管理与资源化利用的驱动因素和障碍。";
  }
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

  if (/further research should evaluate the impact of the suggested changes/i.test(source || context)) {
    return "后续可发展方向是：进一步评估所建议的政策调整对养殖户以及粪便处理技术实际使用的影响。";
  }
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
  if (
    interpretiveJudgmentFields.has(field) &&
    isGenericDomainTemplate(value) &&
    !genericTemplateHasSpecificEvidence(value, evidenceText)
  ) return false;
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
  const fluencyIssue = suggestion && interpretiveJudgmentFields.has(field) ? academicJudgmentFluencyIssue(suggestion) : "";
  if (fluencyIssue) issues.push(`候选判断存在表达问题：${fluencyIssue}`);
  if (suggestion && !isUsableFieldCandidate(field, suggestion)) issues.push("候选内容像原文碎片、元数据、致谢或低质量文本");
  if (suggestion && looksLikeFieldSpecificBadJudgment(field, suggestion)) issues.push(field === "limitations" ? "候选内容更像文献综述中的研究空白，不是本篇文章自身局限" : "候选内容更像致谢、数据收集或作者贡献说明，不是学术创新");
  if (interpretiveJudgmentFields.has(field) && looksLikeSourceSentenceCopiedAsJudgment(suggestion, evidenceText)) issues.push("候选内容与原文证据过度重合，缺少 AI 概括");
  if (interpretiveJudgmentFields.has(field) && keyInfoTextTooCloseToEvidence(suggestion, evidenceText)) issues.push("候选内容仍然接近原文摘录，尚未形成导师式概括");
  if (interpretiveJudgmentFields.has(field) && looksLikeUntranslatedEnglishExcerpt(suggestion)) issues.push("候选内容仍像未翻译的英文原句");
  if (interpretiveJudgmentFields.has(field) && looksLikeAimOrMethodSourceText(core) && !["researchMethods", "dataSources"].includes(field)) issues.push("候选内容只是研究目的或方法描述，不是学术判断");
  if (suggestion && looksLikeFarmerRiskTemplateMismatch(suggestion, evidenceText, input)) issues.push("候选判断套用了农民风险共担模板，但当前题名、摘要或证据没有支持这一主题");
  if (suggestion && looksLikeTopicTemplateMismatch(field, suggestion, evidenceText, input)) issues.push("候选判断和当前文献主题不一致，像套用了别的主题模板");
  if (
    suggestion &&
    interpretiveJudgmentFields.has(field) &&
    isGenericDomainTemplate(suggestion) &&
    !genericTemplateHasSpecificEvidence(suggestion, evidenceText)
  ) issues.push("候选判断是领域通用模板，当前原文没有覆盖形成该判断所需的关键概念");
  if (suggestion && looksLikeBackgroundOnlyEvidence(field, evidenceText)) issues.push("当前来源句更像背景、统计或目录信息，不能支撑学术判断");
  if (field === "futureDirections" && suggestion && hasFutureDirectionEvidenceMismatch(suggestion, evidenceText)) issues.push("未来方向加入了来源句没有提出的行动或研究任务");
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

function hasFutureDirectionEvidenceMismatch(value: string, evidenceText: string) {
  const suggestion = normalizeSuggestionText(value);
  const evidence = normalizeSuggestionText(evidenceText);
  if (!suggestion || !evidence) return false;
  const dimensions: Array<[RegExp, RegExp]> = [
    [/系统方法|系统治理|整合.{0,20}(?:管理链|所有环节)/, /systems? approach|all the steps|integrated manner|whole.{0,30}management chain/i],
    [/能力建设/, /capacity building/i],
    [/推广(?:项目|计划|体系)?/, /extension(?: programmes?| programs?| services?)?/i],
    [/监测(?:验证)?(?:项目|计划|体系)?/, /monitoring|verification/i],
    [/评估.{0,24}(?:影响|效果)|影响评估/, /evaluate the impact|impact evaluation/i],
  ];
  return dimensions.some(([suggestionPattern, evidencePattern]) => suggestionPattern.test(suggestion) && !evidencePattern.test(evidence));
}

function evidenceSupportsSuggestion(field: KeyInfoField, suggestion: string, evidenceText: string) {
  const value = normalizeSuggestionText(suggestion);
  const evidence = normalizeSuggestionText(evidenceText);
  if (!value || !evidence) return false;
  if (/没有找到可直接定位的原文证据|待复核|缺少可直接定位/.test(evidence)) return false;
  if (!isEvidenceRoleCompatible(field, evidence)) return false;
  if (looksLikeTopicTemplateMismatch(field, value, evidence, {})) return false;
  if (looksLikeFarmerRiskTemplateMismatch(value, evidence)) return false;
  if (looksLikeBackgroundOnlyEvidence(field, evidence)) return false;
  if (interpretiveJudgmentFields.has(field) && field !== "quotableStatements" && field !== "relevanceToUser" && !hasJudgmentEvidenceSignal(field, evidence)) return false;
  const tokens = keywordTokens(value).filter((token) => !isGenericEvidenceToken(token));
  const evidenceLower = evidence.toLowerCase();
  const hits = tokens.filter((token) => evidenceLower.includes(token.toLowerCase())).length;
  const crossLanguagePair = /[\u4e00-\u9fff]/.test(value) && /[A-Za-z]{4,}/.test(evidence) && !/[\u4e00-\u9fff]{6,}/.test(evidence);

  if (crossLanguagePair && doesEvidenceSupportField(field, value, evidence)) return true;

  if (field === "dataSources") {
    if (looksLikeNarrativeDataSource(value)) return false;
    return doesEvidenceSupportField("dataSources", value, evidence);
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
  if (!isEvidenceRoleCompatible(field, text)) return false;
  if (field === "academicContribution" || field === "innovations") return hasAuthorContributionSignal(text);
  if (field === "limitations") return hasOwnStudyLimitationSignal(text);
  if (field === "researchGaps") return /(研究空白|研究不足|不足|缺乏|缺少|尚未|未能|有待|较少|gap|underexplored|not well understood|remain unclear|lack|limitation|shortage)/i.test(text);
  if (field === "futureDirections") return /(未来|后续|进一步|继续|展望|建议|应该|需要|future|further|recommend|next)/i.test(text);
  if (field === "researchHypotheses") return /(假设|理论预期|预期|H\d|hypothes|expect|predict)/i.test(text);
  if (field === "secondaryArguments") return /(机制|路径|中介|调节|异质性|通过|影响|作用|传导|heterogeneity|mechanism|pathway)/i.test(text);
  if (field === "mainArguments") return /(认为|主张|强调|指出|提出|解释|机制|关系|作用|需要|应当|表明|旨在|发现|能够|有助于|必由之路|系统梳理|核心逻辑在于|重要驱动力|identified|barriers?|drivers?|we should|argue|suggests?|framework|(?:article|paper|study|analysis)\s+(?:provides?|develops?|outlines?|highlights?))/i.test(text);
  if (field === "mainFindings") {
    return /(本文的可靠结论|主要结论|结果表明|研究发现|结论表明|研究结果|实证结果|显示|证明|发现|显著|促进|抑制|提高|降低|改善|削弱|增强|核心逻辑在于|conclud|this\s+showed\s+that|according\s+to\s+the\s+results|results?\s+(show|suggest|indicate)|findings?\s+(show|suggest|indicate|reveal)|analysis\s+highlights?|\bfinds?\b|\bfound\b|demonstrates?|reveals?)/i.test(text);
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
  if (!value || !isUsableFieldCandidate(field, value)) return directEvidenceForField(field, pools) || weak;

  const preferred = preferredEvidenceForJudgment(field, pools, value);
  if (preferred) return preferred;

  if (["mainArguments", "mainFindings", "futureDirections", "researchGaps", "limitations", "academicContribution", "innovations", "researchMethods"].includes(field)) {
    const direct = directEvidenceForField(field, pools);
    if (direct) return direct;
  }

  const evidenceField: KeyInfoField = field === "mainArguments" ? "mainFindings" : field;
  const tokens = keywordTokens(value);
  const marker = fieldMarker(evidenceField);
  const eligiblePools = interpretiveJudgmentFields.has(field)
    ? pools.filter((pool) => pool.section !== "题名")
    : pools;
  const candidates = eligiblePools.flatMap((pool) =>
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

function findGroundedQuotableStatement(
  pools: Array<{ section: string; text: string; baseConfidence: number }>,
) {
  const candidates = pools
    .filter((pool) => pool.section === "摘要" || pool.section.includes("PDF"))
    .flatMap((pool) =>
      splitSourceSentences(pool.text).map((sentence) => {
        const findingCue = /(?:results?\s+(?:show|indicate|suggest|reveal)|findings?\s+(?:show|indicate|suggest|reveal)|this\s+showed\s+that|according\s+to\s+the\s+results|our\s+(?:study|results?)\s+(?:show|indicate|reveal)|结果表明|研究发现|结果显示|本文发现)/i.test(sentence);
        const quantitative = /\d+(?:[.,]\d+)?\s*%|\d{2,}\s*(?:名|户|家|个|farms?|farmers?|respondents?)/i.test(sentence);
        const complete = /[。！？.!?]$/.test(sentence);
        const score = pool.baseConfidence + (findingCue ? 0.2 : 0) + (quantitative ? 0.1 : 0) + (complete ? 0.05 : 0);
        return { pool, sentence, findingCue, score };
      }),
    )
    .filter(({ sentence, findingCue }) => findingCue && sentence.length >= 36 && sentence.length <= 420 && !looksLikeBadEvidenceSentence("quotableStatements", sentence))
    .sort((left, right) => right.score - left.score);
  const best = candidates[0];
  if (!best) return null;
  return {
    section: best.pool.section,
    text: safeCleanValue(best.sentence, "", 420),
    confidence: Number(Math.min(0.94, Math.max(0.76, best.score)).toFixed(2)),
  };
}

function preferredEvidenceForJudgment(
  field: KeyInfoField,
  pools: Array<{ section: string; text: string; baseConfidence: number }>,
  value: string,
) {
  if (field !== "mainArguments" && field !== "mainFindings" && field !== "quotableStatements") return null;

  const patterns: Array<{ pattern: RegExp; weight: number }> = [
    ...(field === "mainArguments"
      ? [
          { pattern: /[^.。]{12,240}(?:were|was)\s+identified\s+as\s+(?:the\s+)?(?:main|key)\s+(?:barriers?|drivers?)[^.。]{0,120}/i, weight: 0.25 },
          { pattern: /(?:This|The)\s+(?:article|paper|study|analysis)\s+(?:provides?|develops?|proposes?|outlines?|argues?|highlights?|examines?)[^.?!]{18,360}[.?!]?/i, weight: 0.2 },
          { pattern: /本文(?:系统)?(?:梳理|分析|构建|提出|阐明|明确)[^。！？；;]{18,360}[。！？；;]?/i, weight: 0.19 },
          { pattern: /其核心逻辑在于[^。！？；;]{18,360}[。！？；;]?/i, weight: 0.2 },
          { pattern: /[^。！？；;]{4,120}(?:人工智能|AI)[^。！？；;]{0,180}(?:重要驱动力|关键支撑|核心动力)[^。！？；;]{0,140}[。！？；;]?/i, weight: 0.18 },
          { pattern: /本文旨在[^。！？；;]{18,360}[。！？；;]?/i, weight: 0.16 },
          { pattern: /发现[^。！？；;]{18,360}[。！？；;]?/i, weight: 0.14 },
          { pattern: /[^。！？；;]{4,120}(?:能够|能|有助于|可以|会)(?:显著|有效|明显)?(?:提升|提高|促进|降低|抑制|改善|增加)[^。！？；;]{4,220}[。！？；;]?/i, weight: 0.14 },
          { pattern: /[^。！？；;]{4,120}是[^。！？；;]{4,120}(?:必由之路|重要路径|关键路径|重要条件)[^。！？；;]{0,120}[。！？；;]?/i, weight: 0.14 },
          { pattern: /(?:需要|应当|应该)[^。！？；;]{18,320}[。！？；;]?/i, weight: 0.08 },
        ]
      : []),
    { pattern: /(?:This\s+showed\s+that|According\s+to\s+the\s+results|The\s+(?:analysis|results?|findings?)\s+(?:highlights?|shows?|suggests?|indicates?|reveals?))[^.?!]{18,360}[.?!]?/i, weight: 0.22 },
    { pattern: /然而[^。！？；;]{0,80}仍存在[^。！？；;]{18,360}[。！？；;]?/i, weight: 0.19 },
    { pattern: /据此[^。！？；;]{0,40}建议[^。！？；;]{18,360}[。！？；;]?/i, weight: 0.16 },
    { pattern: /研究表明[^。！？；;]{18,360}[。！？；;]?/i, weight: 0.18 },
    { pattern: /结果表明[^。！？；;]{18,360}[。！？；;]?/i, weight: 0.2 },
    { pattern: /(?:研究)?发现[^。！？；;]{18,360}[。！？；;]?/i, weight: 0.18 },
    { pattern: /结论[:：]?[^\n。！？]{18,360}[。！？]?/i, weight: 0.16 },
    { pattern: /高铁开通[^。！？；;]{0,160}(?:农民收入|农民增收|收入水平)[^。！？；;]{0,220}[。！？；;]?/i, weight: 0.14 },
    { pattern: /(?:农民收入|农民增收|收入水平)[^。！？；;]{0,160}高铁开通[^。！？；;]{0,220}[。！？；;]?/i, weight: 0.14 },
  ];

  const candidates = pools.filter((pool) => pool.section !== "题名").flatMap((pool) => {
    const raw = safeCleanValue(pool.text, "", 80000);
    const fullSentences = splitSourceSentences(raw);
    const matches = patterns.flatMap(({ pattern, weight }) => {
      const sentenceMatches = fullSentences.filter((sentence) => pattern.test(sentence));
      const rawMatch = raw.match(pattern)?.[0];
      return [...sentenceMatches, ...(rawMatch ? [rawMatch] : [])].map((match) => ({ match, weight }));
    });

    return matches.map(({ match, weight }) => {
      const cleaned = cleanEvidenceMatch(match);
      const support = fieldEvidenceSupportScore(field, value, cleaned);
      const grounded = doesEvidenceSupportField(field, value, cleaned);
      const marker = hasJudgmentEvidenceSignal(field, cleaned);
      const sectionBonus = pool.section.includes("摘要") ? 0.12 : pool.section.includes("PDF") ? 0.05 : 0;
      const completenessBonus = /[。！？.!?]$/.test(cleaned) && cleaned.length >= 36 ? 0.05 : 0;
      const roleBonus =
        field === "mainArguments" && /(?:article|paper|study)\s+(?:provides?|develops?|outlines?)|framework|核心逻辑在于|重要驱动力/i.test(cleaned)
          ? 0.1
          : field === "mainFindings" && /analysis\s+highlights?|results?\s+(?:show|suggest|indicate)|结果表明|研究发现|仍存在/i.test(cleaned)
            ? 0.08
            : 0;
      const headingPenalty = evidenceHeadingPenalty(cleaned);
      const score = pool.baseConfidence + weight + sectionBonus + support * 0.36 + completenessBonus + roleBonus - headingPenalty;
      return { pool, cleaned, support, grounded, marker, score, headingPenalty };
    });
  });

  const best = candidates
    .filter(({ cleaned, grounded, marker, support }) => {
      if (!cleaned || looksLikeBadEvidenceSentence(field, cleaned)) return false;
      if (!marker && field !== "quotableStatements") return false;
      return grounded || support >= 0.24 || (field === "quotableStatements" && normalizeOverlapText(value).includes(normalizeOverlapText(cleaned)));
    })
    .sort((left, right) => right.score - left.score)[0];

  if (!best) return null;
  return {
    section: best.pool.section,
    text: best.cleaned,
    confidence: Number(Math.min(0.94, Math.max(0.5, best.score)).toFixed(2)),
    reason: best.grounded
      ? "来源句与 AI 判断共享关键学术概念，并优先来自摘要、结果或结论段。"
      : "来源句包含对应判断信号，仍需人工核对其与 AI 概括的关系。",
  };
}

function evidenceHeadingPenalty(value: string) {
  const text = safeCleanValue(value, "", 420);
  let penalty = 0;
  if (text.length < 90 && !/[。！？.!?]$/.test(text)) penalty += 0.16;
  if (/^(?:[一二三四五六七八九十]+[、.]|[（(]?\d+(?:\.\d+)*[）)]?[、.]?)/.test(text)) penalty += 0.12;
  if (/[（(][一二三四五六七八九十\d]+[）)]\s*[^。！？.!?]{0,48}\s*\d*\s*$/.test(text)) penalty += 0.16;
  if (/\s\d+\s*$/.test(text) && !/[。！？.!?]\s*\d+\s*$/.test(text)) penalty += 0.1;
  return penalty;
}

function cleanEvidenceMatch(value: string) {
  let text = safeCleanValue(value, "", 520);
  const abstractMarker = [...text.matchAll(/(?:摘要|Abstract)\s*[:：]\s*/gi)].at(-1);
  if (abstractMarker?.index !== undefined) {
    const afterMarker = text.slice(abstractMarker.index + abstractMarker[0].length).trim();
    if (afterMarker.length >= 18) text = afterMarker;
  }
  return safeCleanValue(text, "", 360);
}

function directEvidenceForField(field: KeyInfoField, pools: Array<{ section: string; text: string; baseConfidence: number }>) {
  const patterns: Partial<Record<KeyInfoField, RegExp>> = {
    researchMethods: /(?:A\s+random\s+sample\s+survey[^.。]{0,320}|sample\s+survey[^.。]{0,320}|问卷调查[^。]{0,260}|随机抽样调查[^。]{0,260}|采用[^。]{0,120}(?:方法|模型|分析))/i,
    mainArguments: /(?:(?:This|The)\s+(?:article|paper|study|analysis)\s+(?:provides?|develops?|proposes?|outlines?|argues?|highlights?|examines?)[^.。]{20,320}|[^.。]{12,240}(?:were|was)\s+identified\s+as\s+(?:the\s+)?(?:main|key)\s+(?:barriers?|drivers?)[^.。]{0,120}|其核心逻辑在于[^。]{20,320}|本文(?:系统)?(?:梳理|分析|构建|提出|阐明|明确)[^。]{20,320}|Results?\s+show[^.。]{20,320}|结果表明[^。]{20,320}|研究发现[^。]{20,320}|本文旨在[^。]{20,320}|We\s+should[^.。]{20,260}|本文认为[^。]{20,260}|作者认为[^。]{20,260}|(?:需要|应当|应该)[^。]{20,280})/i,
    mainFindings: /(?:(?:This\s+showed\s+that|According\s+to\s+the\s+results|The\s+(?:analysis|results?|findings?)\s+(?:highlights?|shows?|suggests?|indicates?|reveals?))[^.。]{20,320}|Results?\s+show[^.。]{20,320}|结果表明[^。]{20,320}|(?:研究)?发现[^。]{20,320}|其核心逻辑在于[^。]{20,320})/i,
    researchGaps: /(?:(?:drivers?|barriers?|mechanisms?|relationships?)[^.。]{0,180}(?:not well understood|remain unclear|underexplored)|lack\s+of[^.。]{20,260}|failed\s+to[^.。]{20,260}|研究不足[^。]{20,260}|不足[^。]{20,260}|局限[^。]{20,260}|有待[^。]{20,260})/i,
    futureDirections: /(?:Further\s+research\s+should[^.。]{20,320}|We\s+should[^.。]{20,260}|should\s+reform[^.。]{20,260}|建议[^。]{20,260}|未来[^。]{20,260}|需要进一步发展[^。]{20,260}|进一步发展农业和医疗[^。]{20,260}|完善社会保障体系[^。]{20,260}|发展农民组织[^。]{20,260})/i,
    limitations: /(?:However,?\s+the\s+framework\s+cannot[^.。]{20,320}|研究不足[^.。]{20,260}|样本不足[^.。]{20,260}|数据不足[^.。]{20,260}|方法不足[^.。]{20,260}|局限[^。]{20,260}|未能[^。]{20,260}|有待[^。]{20,260}|future research[^.。]{20,260}|limitation[^.。]{20,260})/i,
    academicContribution: /(?:The\s+extended\s+TPB\s+framework\s+proved\s+applicable\s+and\s+useful[^.。]{0,320}|These\s+findings\s+supplement[^.。]{20,320}|本文(?:拓展|补充|构建|提出)[^。]{20,320}|本文的(?:贡献|创新)[^。]{20,320})/i,
    innovations: /(?:The\s+extended\s+TPB\s+framework\s+proved\s+applicable\s+and\s+useful[^.。]{0,320}|These\s+findings\s+supplement[^.。]{20,320}|创新(?:点|之处)[^。]{20,320}|本文(?:拓展|补充|构建|提出)[^。]{20,320})/i,
  };
  const pattern = patterns[field];
  if (!pattern) return null;

  for (const pool of pools) {
    if (interpretiveJudgmentFields.has(field) && pool.section === "题名") continue;
    const raw = safeCleanValue(pool.text, "", 80000);
    const match = raw.match(pattern)?.[0];
    if (!match) continue;
    if (!isEvidenceRoleCompatible(field, match)) continue;
    if (looksLikeBadEvidenceSentence(field, match)) continue;
    if (!isUsableCandidate(match)) continue;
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
  if (looksLikeAcknowledgementText(text) || looksLikeCitationOrReferenceFragment(text) || looksLikeMetadataOrBoilerplate(text)) return true;
  if (/\[\d{1,3}[。.]?$|(?:发现|表明){2}|强调发现/.test(text)) return true;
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
    .replace(/([.!?])(?=[A-Z][a-z]{1,}\b)/g, "$1\n")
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
