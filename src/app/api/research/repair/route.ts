import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { aiService } from "@/lib/ai-service";
import { paperDetailInclude } from "@/lib/papers";
import { derivePaperInsights, isReliableInsight } from "@/lib/paper-insights";
import { prisma } from "@/lib/prisma";
import { analyzePaperHealth, QUALITY_EXCELLENT_SCORE } from "@/lib/research-intelligence";
import { assessTextQuality, choosePaperTitle, cleanExtractedText, extractMetadataFromText, isUnknown, safeCleanValue } from "@/lib/text-quality";
import { syncPaperAuthors } from "@/lib/papers";

type RepairResult = {
  paperId: string;
  title: string;
  scoreBefore: number;
  scoreAfter?: number;
  fixed: string[];
  warnings: string[];
};

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json().catch(() => ({}));
  if (!body.allowLongRepair) {
    return NextResponse.json(
      {
        repairedCount: 0,
        results: [],
        reviewReminder:
          "批量自动修复已暂时关闭，避免长任务卡住工作台。请进入单篇文献详情页生成 AI 建议、保存检查，并在阅读页补原文证据。后续应改成后台队列后再恢复。",
      },
      { status: 202 },
    );
  }
  const deepAiRequested = Boolean(body.deepAi);
  const forceKeyInfo = Boolean(body.forceKeyInfo || body.regenerateKeyInfo || body.overwriteKeyInfo);
  const buildEvidence = Boolean(body.buildEvidence);
  const requestedRawIds = Array.isArray(body.paperIds) ? body.paperIds.filter(Boolean) : [];
  const requestCap = deepAiRequested || buildEvidence ? 3 : 8;
  const requestedIds = requestedRawIds.slice(0, requestCap);
  const limit = Math.min(Number(body.limit || (buildEvidence ? 3 : 8)), requestCap);
  const maxDeepAi = forceKeyInfo ? 5 : 3;
  const deepAi = deepAiRequested && (requestedIds.length ? requestedIds.length <= maxDeepAi : limit <= maxDeepAi);
  const cappedWarnings = [
    requestedRawIds.length > requestedIds.length ? `本次只处理前 ${requestedIds.length} 篇，避免后台修复任务拖慢工作台。` : "",
    !requestedIds.length && Number(body.limit || 0) > limit ? `本次自动限制为 ${limit} 篇，建议分批修复。` : "",
  ].filter(Boolean);
  const papers = await prisma.paper.findMany({
    where: requestedIds.length ? { userId, id: { in: requestedIds } } : { userId },
    include: paperDetailInclude,
    orderBy: [{ updatedAt: "desc" }],
    take: requestedIds.length ? requestedIds.length : limit,
  });

  const results: RepairResult[] = [];
  const globalWarnings = [
    ...cappedWarnings,
    deepAiRequested && !deepAi ? "深度 AI 修复一次最多处理 3 篇；本次已自动切换为规则修复，避免批量请求超时。" : "",
  ].filter(Boolean);

  for (const paper of papers) {
    const before = analyzePaperHealth({ ...paper, authorNames: paper.authors.map((item) => item.author.name) });
    if (!requestedIds.length && before.score >= QUALITY_EXCELLENT_SCORE && !forceKeyInfo) continue;

    const sourceText = cleanExtractedText(paper.extractedText || paper.pdfText || paper.abstract || paper.title);
    const quality = assessTextQuality(sourceText);
    const metadata = extractMetadataFromText(sourceText, paper.fileName);
    const data: Record<string, string | number | Date | null> = {};
    const fixed: string[] = [];
    const warnings: string[] = [];
    const currentAuthors = paper.authors.map((item) => item.author.name).filter(Boolean);

    const title = choosePaperTitle({
      manualTitle: paper.title,
      fileName: paper.fileName,
      metadataTitle: metadata.title,
      textQualityUsable: quality.usable,
      total: 2,
      preferFileName: true,
    });
    if (isWeakPaperTitle(paper.title, paper.fileName) && isUsefulRepairValue(title)) {
      data.title = title;
      fixed.push("题名");
    }

    if (!currentAuthors.length && isUsefulRepairValue(metadata.authors)) {
      await syncPaperAuthors(paper.id, splitAuthorSuggestion(metadata.authors));
      fixed.push("作者");
    }

    applyMissing(data, fixed, "journal", "期刊", paper.journal, metadata.journal);
    applyMissing(data, fixed, "year", "年份", paper.year, metadata.year);
    applyMissing(data, fixed, "doi", "DOI", paper.doi, metadata.doi);
    applyMissing(data, fixed, "keywords", "关键词", paper.keywords, metadata.keywords);

    const abstract = metadata.abstract || (deepAi && quality.usable && !paper.abstract ? await buildAiAbstractDraft(sourceText, paper.title, paper.keywords) : undefined);
    applyMissing(data, fixed, "abstract", abstract?.startsWith("AI 摘要草稿") ? "摘要草稿" : "摘要", paper.abstract, abstract);

    if (quality.usable) {
      data.ocrStatus = "not_needed";
      if (!paper.extractedText && sourceText) {
        data.extractedText = sourceText;
        data.textExtractedAt = new Date();
        fixed.push("可读文本");
      }
    } else {
      data.ocrStatus = "needs_ocr";
      warnings.push(quality.reason);
    }

    if (quality.usable && (forceKeyInfo || shouldRepairKeyInfo(paper))) {
      const keyInfo = deepAi
        ? await aiService.extractKeyInfoFromPaper({
            text: sourceText.slice(0, 30000),
            title: String(data.title || paper.title),
            keywords: String(data.keywords || paper.keywords || ""),
          })
        : derivePaperInsights({
            text: sourceText.slice(0, 30000),
            title: String(data.title || paper.title),
            abstract: String(data.abstract || paper.abstract || ""),
            keywords: String(data.keywords || paper.keywords || ""),
          });
      if (deepAi) {
        await createPendingKeyInfoExtraction({
          userId,
          workspaceId: paper.workspaceId,
          paperId: paper.id,
          keyInfo,
          sourceText,
        });
        addFixed(fixed, "AI 精读建议");
      }
      applyMissing(data, fixed, "researchTopic", "研究主题", paper.researchTopic, keyInfo.researchTopic);
      applyMissing(data, fixed, "researchObject", "研究对象", paper.researchObject, keyInfo.researchObject);
      applyMissing(data, fixed, "researchRegion", "研究区域", paper.researchRegion, keyInfo.researchRegion);
      applyMissing(data, fixed, "dataSources", "数据来源", paper.dataSources, keyInfo.dataSources);
      applyMissing(data, fixed, "researchMethod", "研究方法", paper.researchMethod, keyInfo.researchMethods);
      applyMissing(data, fixed, "theoreticalBases", "理论基础", paper.theoreticalBases, keyInfo.theoreticalBases);
      applyMissing(data, fixed, "coreVariables", "核心变量", paper.coreVariables, keyInfo.coreVariables);
      applyMissing(data, fixed, "researchHypotheses", "研究假设", paper.researchHypotheses, keyInfo.researchHypotheses);
      applyMissing(data, fixed, "mainArguments", "主要观点", paper.mainArguments, keyInfo.mainArguments);
      applyMissing(data, fixed, "secondaryArguments", "次要观点", paper.secondaryArguments, keyInfo.secondaryArguments);
      applyMissing(data, fixed, "mainFindings", "主要结论", paper.mainFindings, keyInfo.mainFindings);
      applyMissing(data, fixed, "academicContribution", "学术贡献", paper.academicContribution, keyInfo.academicContribution);
      applyMissing(data, fixed, "researchGaps", "研究空白", paper.researchGaps, keyInfo.researchGaps);
      applyMissing(data, fixed, "futureDirections", "发展方向", paper.futureDirections, keyInfo.futureDirections);
      applyMissing(data, fixed, "innovations", "创新点", paper.innovations, keyInfo.innovations);
      applyMissing(data, fixed, "limitations", "局限性", paper.limitations, keyInfo.limitations);
      applyMissing(data, fixed, "quotableStatements", "可引用语句", paper.quotableStatements, keyInfo.quotableStatements);
      applyMissing(data, fixed, "relevanceToUser", "相关性", paper.relevanceToUser, keyInfo.relevanceToUser);
      if (forceKeyInfo) {
        applyRepairValue(data, fixed, "researchTopic", "研究主题", paper.researchTopic, keyInfo.researchTopic, true);
        applyRepairValue(data, fixed, "researchObject", "研究对象", paper.researchObject, keyInfo.researchObject, true);
        applyRepairValue(data, fixed, "researchRegion", "研究区域", paper.researchRegion, keyInfo.researchRegion, true);
        applyRepairValue(data, fixed, "dataSources", "数据来源", paper.dataSources, keyInfo.dataSources, true);
        applyRepairValue(data, fixed, "researchMethod", "研究方法", paper.researchMethod, keyInfo.researchMethods, true);
        applyRepairValue(data, fixed, "theoreticalBases", "理论基础", paper.theoreticalBases, keyInfo.theoreticalBases, true);
        applyRepairValue(
          data,
          fixed,
          "coreVariables",
          "核心变量",
          paper.coreVariables,
          normalizeCoreVariableCandidate(keyInfo.coreVariables, sourceText, String(data.title || paper.title || "")),
          true,
        );
        applyRepairValue(data, fixed, "researchHypotheses", "研究假设", paper.researchHypotheses, keyInfo.researchHypotheses, true);
        applyRepairValue(data, fixed, "mainArguments", "主要观点", paper.mainArguments, keyInfo.mainArguments, true);
        applyRepairValue(data, fixed, "secondaryArguments", "次要观点", paper.secondaryArguments, keyInfo.secondaryArguments, true);
        applyRepairValue(data, fixed, "mainFindings", "主要结论", paper.mainFindings, keyInfo.mainFindings, true);
        applyRepairValue(data, fixed, "academicContribution", "学术贡献", paper.academicContribution, keyInfo.academicContribution, true);
        applyRepairValue(data, fixed, "researchGaps", "研究空白", paper.researchGaps, keyInfo.researchGaps, true);
        applyRepairValue(data, fixed, "futureDirections", "发展方向", paper.futureDirections, keyInfo.futureDirections, true);
        applyRepairValue(data, fixed, "innovations", "创新点", paper.innovations, keyInfo.innovations, true);
        applyRepairValue(data, fixed, "limitations", "局限性", paper.limitations, keyInfo.limitations, true);
        applyRepairValue(data, fixed, "quotableStatements", "可引用语句", paper.quotableStatements, keyInfo.quotableStatements, true);
        applyRepairValue(data, fixed, "relevanceToUser", "相关性", paper.relevanceToUser, keyInfo.relevanceToUser, true);
      }
    }

    if (buildEvidence && paper.excerpts.length + paper.evidenceLinks.length + paper.evidences.length === 0) {
      const evidenceText = pickRepairEvidenceText(paper, data);
      if (evidenceText) {
        const excerpt = await prisma.excerpt.create({
          data: {
            userId,
            workspaceId: paper.workspaceId,
            paperId: paper.id,
            content: evidenceText,
            note: "系统根据已解析字段生成的候选摘录，需要人工回到原文复核。",
            tags: "自动候选;需复核",
            writingUse: "文献综述",
            isKeySentence: true,
          },
        });
        await linkPaperExcerptsToKnowledgeNodes(paper.id, [excerpt.id]);
        fixed.push("候选摘录");
      }
    }

    if (buildEvidence && paper.knowledgeNodes.length === 0) {
      const linked = await createRepairKnowledgeCandidates({
        userId,
        workspaceId: paper.workspaceId,
        paperId: paper.id,
        data,
        paper,
      });
      if (linked > 0) fixed.push(`知识网络候选 ${linked} 个`);
    }

    if (buildEvidence) {
      const linkedExcerpts = await linkPaperExcerptsToKnowledgeNodes(paper.id);
      if (linkedExcerpts > 0) fixed.push(`摘录关联节点 ${linkedExcerpts} 条`);
    }

    if (fixed.length) {
      data.status = "processed";
      data.readingStatus = paper.readingStatus || "to_read";
      await prisma.paper.update({ where: { id: paper.id }, data });
    }

    const repaired = await prisma.paper.findUniqueOrThrow({ where: { id: paper.id }, include: paperDetailInclude });
    const after = analyzePaperHealth({ ...repaired, authorNames: repaired.authors.map((item) => item.author.name) });
    results.push({
      paperId: paper.id,
      title: String(data.title || paper.title),
      scoreBefore: before.score,
      scoreAfter: after.score,
      fixed,
      warnings,
    });
  }

  return NextResponse.json({
    repairedCount: results.filter((item) => item.fixed.length > 0).length,
    results,
    reviewReminder: [
      ...globalWarnings,
      "自动修复只补齐可推断字段，不会伪造 DOI、期刊、页码或引用。摘要草稿和 AI 字段仍需人工确认。",
    ].join(" "),
  });
}

async function linkPaperExcerptsToKnowledgeNodes(paperId: string, excerptIds?: string[]) {
  const [paperNodes, excerpts] = await Promise.all([
    prisma.paperKnowledgeNode.findMany({ where: { paperId }, select: { nodeId: true }, take: 6 }),
    prisma.excerpt.findMany({
      where: { paperId, ...(excerptIds?.length ? { id: { in: excerptIds } } : {}) },
      select: { id: true, writingUse: true },
      take: 6,
    }),
  ]);
  if (!paperNodes.length || !excerpts.length) return 0;

  let linked = 0;
  const touchedNodes = new Set<string>();
  for (const excerpt of excerpts) {
    for (const paperNode of paperNodes) {
      const existing = await prisma.excerptKnowledgeNode.findUnique({
        where: { excerptId_nodeId: { excerptId: excerpt.id, nodeId: paperNode.nodeId } },
      });
      if (existing) continue;
      await prisma.excerptKnowledgeNode.create({
        data: {
          excerptId: excerpt.id,
          nodeId: paperNode.nodeId,
          writingUse: excerpt.writingUse || "文献综述",
          note: "系统根据文献-节点关系建立的候选证据关联，需人工复核。",
        },
      });
      touchedNodes.add(paperNode.nodeId);
      linked += 1;
    }
  }
  await Promise.all([...touchedNodes].map((nodeId) => refreshKnowledgeNodeStats(nodeId)));
  return linked;
}

async function createRepairKnowledgeCandidates(input: {
  userId: string;
  workspaceId?: string | null;
  paperId: string;
  data: Record<string, string | number | Date | null>;
  paper: {
    researchTopic?: string | null;
    theoreticalBases?: string | null;
    researchMethod?: string | null;
    coreVariables?: string | null;
    researchGaps?: string | null;
  };
}) {
  const candidates = [
    ...splitTerms(String(input.data.researchTopic || input.paper.researchTopic || "")).map((title) => ({ title, type: "topic", reason: "来自文献研究主题。" })),
    ...splitTerms(String(input.data.theoreticalBases || input.paper.theoreticalBases || "")).map((title) => ({ title, type: "theory", reason: "来自文献理论基础。" })),
    ...splitTerms(String(input.data.researchMethod || input.paper.researchMethod || "")).map((title) => ({ title, type: "method", reason: "来自文献研究方法。" })),
    ...splitTerms(String(input.data.coreVariables || input.paper.coreVariables || "")).map((title) => ({ title, type: "variable", reason: "来自文献核心变量。" })),
    ...splitTerms(String(input.data.researchGaps || input.paper.researchGaps || "")).map((title) => ({ title, type: "gap", reason: "来自文献研究空白。" })),
  ].filter((item) => isUsefulKnowledgeCandidate(item.title));

  let linked = 0;
  const seen = new Set<string>();
  for (const candidate of candidates.slice(0, 6)) {
    const key = `${candidate.type}:${candidate.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = await prisma.knowledgeNode.findFirst({
      where: { userId: input.userId, type: candidate.type, title: candidate.title },
    });
    const node =
      existing ||
      (await prisma.knowledgeNode.create({
        data: {
          userId: input.userId,
          workspaceId: input.workspaceId,
          title: candidate.title,
          type: candidate.type,
          description: candidate.reason,
          status: "suggested",
          aiSuggested: true,
          confirmedByUser: false,
        },
      }));

    await prisma.paperKnowledgeNode.upsert({
      where: { paperId_nodeId: { paperId: input.paperId, nodeId: node.id } },
      update: { relationType: "supports", note: "系统修复时自动建立的候选关联，需人工确认。" },
      create: {
        paperId: input.paperId,
        nodeId: node.id,
        relationType: "supports",
        note: "系统修复时自动建立的候选关联，需人工确认。",
      },
    });
    await refreshKnowledgeNodeStats(node.id);
    linked += 1;
  }
  return linked;
}

async function refreshKnowledgeNodeStats(nodeId: string) {
  const [paperCount, evidenceCount, node] = await Promise.all([
    prisma.paperKnowledgeNode.count({ where: { nodeId } }),
    prisma.excerptKnowledgeNode.count({ where: { nodeId } }),
    prisma.knowledgeNode.findUnique({ where: { id: nodeId } }),
  ]);
  if (!node) return;
  const status = node.confirmedByUser ? (paperCount >= 3 ? "frequent" : paperCount > 0 ? "appeared" : "draft") : "suggested";
  await prisma.knowledgeNode.update({
    where: { id: nodeId },
    data: { paperCount, evidenceCount, status, lastLitAt: paperCount || evidenceCount ? new Date() : null },
  });
}

async function createPendingKeyInfoExtraction(input: {
  userId: string;
  workspaceId?: string | null;
  paperId: string;
  keyInfo: unknown;
  sourceText: string;
}) {
  const resultJson = JSON.stringify({
    ...(typeof input.keyInfo === "object" && input.keyInfo ? input.keyInfo : {}),
    sources: {
      policy: "候选字段来自 AI 对正文的整体精读；正式引用前需要用户回到原文核对语境。",
      evidenceMode: "paper_text_review",
    },
    sourcePolicy: "真实 AI 精读候选：正式写入前仍需用户确认；原文证据用于核对，不自动生成新引用、页码或 DOI。",
    generatedBy: "deep_ai_repair",
  });

  await prisma.$transaction([
    prisma.keyInfoExtraction.updateMany({
      where: { paperId: input.paperId, userId: input.userId, status: "pending" },
      data: { status: "superseded" },
    }),
    prisma.aiSuggestion.updateMany({
      where: { paperId: input.paperId, userId: input.userId, type: "key_info_extraction", status: "pending" },
      data: { status: "superseded" },
    }),
    prisma.keyInfoExtraction.create({
      data: {
        userId: input.userId,
        workspaceId: input.workspaceId,
        paperId: input.paperId,
        resultJson,
        status: "pending",
        aiGenerated: true,
      },
    }),
    prisma.aiSuggestion.create({
      data: {
        userId: input.userId,
        workspaceId: input.workspaceId,
        paperId: input.paperId,
        type: "key_info_extraction",
        content: resultJson,
        reason: "DeepSeek 重新精读生成的结构化候选结果，等待用户采用或修改。",
        sourceText: safeCleanValue(input.sourceText, "", 1200),
        status: "pending",
      },
    }),
  ]);
}

function addFixed(fixed: string[], label: string) {
  if (!fixed.includes(label)) fixed.push(label);
}

function applyRepairValue(
  data: Record<string, string | number | Date | null>,
  fixed: string[],
  field: string,
  label: string,
  current: string | number | null | undefined,
  candidate: string | number | null | undefined,
  force = false,
) {
  if (!force) return applyMissing(data, fixed, field, label, current, candidate);
  if (!isUsefulRepairValue(candidate, field)) return;
  const finalValue = typeof candidate === "string" ? safeCleanValue(candidate, "", field === "abstract" ? 1800 : 900) : candidate;
  if (finalValue === undefined) return;
  if (typeof finalValue === "string" && isKeyInfoRepairField(field) && !isReliableInsight(finalValue, normalizeRepairInsightField(field))) return;
  if (String(current || "").trim() === String(finalValue || "").trim()) return;
  data[field] = finalValue;
  addFixed(fixed, label);
}

function applyMissing(data: Record<string, string | number | Date | null>, fixed: string[], field: string, label: string, current: string | number | null | undefined, candidate: string | number | null | undefined) {
  if (!isWeakCurrentField(field, current) || !isUsefulRepairValue(candidate, field)) return;
  const finalValue = typeof candidate === "string" ? safeCleanValue(candidate, "", field === "abstract" ? 1800 : 700) : candidate;
  if (finalValue === undefined) return;
  if (typeof finalValue === "string" && isKeyInfoRepairField(field) && !isReliableInsight(finalValue, normalizeRepairInsightField(field))) return;
  data[field] = finalValue;
  addFixed(fixed, label);
}

function isWeakCurrentField(field: string, current?: string | number | null) {
  if (isWeakField(current)) return true;
  if (field === "journal") return !isUsefulJournalValue(current);
  if (field === "year") return !isUsefulYearValue(current);
  return false;
}

function isKeyInfoRepairField(field: string) {
  return [
    "researchTopic",
    "researchObject",
    "researchRegion",
    "dataSources",
    "researchMethod",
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
  ].includes(field);
}

function normalizeRepairInsightField(field: string) {
  if (field === "researchMethod") return "researchMethods";
  return field;
}

function isWeakField(value?: string | number | null) {
  return isUnknown(value === null || value === undefined ? "" : String(value)) || /待确认|未识别|未定位|暂无|需要OCR|需要 OCR|人工确认/i.test(String(value ?? ""));
}

function isUsefulRepairValue(value?: string | number | null, field = "general") {
  const cleaned = safeCleanValue(value, "", 1800);
  if (!cleaned || /待确认|未识别|未定位|暂无|人工确认|文本质量不足|需要OCR|需要 OCR/i.test(cleaned)) return false;
  if (field === "journal") return isUsefulJournalValue(cleaned);
  if (field === "year") return isUsefulYearValue(cleaned);
  return true;
}

function isUsefulJournalValue(value?: string | number | null) {
  const text = safeCleanValue(value, "", 180);
  if (!text || text.length > 90) return false;
  if (/表\s*\d|图\s*\d|政策|主要内容|参考文献|References|Bibliography|\[J\]|DOI|http|www\.|基金|项目|作者简介|通讯作者|研究方向|收稿|修回|Identifying the Partners/i.test(text)) return false;
  const compact = text.replace(/\s+/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  if (digits / Math.max(compact.length, 1) > 0.18) return false;
  if (/[。；;：:]/.test(text)) return false;
  if (/^(改革|学习与探索|中国农垦|中国农机装备|管理世界|光明日报|农民日报|世界农业)$/i.test(text)) return true;
  const chineseSignal = /学报|经济|管理|研究|观察|论坛|探索|改革|农垦|装备|科学|评论|资源|环境|政务|农业|农村|农林|世界农业|日报|报$/i.test(text);
  const englishSignal = /\b(Journal|Review|Observer|Economics|Economic|Policy|Development|Management|Research|Science|Agricultural|Sinica|Food Policy|World Development|Land Use Policy|Systems Engineering)\b/i.test(text);
  return chineseSignal || englishSignal;
}

function isUsefulYearValue(value?: string | number | null) {
  const year = Number(value);
  return Number.isFinite(year) && year >= 1900 && year <= new Date().getFullYear() + 1;
}

function isWeakPaperTitle(title?: string | null, fileName?: string | null) {
  const text = safeCleanValue(title, "", 180);
  const file = safeCleanValue(fileName?.replace(/\.pdf$/i, ""), "", 180);
  if (!text) return true;
  if (/^(sr proof read|proof read|download|fulltext|paper|document|unknown|untitled|待识别文献)/i.test(text)) return true;
  if (/路径优化引言|加工[①②③④⑤⑥⑦⑧⑨⑩]|节约流通成本|党的.*以来.*党中央|E-GOVERNMENT\s*\d{4}年|Study\s*&\s*Exploration/i.test(text)) return true;
  if (/[，,。；;]/.test(text) && text.length > 60) return true;
  if (file && /[\u4e00-\u9fff]/.test(file) && /[A-Za-z]/.test(text) && text.length < 60 && !/[A-Za-z]/.test(file)) return true;
  return Boolean(file && text.toLowerCase() === file.toLowerCase() && /proof|download|fulltext|scan|document/i.test(file));
}

function splitAuthorSuggestion(value?: string | null) {
  return String(value || "")
    .split(/[;；、,，]+|\s+and\s+/i)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function shouldRepairKeyInfo(paper: {
  researchTopic?: string | null;
  researchMethod?: string | null;
  theoreticalBases?: string | null;
  mainFindings?: string | null;
  mainArguments?: string | null;
  researchGaps?: string | null;
}) {
  return [paper.researchTopic, paper.researchMethod, paper.theoreticalBases, paper.mainFindings, paper.mainArguments, paper.researchGaps].some(isWeakField);
}

async function buildAiAbstractDraft(text: string, title?: string | null, keywords?: string | null) {
  const summary = await aiService.summarizePaper({ text: text.slice(0, 22000), title: title || undefined, keywords: keywords || undefined });
  const cleaned = safeCleanValue(summary.summary, "", 900);
  return cleaned ? `AI 摘要草稿：${cleaned}` : undefined;
}

function normalizeCoreVariableCandidate(candidate: string | null | undefined, sourceText: string, title: string) {
  const cleaned = safeCleanValue(candidate, "", 700);
  if (!looksLikeEmpiricalVariablePaper(`${title}\n${sourceText.slice(0, 8000)}`)) return candidate;
  if (/待人工确认|待确认|未识别|待识别|暂无|未定位|缺失/.test(cleaned)) {
    return inferCoreVariablesForEmpiricalPaper(`${title}\n${sourceText.slice(0, 16000)}`);
  }
  if (!/(不以变量模型为中心|可不纳入正式矩阵)/.test(cleaned)) return candidate;
  return inferCoreVariablesForEmpiricalPaper(`${title}\n${sourceText.slice(0, 16000)}`);
}

function looksLikeEmpiricalVariablePaper(text: string) {
  return /(影响|效应|因素|生产率|效率|全要素|回归|面板|DID|变量|模型|impact|effect|productivity|efficiency|regression|panel|variable|factor|TFP|GTFP)/i.test(text);
}

function inferCoreVariablesForEmpiricalPaper(text: string) {
  const items: string[] = [];
  if (/绿色全要素生产率|green total factor productivity|GTFP/i.test(text)) {
    items.push("被解释变量：农业绿色全要素生产率（GTFP）");
  } else if (/全要素生产率|total factor productivity|TFP/i.test(text)) {
    items.push("被解释变量：全要素生产率（TFP）");
  } else if (/增收|收入|income/i.test(text)) {
    items.push("被解释变量：农民收入或增收水平");
  } else {
    items.push("被解释变量：论文核心结果变量，需回到模型设定表核对");
  }

  if (/气候变化|climate change|降水|precipitation|温度|temperature|湿度|humidity/i.test(text)) {
    items.push("核心解释变量：气候变化指标（降水、温度、湿度等）");
  }
  if (/极端天气|extreme weather|灾害|disaster/i.test(text)) {
    items.push("冲击变量：极端天气或受灾程度");
  }
  if (/产出效应|投入效应|结构效应|output effect|input effect|structural? effect/i.test(text)) {
    items.push("机制变量：产出效应、投入效应和结构效应");
  }
  if (/控制变量|control variable|controls/i.test(text)) {
    items.push("控制变量：经济、资源和农业生产条件等控制项");
  }

  return Array.from(new Set(items)).join("；");
}

function pickRepairEvidenceText(paper: {
  quotableStatements?: string | null;
  mainArguments?: string | null;
  mainFindings?: string | null;
  researchGaps?: string | null;
  abstract?: string | null;
}, data: Record<string, string | number | Date | null>) {
  const candidates = [
    data.quotableStatements,
    paper.quotableStatements,
    data.mainArguments,
    paper.mainArguments,
    data.mainFindings,
    paper.mainFindings,
    data.researchGaps,
    paper.researchGaps,
    data.abstract,
    paper.abstract,
  ];
  for (const candidate of candidates) {
    const cleaned = safeCleanValue(candidate instanceof Date ? "" : candidate, "", 520);
    if (cleaned && cleaned.length >= 24 && !/待确认|未识别|未定位|人工确认|需要 OCR|需要OCR/i.test(cleaned)) return cleaned;
  }
  return "";
}

function splitTerms(value?: string | null) {
  return String(value || "")
    .split(/[;；,，、/|]+/)
    .map((item) => safeCleanValue(item, "", 80).replace(/^待人工确认[:：]\s*/i, "").trim())
    .filter(Boolean)
    .slice(0, 8);
}

function isUsefulKnowledgeCandidate(value?: string | null) {
  const text = safeCleanValue(value, "", 80);
  if (!text || text.length < 2 || text.length > 50) return false;
  if (/待确认|未识别|未定位|人工确认|摘要|关键词|参考文献|作者|期刊|大学|学院|基金|项目|^\d+$/i.test(text)) return false;
  const letters = text.replace(/\s/g, "").match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  return letters >= 2;
}
