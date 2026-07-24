import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import {
  canonicalizeKnowledgeCandidate,
  collectKnowledgeNodeCandidates,
  isUsefulKnowledgeNodeTitle,
  normalizeKnowledgeTitle,
  type KnowledgeCandidate,
} from "@/lib/knowledge-extraction";
import { isReliableInsight, PENDING_REVIEW, UNRELIABLE_FINDING } from "@/lib/paper-insights";
import { prisma } from "@/lib/prisma";
import { safeCleanValue } from "@/lib/text-quality";
import { resolveBackgroundTask, updateBackgroundTask } from "@/lib/background-tasks";
import { parseOptionalPaperIds } from "@/lib/paper-selection-request.mjs";

export const runtime = "nodejs";

type RebuildPaper = {
  id: string;
  title: string;
  abstract: string | null;
  keywords: string | null;
  pdfText: string | null;
  extractedText: string | null;
  researchTopic: string | null;
  researchMethod: string | null;
  theoreticalBases: string | null;
  coreVariables: string | null;
  dataSources: string | null;
  mainFindings: string | null;
  keyInfoExtractions: Array<{ resultJson: string | null }>;
};

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid_body");
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式无效，请重新选择文献后再试。" }, { status: 400 });
  }
  const selection = parseOptionalPaperIds(body, { maxItems: 500 });
  if (!selection.ok) return NextResponse.json({ error: selection.error }, { status: 400 });
  const paperIds: string[] = selection.paperIds ?? [];

  const papers = await prisma.paper.findMany({
    where: {
      userId,
      ...(paperIds.length ? { id: { in: paperIds } } : {}),
    },
    select: {
      id: true,
      title: true,
      abstract: true,
      keywords: true,
      pdfText: true,
      extractedText: true,
      researchTopic: true,
      researchMethod: true,
      theoreticalBases: true,
      coreVariables: true,
      dataSources: true,
      mainFindings: true,
      keyInfoExtractions: {
        where: { status: { notIn: ["superseded", "rejected"] } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { resultJson: true },
      },
    },
  });

  if (selection.supplied && !papers.length) {
    return NextResponse.json({ error: "没有找到所选文献，请刷新文献库后重新选择。" }, { status: 404 });
  }

  const backgroundTask = await resolveBackgroundTask(request, {
    userId,
    workspaceId,
    kind: "knowledge_rebuild",
    title: paperIds.length ? `更新 ${papers.length} 篇文献的知识关联` : "从文献库更新知识网络",
    totalItems: papers.length,
    resultUrl: "/knowledge",
  });

  try {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "running",
      stage: "knowledge",
      totalItems: papers.length,
      message: `正在读取 ${papers.length} 篇文献的已确认主题、理论、方法与结论。`,
    });

  const hidden = await cleanupLowQualitySuggestions(userId);
  let created = 0;
  let linked = 0;
  let edgesCreated = 0;
  const touchedNodeIds = new Set<string>();

  for (const [paperIndex, paper] of papers.entries()) {
    const candidates = buildCandidatesForPaper(paper);
    const paperNodes: Array<{ id: string; title: string; type: string }> = [];
    for (const candidate of candidates) {
      const node = await upsertSuggestedNode(userId, workspaceId, candidate);
      if (node.wasCreated) created += 1;
      touchedNodeIds.add(node.id);
      paperNodes.push({ id: node.id, title: node.title, type: node.type });

      await prisma.paperKnowledgeNode.upsert({
        where: { paperId_nodeId: { paperId: paper.id, nodeId: node.id } },
        update: { relationType: "supports", note: candidate.reason },
        create: { paperId: paper.id, nodeId: node.id, relationType: "supports", note: candidate.reason },
      });
      linked += 1;
    }
    edgesCreated += await linkResearchNetworkForPaper(paperNodes);
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "running",
      stage: "knowledge",
      processedItems: paperIndex + 1,
      totalItems: papers.length,
      paperId: paper.id,
      message: `${paperIndex + 1}/${papers.length} · 已整理《${paper.title}》的候选节点与关系。`,
    });
  }

  await Promise.all([...touchedNodeIds].map(refreshKnowledgeNodeCounts));
  await prisma.knowledgeNode.updateMany({
    where: { userId, confirmedByUser: false, aiSuggested: true },
    data: { status: "suggested" },
  });

  await updateBackgroundTask(backgroundTask.id, userId, {
    status: "completed",
    stage: "completed",
    processedItems: papers.length,
    totalItems: papers.length,
    resultUrl: "/knowledge",
    message: `知识网络已更新：${touchedNodeIds.size} 个候选节点、${edgesCreated} 条关系，等待人工确认。`,
  });

  return NextResponse.json({
    ok: true,
    papers: papers.length,
    created,
    linked,
    edgesCreated,
    hidden,
    backgroundTaskId: backgroundTask.id,
    message: `已从 ${papers.length} 篇文献生成 ${touchedNodeIds.size} 个候选知识节点，并补充 ${edgesCreated} 条主题-理论-方法关系边，等待你确认点亮。`,
  });
  } catch (error) {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "failed",
      stage: "failed",
      resultUrl: "/knowledge",
      message: "知识网络更新没有完成，已有正式节点不会被删除。",
      error: error instanceof Error ? error.message : "知识网络更新失败",
    });
    return NextResponse.json({ error: error instanceof Error ? error.message : "知识网络更新失败" }, { status: 500 });
  }
}

function buildCandidatesForPaper(paper: RebuildPaper) {
  const keyInfo = readLatestKeyInfo(paper);
  const text = [
    paper.title,
    paper.keywords,
    paper.abstract,
    keyInfo.researchTopic,
    keyInfo.researchMethods,
    keyInfo.theoreticalBases,
    keyInfo.coreVariables,
    keyInfo.dataSources,
    keyInfo.mainFindings,
    keyInfo.mainArguments,
    keyInfo.researchGaps,
    keyInfo.futureDirections,
    paper.researchTopic,
    paper.researchMethod,
    paper.theoreticalBases,
    paper.coreVariables,
    paper.dataSources,
    paper.mainFindings,
  ]
    .filter(Boolean)
    .join("\n");

  const candidates = new Map<string, KnowledgeCandidate>();
  for (const candidate of collectKnowledgeNodeCandidates({ title: paper.title, keywords: paper.keywords, text })) {
    addCandidate(candidates, candidate);
  }

  addFieldCandidate(candidates, firstReliable(paper.researchTopic, keyInfo.researchTopic, "researchTopic", paper.title), "topic", "来自已审核关键卡片的研究主题。", 0.84, paper.title);
  addListCandidates(candidates, firstReliable(paper.theoreticalBases, keyInfo.theoreticalBases, "theoreticalBases", paper.title), "theory", "来自已审核关键卡片的理论基础字段。", 0.84);
  addListCandidates(candidates, firstReliable(paper.researchMethod, keyInfo.researchMethods, "researchMethods", paper.title), "method", "来自已审核关键卡片的研究方法字段。", 0.8);
  addListCandidates(candidates, firstReliable(paper.coreVariables, keyInfo.coreVariables, "coreVariables", paper.title), "variable", "来自已审核关键卡片的核心变量字段。", 0.78);
  addListCandidates(candidates, firstReliable(paper.dataSources, keyInfo.dataSources, "dataSources", paper.title), "data", "来自已审核关键卡片的数据来源字段。", 0.74);
  addListCandidates(candidates, keyInfo.researchGaps, "gap", "来自已审核关键卡片的研究空白字段。", 0.72);

  const findingTitle = findingNodeTitle(firstReliable(paper.mainFindings, keyInfo.mainFindings, "mainFindings", paper.title), paper.title);
  addFieldCandidate(candidates, findingTitle, "finding", "由已审核结论卡片压缩生成的研究结论节点。", 0.74, paper.title);

  return [...candidates.values()]
    .filter((candidate) => isUsefulKnowledgeNodeTitle(candidate.title, candidate.type))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 8);
}

function readLatestKeyInfo(paper: RebuildPaper) {
  const parsed = parseKeyInfoJson(paper.keyInfoExtractions[0]?.resultJson);
  return {
    researchTopic: readKeyInfoField(parsed, "researchTopic"),
    researchMethods: readKeyInfoField(parsed, "researchMethods") || readKeyInfoField(parsed, "researchMethod"),
    theoreticalBases: readKeyInfoField(parsed, "theoreticalBases"),
    coreVariables: readKeyInfoField(parsed, "coreVariables"),
    dataSources: readKeyInfoField(parsed, "dataSources"),
    mainFindings: readKeyInfoField(parsed, "mainFindings"),
    mainArguments: readKeyInfoField(parsed, "mainArguments"),
    researchGaps: readKeyInfoField(parsed, "researchGaps"),
    futureDirections: readKeyInfoField(parsed, "futureDirections"),
  };
}

function parseKeyInfoJson(raw?: string | null) {
  if (!raw) return {} as Record<string, unknown>;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {} as Record<string, unknown>;
  }
}

function readKeyInfoField(parsed: Record<string, unknown>, field: string) {
  const sources = parsed.sources as Record<string, { suggestion?: string; diagnostic?: string }> | undefined;
  const sourceValue = sources?.[field]?.suggestion;
  const directValue = parsed[field];
  const value = typeof sourceValue === "string" && sourceValue.trim() ? sourceValue : directValue;
  return safeCleanValue(typeof value === "string" ? value : "", "", 260);
}

async function upsertSuggestedNode(userId: string, workspaceId: string | null, candidate: KnowledgeCandidate) {
  const title = safeCleanValue(candidate.title, "", 60);
  const existing = await prisma.knowledgeNode.findFirst({ where: { userId, type: candidate.type, title } });
  if (existing) {
    const node = await prisma.knowledgeNode.update({
      where: { id: existing.id },
      data: {
        description: existing.description || candidate.reason,
        aiSuggested: true,
        lastLitAt: new Date(),
        status: existing.confirmedByUser ? existing.status : "suggested",
      },
    });
    return { ...node, wasCreated: false };
  }

  const node = await prisma.knowledgeNode.create({
    data: {
      userId,
      workspaceId,
      title,
      type: candidate.type,
      description: buildResearchNodeDescription(candidate),
      status: "suggested",
      aiSuggested: true,
      confirmedByUser: false,
      lastLitAt: new Date(),
    },
  });
  return { ...node, wasCreated: true };
}

async function linkResearchNetworkForPaper(nodes: Array<{ id: string; title: string; type: string }>) {
  const cleanNodes = nodes.filter((node, index, array) => node.id && array.findIndex((item) => item.id === node.id) === index);
  if (cleanNodes.length < 2) return 0;
  const topicNodes = cleanNodes.filter((node) => node.type === "topic" || node.type === "subtopic");
  const sourceNodes = topicNodes.length ? topicNodes : cleanNodes.slice(0, 1);
  let created = 0;
  for (const source of sourceNodes) {
    for (const target of cleanNodes) {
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
          description: relationDescription(source, target),
        },
      });
      created += 1;
    }
  }
  return created;
}

function relationTypeForNode(type: string) {
  if (type === "theory") return "uses_theory";
  if (type === "method") return "uses_method";
  if (type === "variable") return "has_variable";
  if (type === "data") return "uses_data";
  if (type === "finding") return "supports_finding";
  if (type === "gap") return "reveals_gap";
  return "relates_to";
}

function relationDescription(source: { title: string }, target: { title: string; type: string }) {
  const labels: Record<string, string> = {
    theory: "理论解释",
    method: "研究方法",
    variable: "核心变量",
    data: "数据来源",
    finding: "研究结论",
    gap: "研究空白",
    concept: "相关概念",
  };
  return `同一组文献中，“${source.title}”与“${target.title}”共同出现，可作为${labels[target.type] || "相关知识"}关系继续核对。`;
}

function buildResearchNodeDescription(candidate: KnowledgeCandidate) {
  const labels: Record<string, string> = {
    topic: "研究主题",
    subtopic: "子主题",
    theory: "理论框架",
    concept: "核心概念",
    method: "研究方法",
    data: "数据来源",
    variable: "核心变量",
    finding: "研究结论",
    gap: "研究空白",
  };
  const label = labels[candidate.type] || "知识点";
  return `${label}节点：${candidate.title}。${candidate.reason} 后续应继续补充支撑文献、原文证据、适用写作位置和与相邻理论/方法的关系。`;
}

async function cleanupLowQualitySuggestions(userId: string) {
  const nodes = await prisma.knowledgeNode.findMany({
    where: { userId, confirmedByUser: false, aiSuggested: true },
    select: { id: true, title: true, type: true },
  });
  const badIds = nodes
    .filter((node) => {
      const canonical = canonicalizeKnowledgeCandidate({
        title: node.title,
        type: node.type,
        reason: "",
        confidence: 0,
      });
      if (!canonical || !isUsefulKnowledgeNodeTitle(canonical.title, canonical.type)) return true;
      return canonical.type !== node.type || normalizeKnowledgeTitle(canonical.title) !== normalizeKnowledgeTitle(node.title);
    })
    .map((node) => node.id);
  if (!badIds.length) return 0;
  await prisma.knowledgeNode.deleteMany({ where: { id: { in: badIds }, userId, confirmedByUser: false } });
  return badIds.length;
}

async function refreshKnowledgeNodeCounts(nodeId: string) {
  const [paperCount, evidenceCount, node] = await Promise.all([
    prisma.paperKnowledgeNode.count({ where: { nodeId } }),
    prisma.excerptKnowledgeNode.count({ where: { nodeId } }),
    prisma.knowledgeNode.findUnique({ where: { id: nodeId }, select: { confirmedByUser: true, writingUse: true } }),
  ]);
  if (!node) return;
  const status = node.confirmedByUser
    ? evidenceCount > 0 && paperCount > 0 && node.writingUse
      ? "completed"
      : paperCount >= 3
        ? "frequent"
        : paperCount > 0
          ? "appeared"
          : "draft"
    : "suggested";
  await prisma.knowledgeNode.update({
    where: { id: nodeId },
    data: { paperCount, evidenceCount, status, lastLitAt: new Date() },
  });
}

function addCandidate(map: Map<string, KnowledgeCandidate>, candidate: KnowledgeCandidate) {
  const canonical = canonicalizeKnowledgeCandidate(candidate);
  if (!canonical) return;
  const title = safeCleanValue(canonical.title, "", 60);
  if (!isUsefulKnowledgeNodeTitle(title, canonical.type)) return;
  const key = `${canonical.type}:${title}`;
  const existing = map.get(key);
  if (!existing || existing.confidence < canonical.confidence) map.set(key, { ...canonical, title });
}

function addFieldCandidate(map: Map<string, KnowledgeCandidate>, title: string | undefined, type: string, reason: string, confidence: number, paperTitle?: string | null) {
  if (!title || title === PENDING_REVIEW || title === UNRELIABLE_FINDING) return;
  if (type === "topic" && !isReliableInsight(title, "researchTopic", paperTitle)) return;
  addCandidate(map, { title, type, reason, confidence });
}

function addListCandidates(map: Map<string, KnowledgeCandidate>, value: string | undefined, type: string, reason: string, confidence: number) {
  for (const item of splitInsightList(value)) {
    addCandidate(map, { title: item, type, reason, confidence });
  }
}

function firstReliable(stored: string | null | undefined, derived: string | null | undefined, field: string, title?: string | null) {
  if (isReliableInsight(stored, field, title)) return safeCleanValue(stored, "", 180);
  if (isReliableInsight(derived, field, title)) return safeCleanValue(derived, "", 180);
  return undefined;
}

function splitInsightList(value?: string | null) {
  return String(value || "")
    .split(/[;；、，,\n]+/)
    .map((item) => safeCleanValue(item, "", 48))
    .filter((item) => item && item !== PENDING_REVIEW && item !== UNRELIABLE_FINDING);
}

function findingNodeTitle(finding?: string, title?: string | null) {
  if (!finding || finding === UNRELIABLE_FINDING) return undefined;
  const text = safeCleanValue(finding, "", 220);
  if (/高铁|高速铁路/.test(`${title || ""}${text}`) && /农民收入|农民增收/.test(text)) return "高铁开通提高农民收入";
  if (/数字素养/.test(text) && /数字乡村/.test(text)) return "农民数字素养促进数字乡村发展";
  if (/要素错配|要素配置/.test(text) && /农民增收|农民收入/.test(text)) return "要素配置影响农民增收";
  if (/智慧农业|AI|人工智能/.test(text) && /高质量发展|优化|赋能/.test(text)) return "AI赋能农业高质量发展";
  return undefined;
}
