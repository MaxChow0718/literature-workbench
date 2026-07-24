import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { resolveBackgroundTask, updateBackgroundTask } from "@/lib/background-tasks";
import { prisma } from "@/lib/prisma";
import { analyzePaperHealth, analyzeMatrixReadiness } from "@/lib/research-intelligence";
import { isReliableInsight } from "@/lib/paper-insights";

type MatrixPaper = Awaited<ReturnType<typeof loadPapers>>[number];
type MatrixRow = Record<string, string | number | null>;

const matrixCache = new Map<string, { expiresAt: number; value: unknown }>();
const MATRIX_CACHE_TTL_MS = 5 * 60 * 1000;

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json().catch(() => ({}));
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds.filter(Boolean) : [];
  const backgroundTask = await resolveBackgroundTask(request, {
    userId,
    workspaceId,
    kind: "review_generation",
    title: paperIds.length ? `生成 ${paperIds.length} 篇文献矩阵` : "生成全库文献矩阵",
    totalItems: Math.max(1, paperIds.length),
    resultUrl: "/review",
  });

  try {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "running",
      stage: "metadata",
      message: "正在读取题录、关键卡片和证据状态。",
    });
    const papers = await loadPapers(userId, paperIds);
    const cacheKey = buildCacheKey(userId, paperIds, papers);
    const cached = matrixCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      await updateBackgroundTask(backgroundTask.id, userId, {
        status: "completed",
        stage: "completed",
        processedItems: papers.length,
        totalItems: Math.max(1, papers.length),
        message: `已读取缓存中的 ${papers.length} 篇文献矩阵。`,
        resultUrl: "/review",
      });
      return NextResponse.json({ ...(markCached(cached.value) as Record<string, unknown>), backgroundTaskId: backgroundTask.id });
    }

    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "running",
      stage: "verifying",
      processedItems: Math.floor(papers.length * 0.55),
      totalItems: Math.max(1, papers.length),
      message: `正在核查 ${papers.length} 篇文献的结论来源和证据边界。`,
    });
    const rows = papers.map((paper) => buildMatrixRow(paper));
    const readiness = analyzeMatrixReadiness(rows);

    const result = {
      rows: rows.map((row) => ({ title: row.标题, year: row.年份, journal: row.期刊 })),
      reviewReminder:
        "矩阵已按“可靠结论 / 候选结论 / 待补证据”分层。没有原文证据或来源段落的内容只作为复核方向，不应直接写进论文。",
      readiness,
      meta: {
        paperCount: papers.length,
        generatedAt: new Date().toISOString(),
        cached: false,
      },
      tables: {
        literatureMatrix: rows,
        theoryTrace: rows.map((row) => ({
          标题: row.标题,
          理论基础: row.理论基础,
          研究假设: row.研究假设,
          支撑结论: row.主要结论,
          证据状态: row.证据状态,
          结论来源: row.结论来源,
          写作位置: row.建议写作位置,
        })),
        methodCompare: rows.map((row) => ({
          标题: row.标题,
          研究方法: row.研究方法,
          数据来源: row.数据来源,
          研究区域: row.研究区域,
          文本质量: row.文本质量,
          复核提示: row.复核提示,
        })),
        gapTable: rows.map((row) => ({
          标题: row.标题,
          局限性: row.局限性,
          研究空白: row.研究空白,
          未来方向: row.未来方向,
          下一步: row.研究空白或下一步,
          复核提示: row.复核提示,
        })),
        consensusTable: rows.map((row) => ({
          主要观点: row.主要观点,
          次要观点: row.次要观点,
          观点或结论: row.主要结论,
          学术贡献: row.学术贡献,
          状态: row.可靠程度,
          支撑文献: row.标题,
          证据状态: row.证据状态,
          可否写入: canWriteMatrixRow(row) ? "可作为综述素材" : "仅作候选，需复核",
        })),
      },
    };

    matrixCache.set(cacheKey, { expiresAt: Date.now() + MATRIX_CACHE_TTL_MS, value: result });
    pruneMatrixCache();
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "completed",
      stage: "completed",
      processedItems: papers.length,
      totalItems: Math.max(1, papers.length),
      message: `已生成 ${papers.length} 篇文献矩阵，并完成证据边界分层。`,
      resultUrl: "/review",
    });
    return NextResponse.json({ ...result, backgroundTaskId: backgroundTask.id });
  } catch (error) {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "failed",
      stage: "failed",
      message: "文献矩阵生成失败，原文和已保存证据没有被修改。",
      error: error instanceof Error ? error.message : "矩阵生成失败",
      resultUrl: "/review",
    });
    return NextResponse.json({ error: error instanceof Error ? error.message : "矩阵生成失败" }, { status: 500 });
  }
}

async function loadPapers(userId: string, paperIds: string[]) {
  return prisma.paper.findMany({
    where: paperIds.length ? { userId, id: { in: paperIds } } : { userId },
    select: {
      id: true,
      title: true,
      fileName: true,
      abstract: true,
      journal: true,
      publisher: true,
      year: true,
      doi: true,
      keywords: true,
      status: true,
      ocrStatus: true,
      pdfText: true,
      extractedText: true,
      updatedAt: true,
      researchTopic: true,
      researchObject: true,
      researchRegion: true,
      dataSources: true,
      researchMethod: true,
      theoreticalBases: true,
      coreVariables: true,
      researchHypotheses: true,
      mainArguments: true,
      secondaryArguments: true,
      mainFindings: true,
      academicContribution: true,
      researchGaps: true,
      futureDirections: true,
      innovations: true,
      limitations: true,
      quotableStatements: true,
      relevanceToUser: true,
      authors: { include: { author: { select: { name: true } } }, orderBy: { order: "asc" } },
      notes: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { content: true, noteType: true },
      },
      keyInfoExtractions: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { resultJson: true, status: true },
      },
      _count: {
        select: {
          evidenceLinks: true,
          evidences: true,
          excerpts: true,
          knowledgeNodes: true,
        },
      },
    },
    orderBy: [{ year: "desc" }, { updatedAt: "desc" }],
  });
}

function buildMatrixRow(paper: MatrixPaper): MatrixRow {
  const sourceText = matrixAnalysisText(paper.extractedText || paper.pdfText || "");
  const title = clean(paper.title, "未命名文献", 220);
  const frontMatterText = [title, paper.keywords, paper.abstract].filter(Boolean).join("\n");
  const text = [title, paper.keywords, paper.abstract, paper.mainFindings, sourceText].filter(Boolean).join("\n");
  const latestKeyInfo = latestKeyInfoFromPaper(paper);
  const suggestedKeyInfo = latestSuggestedKeyInfoFromPaper(paper);
  const keyInfo = (field: string) => keyInfoValue(latestKeyInfo, field);
  const suggestion = (field: string) => keyInfoValue(suggestedKeyInfo, field);
  const health = analyzePaperHealth({
    ...paper,
    authorNames: paper.authors.map((item) => item.author.name),
    excerpts: countPlaceholders(paper._count.excerpts),
    evidenceLinks: countPlaceholders(paper._count.evidenceLinks),
    evidences: countPlaceholders(paper._count.evidences),
    knowledgeNodes: countPlaceholders(paper._count.knowledgeNodes),
  });
  const preliminaryEmpirical = hasEmpiricalSignal(frontMatterText);
  const topic = keyInfo("researchTopic") || suggestion("researchTopic") || firstReliableField("researchTopic", [paper.researchTopic, inferTopic(title, paper.keywords)], title);
  const suggestedMethod = suggestionWithTrace(suggestedKeyInfo, "researchMethods");
  const rawMethod = augmentMethodByTitle(
    keyInfo("researchMethods") || suggestedMethod || firstReliableField("researchMethods", [inferByRules(frontMatterText, METHOD_RULES)], title),
    title,
  );
  const conceptualOrPolicy = looksLikeConceptualOrPolicyPaper(rawMethod, text, title);
  const method = conceptualOrPolicy ? conceptualMethodSummary(rawMethod, title) : rawMethod;
  const empirical = preliminaryEmpirical && !conceptualOrPolicy;
  const suggestedTheory = suggestionWithTrace(suggestedKeyInfo, "theoreticalBases");
  const theory = keyInfo("theoreticalBases") || suggestedTheory || firstReliableField("theoreticalBases", [supportedLegacyField(paper.theoreticalBases, frontMatterText, "theory"), inferByRules(frontMatterText, THEORY_RULES)], title);
  const object = augmentObjectByTitle(keyInfo("researchObject") || suggestion("researchObject") || firstReliableField("researchObject", [paper.researchObject, inferByRules(frontMatterText, OBJECT_RULES)], title), title);
  const region = keyInfo("researchRegion") || suggestion("researchRegion") || firstReliableField("researchRegion", [paper.researchRegion, inferByRules(frontMatterText, REGION_RULES)], title);
  const dataSources = empirical
    ? keyInfo("dataSources") || suggestionWithTrace(suggestedKeyInfo, "dataSources") || firstReliableField("dataSources", [paper.dataSources, inferByRules(frontMatterText, DATA_RULES)], title)
    : conceptualDataSource(keyInfo("dataSources"), paper.dataSources);
  const variables = empirical
    ? keyInfo("coreVariables") || suggestionWithTrace(suggestedKeyInfo, "coreVariables") || firstReliableField("coreVariables", [paper.coreVariables, inferVariables(frontMatterText)], title)
    : "不适用：本文属于理论、综述或政策分析，不以实证变量或指标体系为中心。";
  const hypotheses = empirical
    ? firstReliableField("researchHypotheses", [keyInfo("researchHypotheses"), suggestionWithTrace(suggestedKeyInfo, "researchHypotheses"), paper.researchHypotheses], title)
    : "不适用：本文没有稳定的模型假设或 H1/H2 式假设。";
  const conclusionCandidate = firstReliableField("mainFindings", [keyInfo("mainFindings"), paper.mainFindings], title, "未定位可靠结论");
  const hasConclusion = isReliableMatrixConclusion(conclusionCandidate, title) && isReliableInsight(conclusionCandidate, "mainFindings", title);
  const conclusion = hasConclusion ? conclusionCandidate : "未定位可靠结论";
  const keyInfoConclusionSource = keyInfoSourceText(latestKeyInfo, "mainFindings");
  const evidenceCount = paper._count.evidenceLinks + paper._count.evidences + paper._count.excerpts + (keyInfoConclusionSource ? 1 : 0);
  const reliability = buildReliabilityLabel(health.score, hasConclusion, evidenceCount, paper.ocrStatus);
  const suggestedFinding = suggestionWithTrace(suggestedKeyInfo, "mainFindings");
  const suggestedFindingSource = keyInfoSourceText(suggestedKeyInfo, "mainFindings");
  const usableSuggestedFinding = isReliableMatrixConclusion(suggestedFinding, title) && isReliableInsight(suggestedFinding, "mainFindings", title);
  const aiSuggestion = hasConclusion
    ? ""
    : usableSuggestedFinding
      ? buildGroundedSuggestedConclusion(suggestedFinding, suggestedFindingSource, suggestedKeyInfo.sources?.mainFindings?.sourceSection)
      : buildSuggestedConclusion({ title, topic, method, theory, object, region, healthScore: health.score, empirical });
  const conclusionSource = hasConclusion ? firstUseful([keyInfoConclusionSource, "已保存关键字段"]) : "未定位";

  return {
    文献ID: paper.id,
    标题: title,
    作者: paper.authors.map((item) => item.author.name).join("; ") || "待确认",
    年份: paper.year ?? "待确认",
    期刊: clean(paper.journal, "待确认", 160),
    DOI: clean(paper.doi, "待确认", 180),
    处理状态: statusLabel(paper.status),
    健康分: health.score,
    可靠程度: reliability,
    文本质量: paper.ocrStatus === "needs_ocr" ? "文本不足：建议 OCR" : health.score >= 75 ? "可读" : "可读但需复核",
    阅读摘要: buildReadingSummary({ topic, object, region, method, theory, conclusion, hasConclusion }),
    研究主题: topic,
    研究对象: object,
    研究区域: region,
    数据来源: dataSources,
    研究方法: method,
    方法状态: keyInfo("researchMethods") ? "已确认" : suggestedMethod ? "AI 候选，待确认" : "规则线索，待确认",
    方法来源: keyInfoSourceText(latestKeyInfo, "researchMethods") || keyInfoSourceText(suggestedKeyInfo, "researchMethods") || "未定位",
    理论基础: theory,
    理论状态: keyInfo("theoreticalBases") ? "已确认" : suggestedTheory ? "AI 候选，待确认" : "待确认",
    核心变量: variables,
    研究假设: hypotheses,
    主要观点: firstReliableField("mainArguments", [keyInfo("mainArguments"), suggestionWithTrace(suggestedKeyInfo, "mainArguments"), paper.mainArguments, conclusion], title),
    次要观点: firstReliableField("secondaryArguments", [keyInfo("secondaryArguments"), suggestionWithTrace(suggestedKeyInfo, "secondaryArguments"), paper.secondaryArguments], title),
    主要结论: conclusion,
    结论来源: conclusionSource,
    AI建议结论: aiSuggestion,
    学术贡献: firstReliableField("academicContribution", [keyInfo("academicContribution"), suggestionWithTrace(suggestedKeyInfo, "academicContribution"), paper.academicContribution, paper.innovations], title),
    研究空白: firstReliableField("researchGaps", [keyInfo("researchGaps"), suggestionWithTrace(suggestedKeyInfo, "researchGaps"), paper.researchGaps], title),
    未来方向: firstReliableField("futureDirections", [keyInfo("futureDirections"), suggestionWithTrace(suggestedKeyInfo, "futureDirections"), paper.futureDirections], title),
    创新点: firstReliableField("innovations", [keyInfo("innovations"), suggestionWithTrace(suggestedKeyInfo, "innovations"), paper.innovations], title),
    局限性: firstReliableField("limitations", [keyInfo("limitations"), suggestionWithTrace(suggestedKeyInfo, "limitations"), paper.limitations], title),
    可引用语句: firstReliableField("quotableStatements", [keyInfo("quotableStatements"), paper.quotableStatements], title, "待保存原文证据"),
    相关性: firstUseful([keyInfo("relevanceToUser"), paper.relevanceToUser, topic !== "待确认" ? `可用于“${topic}”相关综述。` : "待结合研究主题判断"]),
    证据状态: evidenceCount > 0 ? `${evidenceCount} 条证据/来源句` : "暂无证据链",
    建议写作位置: method !== "待确认" || theory !== "待确认" ? "文献综述 / 理论机制 / 方法比较" : "文献综述候选",
    研究空白或下一步: buildGapSuggestion({ hasConclusion, evidenceCount, method, theory }),
    用户备注: paper.notes.find((note) => note.noteType !== "ai_summary")?.content?.slice(0, 180) || "未填写",
    建议动作: buildMatrixNextAction({ healthNextAction: health.nextAction, hasConclusion, evidenceCount, ocrStatus: paper.ocrStatus }),
    复核提示: buildReviewHint({ healthScore: health.score, hasConclusion, evidenceCount, ocrStatus: paper.ocrStatus }),
  };
}

function buildCacheKey(userId: string, paperIds: string[], papers: MatrixPaper[]) {
  const scope = paperIds.length ? [...paperIds].sort().join(",") : "all";
  const latestUpdatedAt = papers.reduce((latest, paper) => Math.max(latest, paper.updatedAt.getTime()), 0);
  return `${userId}:${scope}:${papers.length}:${latestUpdatedAt}`;
}

function pruneMatrixCache() {
  if (matrixCache.size < 20) return;
  const now = Date.now();
  for (const [key, value] of matrixCache.entries()) {
    if (value.expiresAt <= now || matrixCache.size > 20) matrixCache.delete(key);
  }
}

function markCached(value: unknown) {
  if (!value || typeof value !== "object") return value;
  const result = value as { meta?: Record<string, unknown> };
  return {
    ...result,
    meta: {
      ...(result.meta || {}),
      cached: true,
    },
  };
}

function canWriteMatrixRow(row: MatrixRow) {
  const finding = String(row.主要结论 ?? "");
  const reliability = String(row.可靠程度 ?? "");
  const evidence = String(row.证据状态 ?? "");
  const source = String(row.结论来源 ?? "");
  const evidenceCount = Number((evidence.match(/\d+/) || [0])[0]);
  const hasTraceableEvidence = evidenceCount > 0 || (evidence.includes("摘录") && !/(暂无|待补|缺少)/.test(evidence));
  const hasResultSource = /结果|结论|已保存关键字段|来源句/.test(source);
  return (
    reliability.startsWith("较高") &&
    hasTraceableEvidence &&
    hasResultSource &&
    !/未定位可靠结论|AI 核验任务|不是正式结论|待确认|未识别/.test(finding)
  );
}

function matrixAnalysisText(text: string) {
  const cleaned = text.replace(/\r/g, "\n").trim();
  if (cleaned.length <= 16_000) return cleaned;
  const head = cleaned.slice(0, 9_000);
  const tail = cleaned.slice(-5_000);
  const conclusionMatch = tail.match(/(?:结论|研究结论|讨论与结论|conclusion|discussion)[\s\S]{0,5000}/i)?.[0] || "";
  return [head, conclusionMatch, tail].filter(Boolean).join("\n\n");
}

function countPlaceholders(count: number) {
  return Array.from({ length: Math.min(count, 20) }, () => ({}));
}


type LatestKeyInfo = Record<string, unknown> & {
  sources?: Record<string, { sourceText?: string; sourceSection?: string; evidenceConfidence?: number }>;
};

function latestKeyInfoFromPaper(paper: MatrixPaper): LatestKeyInfo {
  for (const extraction of paper.keyInfoExtractions ?? []) {
    if (extraction.status !== "confirmed") continue;
    try {
      const parsed = JSON.parse(extraction.resultJson || "{}") as LatestKeyInfo;
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      continue;
    }
  }
  return {};
}

function latestSuggestedKeyInfoFromPaper(paper: MatrixPaper): LatestKeyInfo {
  for (const extraction of paper.keyInfoExtractions ?? []) {
    if (!/^(pending|needs_review)$/i.test(extraction.status || "")) continue;
    try {
      const parsed = JSON.parse(extraction.resultJson || "{}") as LatestKeyInfo;
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      continue;
    }
  }
  return {};
}

function keyInfoValue(info: LatestKeyInfo, field: string) {
  const value = info[field];
  return typeof value === "string" ? clean(value, "", 520) : "";
}

function keyInfoSourceText(info: LatestKeyInfo, field: string) {
  const source = info.sources?.[field];
  if (!source?.sourceText) return "";
  const label = source.sourceSection ? `${source.sourceSection}：` : "";
  return clean(`${label}${source.sourceText}`, "", 360);
}

function suggestionWithTrace(info: LatestKeyInfo, field: string) {
  const source = info.sources?.[field];
  const sourceText = clean(source?.sourceText, "", 520);
  const sourceSection = clean(source?.sourceSection, "", 80);
  const confidence = Number(source?.evidenceConfidence ?? 0);
  const value = keyInfoValue(info, field) || inferSuggestionFromSource(field, sourceText);
  if (!value || !sourceText || /待补证据|未定位|无法定位/.test(sourceSection)) return "";
  const directFindingSource = field === "mainFindings" && /(摘要|结果|结论)/.test(sourceSection) && /(研究发现|结果表明|结果显示|实证结果|本文发现)/.test(sourceText);
  if (confidence > 0 && confidence < 0.45 && !directFindingSource) return "";
  return value;
}

function inferSuggestionFromSource(field: string, sourceText: string) {
  if (field !== "mainFindings" || !sourceText) return "";
  const match = sourceText.match(/(?:研究发现|结果表明|结果显示|实证结果|本文发现)[：:,，\s]*(.{18,260}?)(?:[。；;]|$)/);
  if (!match?.[1]) return "";
  return clean(`本文发现，${match[1]}`, "", 300);
}

function supportedLegacyField(value: string | null | undefined, sourceText: string, kind: "theory") {
  const text = clean(value, "", 260);
  if (!text) return "";
  const terms = text.split(/[;；、,，/]+/).map((item) => item.trim()).filter(Boolean);
  if (!terms.length || terms.length > 2) return "";
  if (kind === "theory") {
    const supported = terms.every((term) => {
      const stem = term.replace(/理论|机制|框架/g, "").trim();
      return stem.length >= 2 && sourceText.includes(stem);
    });
    return supported ? terms.join("；") : "";
  }
  return "";
}

function buildGroundedSuggestedConclusion(finding: string, sourceText: string, sourceSection?: string) {
  const section = clean(sourceSection, "原文来源段", 60);
  const source = clean(sourceText, "", 260);
  return [
    `AI 候选判断：${finding}`,
    `定位依据：${section}${source ? `；${source}` : ""}`,
    "确认方法：打开原文核对研究对象、影响方向、显著性和适用边界；确认后才进入正式矩阵。",
  ].join("\n");
}

const METHOD_RULES: Array<[RegExp, string]> = [
  [/difference[-\s]?in[-\s]?differences|\bDID\b|双重差分/i, "双重差分 DID"],
  [/fixed effects?|固定效应/i, "固定效应模型"],
  [/panel data|面板数据/i, "面板数据分析"],
  [/spatial|空间计量|空间杜宾/i, "空间计量模型"],
  [/structural equation|\bSEM\b|结构方程/i, "结构方程模型"],
  [/\bDEA\b|data envelopment|数据包络/i, "DEA 效率分析"],
  [/propensity score|PSM|倾向得分/i, "倾向得分匹配 PSM"],
  [/instrumental variable|\bIV\b|工具变量/i, "工具变量法"],
  [/case study|案例/i, "案例分析"],
  [/interview|访谈/i, "访谈研究"],
  [/questionnaire|survey|问卷|调查/i, "问卷/调查研究"],
  [/mechanism test|mediation analysis|机制检验|中介效应/i, "机制检验"],
  [/policy analysis|政策文本分析|政策分析法|规范分析|制度分析/i, "规范/政策分析"],
  [/path analysis|路径分析法/i, "路径分析"],
  [/systematic review|literature review|系统综述|文献综述/i, "文献研究"],
  [/实证研究|经验研究|经验证据|基于.{0,24}(数据|样本|调查|面板)/i, "实证分析"],
];

const THEORY_RULES: Array<[RegExp, string]> = [
  [/transaction cost|交易成本/i, "交易成本理论"],
  [/spatial spillover|空间溢出/i, "空间溢出理论"],
  [/knowledge spillover|知识溢出/i, "知识溢出理论"],
  [/resource[-\s]?based|资源基础/i, "资源基础理论"],
  [/innovation diffusion|创新扩散/i, "创新扩散理论"],
  [/agglomeration|集聚/i, "产业集聚理论"],
  [/human capital|人力资本/i, "人力资本理论"],
  [/social capital|社会资本/i, "社会资本理论"],
  [/risk preference|风险偏好/i, "风险偏好理论"],
];

const OBJECT_RULES: Array<[RegExp, string]> = [
  [/farmers?|农民|农户/i, "农民/农户"],
  [/rural households?|农村家庭/i, "农村家庭"],
  [/villages?|乡村|村庄/i, "乡村/村庄"],
  [/firms?|enterprises?|企业/i, "企业"],
  [/government|政府/i, "政府/公共部门"],
];

const REGION_RULES: Array<[RegExp, string]> = [
  [/rural China|中国农村|农村地区/i, "中国农村地区"],
  [/western China|西部/i, "中国西部地区"],
  [/China|Chinese|中国/i, "中国"],
  [/county|县域|县级/i, "县域"],
  [/province|provincial|省级|省份/i, "省级地区"],
];

const DATA_RULES: Array<[RegExp, string]> = [
  [/CFPS|中国家庭追踪调查/i, "中国家庭追踪调查 CFPS"],
  [/CHARLS|健康与养老/i, "中国健康与养老追踪调查 CHARLS"],
  [/CHFS|家庭金融/i, "中国家庭金融调查 CHFS"],
  [/CGSS|综合社会调查/i, "中国综合社会调查 CGSS"],
  [/panel data|面板数据/i, "面板数据"],
  [/风险游戏|实地调查|田野调查|field survey|field experiment|risk game/i, "风险游戏实验与实地调查数据"],
  [/survey data|questionnaire|问卷|调查/i, "问卷/调查数据"],
  [/statistical yearbook|统计年鉴/i, "统计年鉴"],
  [/case|案例/i, "案例材料"],
];

function inferByRules(text: string, rules: Array<[RegExp, string]>) {
  return unique(rules.filter(([pattern]) => pattern.test(text)).map(([, label]) => label)).join("；");
}

function augmentMethodByTitle(method: string, title: string) {
  const labels = method && !isPending(method) ? method.split(/[;；、,，/]/).map((item) => item.trim()).filter(Boolean) : [];
  if (/实证研究|经验研究|经验证据|基于.{0,24}(数据|样本|调查|面板)/i.test(title) && !labels.some((item) => /实证|回归|DID|PSM|DEA|SEM|IV|RDD|面板|计量/.test(item))) {
    labels.push("实证分析");
  }
  return labels.length ? unique(labels).join("；") : method;
}

function augmentObjectByTitle(object: string, title: string) {
  const current = object && !isPending(object) ? object : "";
  if (/企业|上市公司|经营户|经营主体/.test(title)) return "企业/农业经营主体";
  if (/高职|高校|大学|学生|人才培养|专业/.test(title)) return "高校学生/职业院校人才培养对象";
  if (/农户|农民|小农户/.test(title)) return "农民/农户";
  if (/家庭|居民/.test(title)) return "居民家庭";
  if (/县域|地级市|省域|城市群/.test(title)) return "区域经济单元";
  return current || object;
}

function inferTopic(title: string, keywords?: string | null) {
  const fromKeywords = clean(keywords, "", 80).split(/[;；,，、]/).find((item) => item.trim().length >= 2);
  if (fromKeywords) return fromKeywords.trim();
  return title.replace(/[：:——-].*$/, "").replace(/研究$/, "").trim().slice(0, 40);
}

function inferVariables(text: string) {
  const matches = unique(
    [
      /数字素养/.test(text) ? "数字素养" : "",
      /收入|增收/.test(text) ? "农民收入" : "",
      /经营质量/.test(text) ? "农业经营质量" : "",
      /农业技术推广|extension/i.test(text) ? "农业技术推广服务" : "",
      /高质量发展/.test(text) ? "农业高质量发展" : "",
      /风险偏好/.test(text) ? "风险偏好" : "",
    ].filter(Boolean),
  );
  return matches.join("；");
}

function looksLikeGapOrFutureInsteadOfMatrixLimitation(value: string) {
  const text = clean(value, "", 420);
  if (!/(有待进一步|仍有待|需要进一步|未来研究|后续研究|进一步研究|进一步深化|进一步厘清|进一步检验|further research|future research)/i.test(text)) return false;
  if (/(本文|本研究|本篇|本论文|作者|样本|数据|方法|模型|变量|测度|识别|调查|实验).{0,60}(不足|局限|限制|未能|未纳入|有待|未来研究|后续研究|进一步研究|future|limitation)/i.test(text)) return false;
  return true;
}

function buildReliabilityLabel(score: number, hasConclusion: boolean, evidenceCount: number, ocrStatus?: string | null) {
  if (ocrStatus === "needs_ocr" || score < 50) return "低：文本或元数据不足";
  if (!hasConclusion) return "中：字段可用，结论待复核";
  if (evidenceCount <= 0) return "中：有结论但缺原文证据";
  return "较高：有结论且可追溯证据";
}

function isReliableMatrixConclusion(value?: string | number | null, title?: string | null) {
  const sentence = clean(value, "", 320);
  if (!sentence || isPending(sentence) || sentence === "未定位可靠结论") return false;
  if (sentence.length < 18 || sentence.length > 260) return false;
  if (title && sentence.replace(/\s/g, "").includes(String(title).replace(/\s/g, ""))) return false;
  if (looksLikeBackground(sentence)) return false;
  if (isWeakMatrixConclusion(sentence)) return false;
  if (/^(摘要|关键词|Abstract|Keywords?)\s*[:：]/i.test(sentence)) return false;
  if (/参考文献|References|DOI|基金项目|作者简介|journal homepage|copyright|中图分类号|文献标志码|文章编号|图\s*\d|表\s*\d|Table\s*\d|Figure\s*\d/i.test(sentence)) return false;
  if (/针对复合型人才|高校增设|学20\d{2}年|部成为|质量追溯体系|生态振兴生产|短视频创领域|供给侧的合力训|革虽然|推”比例|倾”|向于风险|无法完全掌握|Open Access/i.test(sentence)) return false;
  if (/^(信息技术的飞速发展|数字化成为|农业作为|随着|近年来|当前|在.*背景下|在\d{4}|为了|本文旨在|本文采用|党的.*报告指出)/.test(sentence)) return false;
  return /(研究发现|结果表明|结果显示|实证结果|本文发现|结论表明|表明|显示|发现|认为|主张|指出|提出|促进|抑制|提高|降低|改善|显著|find|show|suggest|indicate|improve|reduce|increase)/i.test(sentence);
}

function isWeakMatrixConclusion(sentence: string) {
  if (/This reduces bureaucratic complexity/i.test(sentence)) return true;
  if (/[，,、；;和及与的]$/.test(sentence) && sentence.length < 140) return true;
  const letters = sentence.match(/[A-Za-z]/g)?.length ?? 0;
  const chinese = sentence.match(/[\u4e00-\u9fa5]/g)?.length ?? 0;
  return letters > chinese * 2 && sentence.length < 70;
}

function buildReadingSummary(input: { topic: string; object: string; region: string; method: string; theory: string; conclusion: string; hasConclusion: boolean }) {
  const topic = isPending(input.topic) ? "尚待确认的研究主题" : `“${input.topic}”`;
  const parts = [`这篇文献主要围绕${topic}展开`];
  if (!isPending(input.object)) parts.push(`研究对象为${input.object}`);
  if (!isPending(input.region)) parts.push(`研究区域为${input.region}`);
  if (!isPending(input.method)) parts.push(`方法线索包括${input.method}`);
  if (!isPending(input.theory)) parts.push(`理论线索包括${input.theory}`);
  const base = `${parts.join("，")}。`;
  return input.hasConclusion ? `${base} 可复核结论：${input.conclusion}` : `${base} 暂未定位可直接写入综述的稳定结论，需回到原文摘要、结果或结论段确认。`;
}

function buildSuggestedConclusion(input: { title: string; topic: string; method: string; theory: string; object: string; region: string; healthScore: number; empirical: boolean }) {
  const focus = [input.object, input.region, input.method, input.theory].filter((item) => item && !isPending(item)).join("、");
  const topic = isPending(input.topic) ? input.title : input.topic;
  const methodLooksEmpirical = /(实证|回归|DID|PSM|DEA|SEM|IV|RDD|面板|计量|样本|调查数据|问卷调查|调查问卷|实验|field experiment|survey data|regression|empirical)/i.test(`${input.method}\n${input.title}`);
  const methodLooksConceptual = /(文献研究|理论分析|机制分析|机理研究|路径分析|政策|规范分析|案例分析)/.test(input.method);
  const empirical = input.empirical && (methodLooksEmpirical || !methodLooksConceptual);
  const reason = input.healthScore < 70 ? "文本或元数据仍需修复" : "还没有定位到可直接写入综述的完整结论句";
  const target = empirical ? "摘要、结果、稳健性或结论段" : "摘要、引言、机制分析、政策建议或结论段";
  const question = empirical
    ? `这篇文献是否证明“${topic}”对研究对象产生显著影响，影响方向和机制是什么？`
    : `这篇文献是否围绕“${topic}”提出了机制解释、政策主张或路径建议？`;
  const draft = empirical
    ? `围绕${topic}，作者基于${focus || "数据和方法"}检验影响方向、作用机制和适用边界。`
    : `围绕${topic}，作者从${focus || "理论或政策分析"}解释问题成因，并提出治理路径或政策建议。`;
  return `核验任务：${question} 优先查看${target}。暂不写入正文的原因：${reason}。若原文证据成立，可整理为候选判断：${draft}`;
}

function buildGapSuggestion(input: { hasConclusion: boolean; evidenceCount: number; method: string; theory: string }) {
  if (!input.hasConclusion) return "先补可靠结论，再判断研究不足。";
  if (input.evidenceCount <= 0) return "缺少原文证据，需保存关键句后再进入综述。";
  if (isPending(input.method)) return "方法信息不足，可补充方法对比。";
  if (isPending(input.theory)) return "理论基础不足，可补充理论脉络。";
  return "可与同主题文献比较方法、理论和结论差异。";
}

function buildReviewHint(input: { healthScore: number; hasConclusion: boolean; evidenceCount: number; ocrStatus?: string | null }) {
  if (input.ocrStatus === "needs_ocr") return "PDF 可能需要 OCR，暂不建议直接使用矩阵结论。";
  if (input.healthScore < 70) return "文献体检分偏低，请先补标题、作者、期刊、年份或摘要。";
  if (!input.hasConclusion) return "结论未定位，请打开阅读页核对摘要、结果或结论段。";
  if (input.evidenceCount <= 0) return "结论缺少摘录或证据链，建议先保存原文证据。";
  return "可以进入综述草稿，但仍需核对引用格式和原文语境。";
}

function buildMatrixNextAction(input: { healthNextAction: string; hasConclusion: boolean; evidenceCount: number; ocrStatus?: string | null }) {
  if (input.ocrStatus === "needs_ocr") return "先处理 OCR 或补录摘要。全文可读后，再生成矩阵和综述素材。";
  if (!input.hasConclusion) return "先打开阅读页核对摘要、结果或结论段，确认主要结论后再进入正式矩阵。";
  if (input.evidenceCount <= 0) return "先保存至少一条原文证据。没有证据的结论只作为候选，不建议写入综述。";
  return input.healthNextAction;
}

function statusLabel(status?: string | null) {
  const labels: Record<string, string> = {
    processed: "已解析",
    to_read: "待读",
    reading: "阅读中",
    read: "已读",
    important: "重点阅读",
  };
  return status ? labels[status] || status : "未标记";
}

function firstUseful(values: Array<string | number | null | undefined>) {
  return values.map((value) => clean(value, "", 260)).find((value) => value && !isPending(value)) || "待确认";
}

function firstReliableField(field: string, values: Array<string | number | null | undefined>, title?: string | null, fallback = "待确认") {
  for (const value of values) {
    const text = clean(value, "", field === "mainFindings" || field === "mainArguments" ? 420 : 260);
    if (!text || isPending(text)) continue;
    if (!isSafeMatrixField(field, text)) continue;
    if (isReliableInsight(text, field, title) || isReliableMatrixFieldFallback(field, text, title) || field === "general") return text;
  }
  return fallback;
}

function isReliableMatrixFieldFallback(field: string, text: string, title?: string | null) {
  if (field === "mainFindings") return isReliableMatrixConclusion(text, title);
  if (field === "mainArguments" || field === "secondaryArguments") {
    return text.length >= 18 && text.length <= 420 && /(认为|主张|指出|提出|强调|说明|表明|发现|揭示|机制|路径|渠道|suggest|argue|indicate|show)/i.test(text);
  }
  if (field === "academicContribution" || field === "innovations") {
    return text.length >= 18 && text.length <= 320 && /(创新|贡献|边际贡献|弥补|拓展|首次|新视角|新框架|新方法|contribution|novelty)/i.test(text);
  }
  if (field === "researchGaps") {
    return text.length >= 18 && text.length <= 320 && /(现有研究|已有研究|既有研究|文献|研究).{0,80}(不足|缺乏|较少|尚未|有待|局限|空白|gap|underexplored|limitation)/i.test(text);
  }
  if (field === "futureDirections") {
    return text.length >= 12 && text.length <= 320 && /(未来|进一步|后续|展望|future|further|next step)/i.test(text);
  }
  if (field === "limitations") {
    return text.length >= 18 && text.length <= 320 && !looksLikeGapOrFutureInsteadOfMatrixLimitation(text) && /(本文|本研究|样本|数据|方法|模型|变量|测度|识别|局限|限制|未能|limitation)/i.test(text) && /(局限|不足|限制|未能|limitation|future research)/i.test(text);
  }
  return false;
}

function isSafeMatrixField(field: string, value: string) {
  const text = clean(value, "", 520);
  if (!text) return false;
  if (/基金项目|作者简介|通讯作者|参考文献|References|Acknowledg|致谢|感谢|鸣谢|DOI|CNKI|journal homepage|Open Access/i.test(text)) return false;
  if (/革虽然|推”比例|各领与|合力训|针对复合型人才|高校增设交叉|短视频创领域|供给侧的合力训|This reduces bureaucratic complexity/i.test(text)) return false;
  if (looksLikeUnusableMatrixInterpretiveField(field, text)) return false;
  if (/^[（(]?(?:19|20)\d{2}[）)]?[，,;；.、]/.test(text)) return false;
  if (/^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?(?:19|20)\d{2}/.test(text)) return false;
  if (
    ["mainArguments", "secondaryArguments", "mainFindings", "limitations", "innovations", "academicContribution", "researchGaps", "futureDirections"].includes(field) &&
    looksLikeRawEnglishExcerpt(text)
  ) {
    return false;
  }
  if ((field === "limitations" || field === "researchGaps" || field === "futureDirections") && /^(Thus|However|Although|Finally|Section|The paper|This paper|This study)\b/i.test(text) && text.length > 120) return false;
  if ((field === "innovations" || field === "academicContribution") && /案例|例如|以.*为例/.test(text) && !/(创新|贡献|弥补|拓展|边际贡献|首次|新视角|新框架|新方法)/.test(text)) return false;
  return true;
}

function looksLikeUnusableMatrixInterpretiveField(field: string, text: string) {
  const interpretiveFields = ["mainArguments", "secondaryArguments", "mainFindings", "limitations", "innovations", "academicContribution", "researchGaps", "futureDirections"];
  if (!interpretiveFields.includes(field)) return false;
  if (/(\d+|[一二三四五六七八九十]+)[.．、]\s*(引言|绪论|概述|文献综述|理论|方法|结果|结论|讨论)/.test(text)) return true;
  if (/(摘要|关键词|Abstract|Keywords).{0,80}(引言|Introduction|1[.．]\s*引言)/i.test(text)) return true;
  if (/高质量发展\d+[.．]?引言|发展1[.．]?引言|摘要[:：].{40,}/i.test(text)) return true;
  if (/对其需要\s*AI|多学提升|凭借其多模态数据处理.{0,80}力变革|信息不对称难题;与此同时/.test(text)) return true;
  if (/;[^。！？]{0,20};[^。！？]{0,20};/.test(text) && text.length > 120) return true;
  if (field === "researchGaps") {
    if (/^(智慧农业发展的价值认知|传统的农民|农民自身|科研院所|政府部门).{0,90}(缺乏|不足|局限|制约)/.test(text) && !/(现有研究|已有研究|既有研究|文献|仍需|有待|尚未|较少|研究空白|进一步|检验|解释|比较|识别)/.test(text)) return true;
    if (!/(现有研究|已有研究|既有研究|文献|研究空白|不足|缺乏|缺少|尚未|较少|有待|仍需|进一步|局限|gap|underexplored|future research|limitation)/i.test(text)) return true;
  }
  if (field === "limitations" && looksLikeGapOrFutureInsteadOfMatrixLimitation(text)) return true;
  if (field === "secondaryArguments" || field === "mainArguments") {
    if (!/(认为|主张|指出|提出|说明|表明|发现|强调|揭示|机制|路径|渠道|argument|suggest|indicate|show)/i.test(text)) return true;
  }
  return false;
}

function looksLikeRawEnglishExcerpt(text: string) {
  const letters = (text.match(/[A-Za-z]/g) || []).length;
  const chinese = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  if (letters <= chinese * 1.5) return false;
  if (/[a-z]\s+[a-z]/.test(text) && /ag ricultural|pr ovision|la rgely|coun tries|serv ices|effectiveness of delivering in/i.test(text)) return true;
  return letters > 80 && chinese < 8;
}

function clean(value?: string | number | null, fallback = "", max = 260) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text || /^(null|undefined|nan|unknown|未识别|待确认)$/i.test(text)) return fallback;
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

function isPending(value?: string | number | null) {
  const text = clean(value, "", 260);
  if (!text) return true;
  if (/^(待确认|待复核|待人工确认|未识别|未定位|暂无|人工确认|不适用|unknown)([:：]|$)/i.test(text)) return true;
  if (/^(文本|信息|方法信息|理论基础|摘要|证据|字段|全文文本|数据来源|核心变量).{0,12}不足/.test(text)) return true;
  if (/^(先补|缺少|需要).{0,30}(证据|结论|摘要|原文|字段|方法|理论)/.test(text)) return true;
  return false;
}

function looksLikeBackground(sentence: string) {
  return /^(近年来|随着|当前|我国|中国政府|党的.*报告|为了|本文旨在|本文采用|This paper|This study)/i.test(sentence);
}

function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function hasEmpiricalSignal(text: string) {
  return /(实证|回归|样本|样本数据|数据来源|数据来自|问卷|调查|访谈|案例|DID|PSM|DEA|SEM|IV|RDD|panel data|regression|empirical|survey|sample|dataset|field experiment|risk game)/i.test(text);
}

function looksLikeConceptualOrPolicyPaper(method: string, text: string, title: string) {
  const conceptualTitle = /(机遇.{0,12}挑战|推进思路|路径探索|路径研究|对策建议|发展策略|现状.{0,12}对策|战略目标|理论研究|理论分析|研究述评|文献综述|概念辨析|体系构建|演进轨迹|政策评论|思考与启示|关键问题)/i.test(title);
  const empiricalTitle = /(基于.{0,30}(数据|样本|调查|面板|案例)|实证|效应|影响.{0,12}(吗|研究|检验)|来自.{0,30}证据|DID|双重差分|问卷调查|实验研究)/i.test(title);
  if (conceptualTitle && !empiricalTitle) return true;
  const conceptualMethod = /文献研究|理论分析|机制分析|路径分析|规范分析|政策分析|政策\/路径分析/.test(method);
  if (!conceptualMethod) return false;
  const strongEmpirical = /(实证|回归|样本数据|数据来源|调查数据|问卷调查|调查问卷|面板数据|DID|PSM|DEA|SEM|IV|RDD|regression|empirical|survey data|dataset|field experiment|risk game)/i.test(text);
  return !strongEmpirical;
}

function conceptualMethodSummary(method: string, title: string) {
  const methods = method
    .split(/[;；、,，/]+/)
    .map((item) => item.trim())
    .filter((item) => /文献研究|文献综述|理论分析|机制分析|路径分析|规范分析|政策分析|案例研究/.test(item));
  if (/综述|述评/.test(title)) methods.unshift("文献综述");
  if (/政策|对策|推进思路|发展策略|战略目标/.test(title)) methods.push("政策分析");
  if (/理论|机制/.test(title)) methods.push("理论分析");
  const unique = Array.from(new Set(methods)).slice(0, 4);
  return unique.length ? unique.join("；") : "规范分析；政策/文献分析";
}

function conceptualDataSource(...values: Array<string | null | undefined>) {
  const reliable = values
    .flatMap((value) => clean(value, "", 240).split(/[;；、,，/]+/))
    .map((value) => value.trim())
    .filter((value) => /(政策文本|文献资料|二手资料|案例材料|历史资料|法规|统计公报)/.test(value));
  const unique = Array.from(new Set(reliable)).slice(0, 4);
  return unique.length ? unique.join("；") : "不适用：本文主要使用理论文献、政策文本或规范性材料，不呈现实证样本数据。";
}
