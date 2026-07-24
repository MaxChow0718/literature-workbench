import { PrismaClient } from "@prisma/client";
import { assessKnowledgeEvidenceLink } from "../src/lib/knowledge-evidence-linking.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

try {
  const [nodes, papers] = await Promise.all([
    prisma.knowledgeNode.findMany({
      include: {
        papers: true,
        excerpts: true,
        outgoingEdges: true,
        incomingEdges: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.paper.findMany({
      select: {
        id: true,
        userId: true,
        workspaceId: true,
        title: true,
        abstract: true,
        researchTopic: true,
        researchObject: true,
        researchRegion: true,
        researchMethod: true,
        dataSources: true,
        theoreticalBases: true,
        coreVariables: true,
        mainArguments: true,
        mainFindings: true,
        innovations: true,
        limitations: true,
      },
    }),
  ]);

  const duplicateGroups = groupDuplicates(nodes);
  const mergePlans = duplicateGroups.map(buildMergePlan);
  if (shouldFix) {
    for (const plan of mergePlans) await mergeDuplicateNodes(plan);
  }

  const unsupportedNodes = nodes.filter((node) => node.confirmedByUser && node.papers.length === 0 && node.excerpts.length === 0);
  const relinkPlans = buildRelinkPlans(unsupportedNodes, papers);
  if (shouldFix) {
    for (const plan of relinkPlans) {
      await prisma.paperKnowledgeNode.upsert({
        where: { paperId_nodeId: { paperId: plan.paperId, nodeId: plan.nodeId } },
        update: { relationType: relationForType(plan.nodeType), note: plan.note },
        create: { paperId: plan.paperId, nodeId: plan.nodeId, relationType: relationForType(plan.nodeType), note: plan.note },
      });
      await refreshNode(plan.nodeId);
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        duplicateGroupCount: duplicateGroups.length,
        duplicateMergeCount: mergePlans.reduce((sum, plan) => sum + plan.removeIds.length, 0),
        duplicatePreview: mergePlans.slice(0, 8).map((plan) => ({ title: plan.title, keepId: plan.keepId, removeIds: plan.removeIds })),
        unsupportedConfirmedNodeCount: unsupportedNodes.length,
        relinkPlanCount: relinkPlans.length,
        relinkPreview: relinkPlans.slice(0, 12).map((plan) => ({
          nodeTitle: plan.nodeTitle,
          paperTitle: plan.paperTitle,
          score: plan.score,
          basis: plan.basis,
        })),
        unresolvedPreview: unsupportedNodes
          .filter((node) => !relinkPlans.some((plan) => plan.nodeId === node.id))
          .slice(0, 12)
          .map((node) => ({ id: node.id, title: node.title, type: node.type })),
      },
      null,
      2,
    ),
  );
} finally {
  await prisma.$disconnect();
}

function groupDuplicates(nodes) {
  const groups = new Map();
  for (const node of nodes) {
    const key = `${normalize(node.title)}:${String(node.type || "").toLowerCase()}`;
    if (!normalize(node.title)) continue;
    groups.set(key, [...(groups.get(key) || []), node]);
  }
  return Array.from(groups.values()).filter((group) => group.length > 1);
}

function buildMergePlan(group) {
  const ranked = group.slice().sort((left, right) => {
    const leftScore = Number(left.confirmedByUser) * 1000 + left.papers.length * 20 + left.excerpts.length * 10 + left.outgoingEdges.length + left.incomingEdges.length;
    const rightScore = Number(right.confirmedByUser) * 1000 + right.papers.length * 20 + right.excerpts.length * 10 + right.outgoingEdges.length + right.incomingEdges.length;
    return rightScore - leftScore || left.createdAt.getTime() - right.createdAt.getTime();
  });
  return { title: ranked[0].title, keepId: ranked[0].id, removeIds: ranked.slice(1).map((node) => node.id), nodes: ranked };
}

async function mergeDuplicateNodes(plan) {
  const keep = plan.nodes[0];
  for (const duplicate of plan.nodes.slice(1)) {
    for (const link of duplicate.papers) {
      await prisma.paperKnowledgeNode.upsert({
        where: { paperId_nodeId: { paperId: link.paperId, nodeId: keep.id } },
        update: {},
        create: { paperId: link.paperId, nodeId: keep.id, relationType: link.relationType, note: link.note },
      });
    }
    for (const link of duplicate.excerpts) {
      await prisma.excerptKnowledgeNode.upsert({
        where: { excerptId_nodeId: { excerptId: link.excerptId, nodeId: keep.id } },
        update: {},
        create: { excerptId: link.excerptId, nodeId: keep.id, writingUse: link.writingUse, note: link.note },
      });
    }
    for (const edge of duplicate.outgoingEdges) await copyEdge(keep.id, edge.targetNodeId, edge.relationType, edge.description, duplicate.id);
    for (const edge of duplicate.incomingEdges) await copyEdge(edge.sourceNodeId, keep.id, edge.relationType, edge.description, duplicate.id);
    await prisma.knowledgeNode.delete({ where: { id: duplicate.id } });
  }
  await prisma.knowledgeNode.update({
    where: { id: keep.id },
    data: {
      confirmedByUser: plan.nodes.some((node) => node.confirmedByUser),
      aiSuggested: plan.nodes.every((node) => node.aiSuggested),
      description: keep.description || plan.nodes.map((node) => node.description).find(Boolean),
      userNote: keep.userNote || plan.nodes.map((node) => node.userNote).find(Boolean),
      writingUse: keep.writingUse || plan.nodes.map((node) => node.writingUse).find(Boolean),
    },
  });
  await refreshNode(keep.id);
}

async function copyEdge(sourceNodeId, targetNodeId, relationType, description, duplicateId) {
  if (sourceNodeId === targetNodeId || sourceNodeId === duplicateId || targetNodeId === duplicateId) return;
  const existing = await prisma.knowledgeEdge.findFirst({ where: { sourceNodeId, targetNodeId, relationType } });
  if (!existing) await prisma.knowledgeEdge.create({ data: { sourceNodeId, targetNodeId, relationType, description } });
}

function buildRelinkPlans(nodes, papers) {
  const paperCorpus = papers.map((paper) => ({ ...paper, corpus: paperText(paper) }));
  const clusters = new Map();
  for (const node of nodes) {
    const minute = Math.floor(node.createdAt.getTime() / 60000);
    const key = `${node.userId}:${node.workspaceId || ""}:${minute}`;
    clusters.set(key, [...(clusters.get(key) || []), node]);
  }

  const plans = [];
  for (const cluster of clusters.values()) {
    const candidates = paperCorpus.filter((paper) => paper.userId === cluster[0].userId && (!cluster[0].workspaceId || paper.workspaceId === cluster[0].workspaceId));
    const paperVotes = candidates
      .map((paper) => {
        const assessments = cluster.map((node) => ({ node, assessment: assessKnowledgeEvidenceLink({ nodeTitle: node.title, nodeType: node.type, excerptText: paper.corpus }) }));
        const matches = assessments.filter((item) => item.assessment.ok);
        return { paper, assessments, votes: matches.length, score: matches.reduce((sum, item) => sum + item.assessment.score, 0) };
      })
      .filter((item) => item.votes > 0)
      .sort((left, right) => right.votes - left.votes || right.score - left.score);
    const best = paperVotes[0];
    const second = paperVotes[1];
    if (!best || (second && best.votes === second.votes && best.score <= second.score)) continue;

    for (const node of cluster) {
      const direct = best.assessments.find((item) => item.node.id === node.id)?.assessment;
      const clusterInference = cluster.length >= 3 && best.votes >= Math.ceil(cluster.length * 0.55);
      if (!direct?.ok && !clusterInference) continue;
      plans.push({
        nodeId: node.id,
        nodeTitle: node.title,
        nodeType: node.type,
        paperId: best.paper.id,
        paperTitle: best.paper.title,
        score: direct?.score || 0,
        basis: direct?.ok ? "节点题名与已确认文献字段直接匹配" : `同批 ${cluster.length} 个节点中有 ${best.votes} 个共同指向该文献`,
        note: `完整性修复：${direct?.ok ? "节点题名与文献已确认字段直接匹配" : `同批节点中 ${best.votes}/${cluster.length} 个共同指向该文献`}，需在节点详情继续核对。`,
      });
    }
  }
  return plans;
}

function paperText(paper) {
  return [
    paper.title,
    paper.abstract,
    paper.researchTopic,
    paper.researchObject,
    paper.researchRegion,
    paper.researchMethod,
    paper.dataSources,
    paper.theoreticalBases,
    paper.coreVariables,
    paper.mainArguments,
    paper.mainFindings,
    paper.innovations,
    paper.limitations,
  ].filter(Boolean).join(" ");
}

function relationForType(type) {
  if (type === "method") return "uses_method";
  if (type === "data") return "uses_data";
  if (type === "theory") return "uses_theory";
  return "covers";
}

async function refreshNode(nodeId) {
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
  await prisma.knowledgeNode.update({ where: { id: nodeId }, data: { paperCount, evidenceCount, status, lastLitAt: new Date() } });
}

function normalize(value) {
  return String(value || "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}
