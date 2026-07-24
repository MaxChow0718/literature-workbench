import { NextResponse } from "next/server";
import { runAiJson } from "@/lib/ai-provider";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { prisma } from "@/lib/prisma";
import { hasAnyExactTag, hasExactTag } from "@/lib/tag-state.mjs";
import { canonicalPaperKey } from "@/lib/paper-identity.mjs";
import { evidenceFitsSynthesisContext, evaluateSynthesisEvidenceSupport } from "@/lib/claim-synthesis-quality.mjs";

type NodeWithEvidence = Awaited<ReturnType<typeof loadCandidateNodes>>[number];
type NodeEvidence = NodeWithEvidence["excerpts"][number]["excerpt"];
type SynthesisEvidence = {
  id: string;
  content: string;
  pageNumber?: number | null;
  paper: { id: string; title: string; journal?: string | null; year?: number | null; doi?: string | null };
};
type ClaimCluster = {
  key: string;
  topic: string;
  focus: string;
  title: string;
  evidence: SynthesisEvidence[];
};
type StrongClaimSynthesis = {
  usable?: boolean;
  judgement?: string;
  comparison?: string;
  boundary?: string;
  evidenceReferences?: number[];
  reason?: string;
};

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json().catch(() => ({}));
  const limit = Math.min(Math.max(Number(body.limit || 6), 1), 10);
  const nodes = await loadCandidateNodes(userId);
  const created: Array<{ id: string; title: string; evidenceCount: number; paperCount: number }> = [];
  const refined: Array<{ id: string; title: string; evidenceCount: number; paperCount: number }> = [];
  const invalidated: Array<{ id: string; title: string; reason: string }> = [];
  const skipped: Array<{ nodeTitle: string; reason: string }> = [];
  let attempted = 0;

  for (const node of nodes) {
    if (attempted >= limit) break;
    const evidence = selectNodeEvidence(node);
    const paperCount = new Set(evidence.map((item) => canonicalPaperKey(item.paper))).size;
    const title = buildClaimTitle(node);
    const existing = await prisma.claim.findFirst({ where: { userId, title } });
    if (evidence.length < 3 || paperCount < 3) {
      const reason = `清洗后仅剩 ${paperCount} 篇文献、${evidence.length} 条语义匹配证据，不足以形成跨文献强证据链。`;
      if (existing && !hasAnyExactTag(existing.tags, ["用户确认", "AI复核未通过"])) {
        await prisma.claim.update({
          where: { id: existing.id },
          data: {
            statement: `暂不能形成“${node.title}”的稳定跨文献判断。`,
            explanation: `${reason}\n原文证据仍予保留，但不会进入正式综述。请先回到知识网络重新归类或补充同一研究对象、机制或方法的证据。`,
            tags: "知识网络生成,AI复核未通过,不可采用,待补同类证据",
          },
        });
        invalidated.push({ id: existing.id, title: existing.title, reason });
      }
      skipped.push({ nodeTitle: node.title, reason });
      continue;
    }

    if (existing && hasExactTag(existing.tags, "用户确认")) {
      skipped.push({ nodeTitle: node.title, reason: "同名强证据链已经由用户确认，不自动覆盖。" });
      continue;
    }
    if (existing && hasExactTag(existing.tags, "AI复核未通过")) {
      skipped.push({ nodeTitle: node.title, reason: "同名强证据链已被真实 AI 判定为证据不一致；补充或重新归类证据后再重试。" });
      continue;
    }
    if (
      existing
      && hasExactTag(existing.tags, "AI跨文献综合")
      && hasExactTag(existing.tags, "逐条语义核验v2")
      && hasExactTag(existing.tags, "逐条解释v3")
    ) {
      skipped.push({ nodeTitle: node.title, reason: "新版真实 AI 综合已通过逐条语义核验，正在等待用户核对原文并确认。" });
      continue;
    }
    attempted += 1;
    const synthesis = await synthesizeStrongClaim(node, evidence);
    if (!synthesis.ok) {
      if (existing) {
        await prisma.claim.update({
          where: { id: existing.id },
          data: {
            statement: `暂不能形成“${node.title}”的稳定跨文献判断。`,
            explanation: `真实 AI 复核未通过：${synthesis.reason}\n原文证据仍予保留，但在重新归类并补足同一研究对象、机制或方法的交叉证据前，不进入正式综述。`,
            tags: "知识网络生成,AI复核未通过,不可采用,待补同类证据",
          },
        });
        invalidated.push({ id: existing.id, title: existing.title, reason: synthesis.reason });
      }
      skipped.push({ nodeTitle: node.title, reason: synthesis.reason });
      continue;
    }
    const supportedEvidence = selectReferencedEvidence(evidence, synthesis.evidenceReferences);
    if (existing) {
      const updated = await replaceNodeClaimEvidence({ existingId: existing.id, node, evidence: supportedEvidence, synthesis, userId, workspaceId });
      refined.push({ id: updated.id, title: updated.title, evidenceCount: supportedEvidence.length, paperCount: new Set(supportedEvidence.map((item) => canonicalPaperKey(item.paper))).size });
      continue;
    }

    const claim = await prisma.claim.create({
      data: {
        userId,
        workspaceId,
        title,
        topic: node.title,
        statement: synthesis.judgement,
        explanation: buildClaimExplanation(node, supportedEvidence, new Set(supportedEvidence.map((item) => canonicalPaperKey(item.paper))).size, synthesis),
        applicableSection: node.writingUse || writingUseForNode(node),
        tags: `知识网络生成,AI跨文献综合,逐条语义核验v2,逐条解释v3,强证据链,待用户确认,需核页码,${synthesis.provider}`,
        evidenceLinks: {
          create: supportedEvidence.map((item) => ({
            paperId: item.paper.id,
            excerptId: item.id,
            originalText: item.content,
            chineseExplanation: buildEvidenceExplanation(node, item, synthesis.judgement),
            paperPosition: node.writingUse || writingUseForNode(node),
            relevanceNote: `由知识网络节点“${node.title}”生成；正式写作前请核对原文页码、语境和引用格式。`,
          })),
        },
      },
    });

    await prisma.evidence.createMany({
      data: supportedEvidence.map((item) => ({
        claimId: claim.id,
        paperId: item.paper.id,
        excerptId: item.id,
        userId,
        workspaceId,
        originalText: item.content,
        explanationZh: buildEvidenceExplanation(node, item, synthesis.judgement),
        pageNumber: item.pageNumber ?? null,
        writingUse: node.writingUse || writingUseForNode(node),
        credibilityNote: "由已完成知识网络节点自动整理；正式写作前仍需核对原文页码和上下文。",
        tags: "知识网络生成,强证据链,逐条语义核验v2,逐条解释v3,需核页码",
        relationToTopic: synthesis.judgement,
      })),
    });

    created.push({
      id: claim.id,
      title: claim.title,
      evidenceCount: supportedEvidence.length,
      paperCount: new Set(supportedEvidence.map((item) => canonicalPaperKey(item.paper))).size,
    });
  }

  const claimClusters = await loadConfirmedClaimClusters(userId);
  for (const cluster of claimClusters) {
    if (attempted >= limit) break;
    const existing = await prisma.claim.findFirst({ where: { userId, title: cluster.title } });
    if (existing && hasExactTag(existing.tags, "用户确认")) {
      skipped.push({ nodeTitle: cluster.title, reason: "同名跨文献判断已由用户确认，不自动覆盖。" });
      continue;
    }
    if (existing && hasExactTag(existing.tags, "逐条语义核验v2") && hasExactTag(existing.tags, "逐条解释v3")) {
      skipped.push({ nodeTitle: cluster.title, reason: "同名跨文献判断已通过新版逐条语义核验，等待用户复核。" });
      continue;
    }
    attempted += 1;
    const synthesis = await synthesizeEvidenceBundle(cluster.topic, `观点聚类：${cluster.focus}`, cluster.evidence);
    if (!synthesis.ok) {
      skipped.push({ nodeTitle: cluster.title, reason: synthesis.reason });
      continue;
    }
    const supportedEvidence = selectReferencedEvidence(cluster.evidence, synthesis.evidenceReferences);
    if (existing) {
      const updated = await replaceClusterClaimEvidence({ existingId: existing.id, cluster, evidence: supportedEvidence, synthesis, userId, workspaceId });
      refined.push({ id: updated.id, title: updated.title, evidenceCount: supportedEvidence.length, paperCount: supportedEvidence.length });
      continue;
    }
    const claim = await prisma.claim.create({
      data: {
        userId,
        workspaceId,
        title: cluster.title,
        topic: cluster.topic,
        statement: synthesis.judgement,
        explanation: [
          synthesis.comparison,
          `证据边界：${synthesis.boundary}`,
          `来源范围：${supportedEvidence.length} 篇去重后的文献、${supportedEvidence.length} 条逐条语义核验原文；模型实际引用证据编号 ${synthesis.evidenceReferences.join("、")}。`,
          `生成方式：${synthesis.provider} 只比较下方原文证据。正式写作前仍需核对页码、研究对象和识别边界。`,
        ].join("\n"),
        applicableSection: "文献综述",
        tags: `观点聚类生成,AI跨文献综合,逐条语义核验v2,逐条解释v3,强证据链,待用户确认,需核页码,${synthesis.provider}`,
        evidenceLinks: {
          create: supportedEvidence.map((item, index) => ({
            paperId: item.paper.id,
            excerptId: item.id.startsWith("excerpt:") ? item.id.slice(8) : null,
            originalText: item.content,
            chineseExplanation: buildClusterEvidenceExplanation(cluster, item, index, supportedEvidence.length),
            paperPosition: "文献综述",
            relevanceNote: `由已确认单篇观点按“${cluster.focus}”聚类，并经真实 AI 跨文献复核；仍需人工核对。`,
          })),
        },
      },
    });
    await prisma.evidence.createMany({
      data: supportedEvidence.map((item, index) => ({
        claimId: claim.id,
        paperId: item.paper.id,
        excerptId: item.id.startsWith("excerpt:") ? item.id.slice(8) : null,
        userId,
        workspaceId,
        originalText: item.content,
        explanationZh: buildClusterEvidenceExplanation(cluster, item, index, supportedEvidence.length),
        pageNumber: item.pageNumber ?? null,
        writingUse: "文献综述",
        credibilityNote: "由已确认单篇观点聚类并经真实 AI 跨文献复核；正式写作前仍需核对原文语境。",
        tags: "观点聚类生成,AI跨文献综合,逐条语义核验v2,逐条解释v3,需核页码",
        relationToTopic: synthesis.judgement,
      })),
    });
    created.push({ id: claim.id, title: claim.title, evidenceCount: supportedEvidence.length, paperCount: supportedEvidence.length });
  }

  return NextResponse.json({
    created,
    refined,
    invalidated,
    skipped: skipped.slice(0, 30),
    diagnostics: {
      attempted,
      knowledgeNodeCandidates: nodes.length,
      confirmedClaimClusterCandidates: claimClusters.map((cluster) => ({ title: cluster.title, paperCount: cluster.evidence.length })),
    },
    message: created.length || refined.length || invalidated.length
      ? `已生成 ${created.length} 条、重做 ${refined.length} 条跨文献强证据链，并将 ${invalidated.length} 条证据不一致的旧强链降级。通过项仍需逐条核对原文页码后再确认。`
      : "没有生成新的强证据链：可能缺少三篇以上原文证据、真实 AI 未形成稳定综合，或同名链已由用户确认。",
  });
}

async function loadCandidateNodes(userId: string) {
  return prisma.knowledgeNode.findMany({
    where: {
      userId,
      confirmedByUser: true,
      OR: [{ status: "completed" }, { paperCount: { gte: 8 }, evidenceCount: { gte: 5 } }],
    },
    include: {
      excerpts: {
        include: {
          excerpt: {
            include: {
              paper: {
                select: {
                  id: true,
                  title: true,
                  journal: true,
                  year: true,
                  doi: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: [{ status: "asc" }, { paperCount: "desc" }, { evidenceCount: "desc" }],
    take: 40,
  });
}

async function loadConfirmedClaimClusters(userId: string): Promise<ClaimCluster[]> {
  const claims = await prisma.claim.findMany({
    where: { userId, evidenceLinks: { some: {} } },
    select: {
      id: true,
      title: true,
      topic: true,
      statement: true,
      explanation: true,
      tags: true,
      evidenceLinks: {
        select: {
          id: true,
          originalText: true,
          relevanceNote: true,
          excerpt: { select: { id: true, pageNumber: true } },
          paper: { select: { id: true, title: true, journal: true, year: true, doi: true } },
        },
      },
    },
  });
  const groups = new Map<string, { topic: string; focus: string; evidence: SynthesisEvidence[] }>();

  for (const claim of claims) {
    if (!hasExactTag(claim.tags, "用户确认")) continue;
    if (hasAnyExactTag(claim.tags, ["不可采用", "AI复核未通过", "证据无法定位", "AI跨文献综合"])) continue;
    const focus = claimFocus(`${claim.title} ${claim.statement} ${claim.explanation || ""}`);
    if (!focus) continue;
    const topic = cleanClusterTopic(claim.topic);
    if (!topic) continue;
    const key = `${topic}:${focus}`;
    const group = groups.get(key) || { topic, focus, evidence: [] };
    for (const link of claim.evidenceLinks) {
      if (/不可采用|原文无法定位/.test(link.relevanceNote || "")) continue;
      if (!isUsefulEvidenceText(link.originalText, link.paper.title)) continue;
      group.evidence.push({
        id: link.excerpt?.id ? `excerpt:${link.excerpt.id}` : `link:${link.id}`,
        content: clean(link.originalText),
        pageNumber: link.excerpt?.pageNumber || null,
        paper: link.paper,
      });
    }
    groups.set(key, group);
  }

  return Array.from(groups.entries())
    .map(([key, group]) => {
      const byPaper = new Map<string, SynthesisEvidence>();
      for (const item of group.evidence) {
        const paperKey = canonicalPaperKey(item.paper);
        const previous = byPaper.get(paperKey);
        if (!previous || evidenceScore(item.content) + Number(Boolean(item.pageNumber)) > evidenceScore(previous.content) + Number(Boolean(previous.pageNumber))) {
          byPaper.set(paperKey, item);
        }
      }
      const evidence = Array.from(byPaper.values())
        .filter((item) => evidenceFitsSynthesisContext(item.content, `${group.topic} ${focusLabel(group.focus)}`))
        .sort((left, right) => evidenceScore(right.content) - evidenceScore(left.content))
        .slice(0, 6);
      return { key, topic: group.topic, focus: focusLabel(group.focus), title: `${group.topic}：${focusLabel(group.focus)}的跨文献综合`, evidence };
    })
    .filter((group) => group.evidence.length >= 3)
    .sort((left, right) => right.evidence.length - left.evidence.length)
    .slice(0, 10);
}

function claimFocus(value: string) {
  const text = clean(value);
  if (/交易成本|外包成本|搜寻成本|信息成本/.test(text)) return "transaction_cost";
  if (/小农户.{0,18}现代农业|现代农业.{0,18}小农户|生产托管/.test(text)) return "smallholder_integration";
  if (/数字鸿沟|收入差距|不平等|城乡差距|群体差异/.test(text)) return "digital_divide";
  if (/农民增收|农户收入|居民收入|收入增长|收入质量/.test(text)) return "income_effect";
  if (/技术效率|生产效率|全要素生产率|高质量发展/.test(text)) return "productivity";
  if (/空间溢出|空间集聚|辐射带动/.test(text)) return "spatial_spillover";
  if (/供需失衡|供需匹配|需求优先|服务需求|供给结构/.test(text)) return "supply_demand";
  if (/制度不足|政策支持|现实梗阻|制约因素|实践误区|治理困境/.test(text)) return "institutional_constraints";
  if (/理论内涵|概念界定|核心要义|逻辑框架/.test(text)) return "conceptual_framework";
  return "";
}

function focusLabel(value: string) {
  const labels: Record<string, string> = {
    transaction_cost: "交易成本机制",
    smallholder_integration: "小农户衔接现代农业",
    digital_divide: "数字鸿沟与分配差异",
    income_effect: "收入效应",
    productivity: "生产率与高质量发展效应",
    spatial_spillover: "空间溢出效应",
    supply_demand: "服务供需匹配",
    institutional_constraints: "制度与治理约束",
    conceptual_framework: "概念与理论框架",
  };
  return labels[value] || value;
}

function cleanClusterTopic(value: string) {
  const topic = clean(value).replace(/^(未命名主题|待确认主题|待整理主题)$/i, "");
  return topic.length >= 2 && topic.length <= 40 ? topic : "";
}

function selectNodeEvidence(node: NodeWithEvidence) {
  const seenPapers = new Set<string>();
  const selected: NodeEvidence[] = [];
  const candidates = node.excerpts
    .map((item) => item.excerpt)
    .filter((excerpt) => isUsefulEvidenceText(excerpt.content, excerpt.paper.title))
    .filter((excerpt) => evidenceFitsSynthesisContext(excerpt.content, node.title))
    .sort((left, right) => evidenceScore(right.content) - evidenceScore(left.content));

  for (const excerpt of candidates) {
    if (selected.length >= 5) break;
    const paperKey = canonicalPaperKey(excerpt.paper);
    if (seenPapers.has(paperKey)) continue;
    seenPapers.add(paperKey);
    selected.push(excerpt);
  }
  return selected;
}

function buildClaimTitle(node: NodeWithEvidence) {
  if (node.type === "theory") return `${node.title}在相关研究中的解释作用`;
  if (node.type === "method") return `${node.title}在相关文献中的方法证据`;
  if (node.type === "variable") return `${node.title}的指标作用与证据边界`;
  return `${node.title}的文献共识与证据边界`;
}

function buildClaimExplanation(
  node: NodeWithEvidence,
  evidence: NodeEvidence[],
  paperCount: number,
  synthesis: { comparison: string; boundary: string; provider: string; evidenceReferences: number[] },
) {
  return [
    synthesis.comparison,
    `证据边界：${synthesis.boundary}`,
    `来源范围：${paperCount} 篇文献、${evidence.length} 条原文证据；模型实际引用证据编号 ${synthesis.evidenceReferences.join("、")}。`,
    `生成方式：${synthesis.provider} 仅基于下方原文做跨文献比较。正式写作前仍需逐条核对页码、研究设计和因果边界。`,
  ].join("\n");
}

function selectReferencedEvidence<T>(evidence: T[], references: number[]) {
  return references.map((reference) => evidence[reference - 1]).filter((item): item is T => Boolean(item));
}

async function replaceNodeClaimEvidence(input: {
  existingId: string;
  node: NodeWithEvidence;
  evidence: NodeEvidence[];
  synthesis: { judgement: string; comparison: string; boundary: string; provider: string; evidenceReferences: number[] };
  userId: string;
  workspaceId: string | null;
}) {
  const paperCount = new Set(input.evidence.map((item) => canonicalPaperKey(item.paper))).size;
  const writingUse = input.node.writingUse || writingUseForNode(input.node);
  return prisma.$transaction(async (tx) => {
    await tx.evidence.deleteMany({ where: { claimId: input.existingId } });
    await tx.evidenceLink.deleteMany({ where: { claimId: input.existingId } });
    const updated = await tx.claim.update({
      where: { id: input.existingId },
      data: {
        statement: input.synthesis.judgement,
        explanation: buildClaimExplanation(input.node, input.evidence, paperCount, input.synthesis),
        applicableSection: writingUse,
        tags: `知识网络生成,AI跨文献综合,逐条语义核验v2,逐条解释v3,强证据链,待用户确认,需核页码,${input.synthesis.provider}`,
        evidenceLinks: {
          create: input.evidence.map((item) => ({
            paperId: item.paper.id,
            excerptId: item.id,
            originalText: item.content,
            chineseExplanation: buildEvidenceExplanation(input.node, item, input.synthesis.judgement),
            paperPosition: writingUse,
            relevanceNote: `已通过研究对象与判断维度核验；由知识网络节点“${input.node.title}”生成，仍需人工核对原文页码和语境。`,
          })),
        },
      },
    });
    await tx.evidence.createMany({
      data: input.evidence.map((item) => ({
        claimId: input.existingId,
        paperId: item.paper.id,
        excerptId: item.id,
        userId: input.userId,
        workspaceId: input.workspaceId,
        originalText: item.content,
        explanationZh: buildEvidenceExplanation(input.node, item, input.synthesis.judgement),
        pageNumber: item.pageNumber ?? null,
        writingUse,
        credibilityNote: "已通过逐条语义一致性检查；正式写作前仍需核对原文页码和上下文。",
        tags: "知识网络生成,强证据链,逐条语义核验v2,逐条解释v3,需核页码",
        relationToTopic: input.synthesis.judgement,
      })),
    });
    return updated;
  });
}

async function replaceClusterClaimEvidence(input: {
  existingId: string;
  cluster: ClaimCluster;
  evidence: SynthesisEvidence[];
  synthesis: { judgement: string; comparison: string; boundary: string; provider: string; evidenceReferences: number[] };
  userId: string;
  workspaceId: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    await tx.evidence.deleteMany({ where: { claimId: input.existingId } });
    await tx.evidenceLink.deleteMany({ where: { claimId: input.existingId } });
    const explanation = [
      input.synthesis.comparison,
      `证据边界：${input.synthesis.boundary}`,
      `来源范围：${input.evidence.length} 篇去重后的文献、${input.evidence.length} 条逐条语义核验原文；模型实际引用证据编号 ${input.synthesis.evidenceReferences.join("、")}。`,
      `生成方式：${input.synthesis.provider} 只比较下方原文证据。正式写作前仍需核对页码、研究对象和识别边界。`,
    ].join("\n");
    const updated = await tx.claim.update({
      where: { id: input.existingId },
      data: {
        statement: input.synthesis.judgement,
        explanation,
        applicableSection: "文献综述",
        tags: `观点聚类生成,AI跨文献综合,逐条语义核验v2,逐条解释v3,强证据链,待用户确认,需核页码,${input.synthesis.provider}`,
        evidenceLinks: {
          create: input.evidence.map((item, index) => ({
            paperId: item.paper.id,
            excerptId: item.id.startsWith("excerpt:") ? item.id.slice(8) : null,
            originalText: item.content,
            chineseExplanation: buildClusterEvidenceExplanation(input.cluster, item, index, input.evidence.length),
            paperPosition: "文献综述",
            relevanceNote: `由已确认单篇观点按“${input.cluster.focus}”聚类，并通过新版逐条语义核验；仍需人工确认。`,
          })),
        },
      },
    });
    await tx.evidence.createMany({
      data: input.evidence.map((item, index) => ({
        claimId: input.existingId,
        paperId: item.paper.id,
        excerptId: item.id.startsWith("excerpt:") ? item.id.slice(8) : null,
        userId: input.userId,
        workspaceId: input.workspaceId,
        originalText: item.content,
        explanationZh: buildClusterEvidenceExplanation(input.cluster, item, index, input.evidence.length),
        pageNumber: item.pageNumber ?? null,
        writingUse: "文献综述",
        credibilityNote: "已通过逐条语义一致性检查；正式写作前仍需核对原文语境。",
        tags: "观点聚类生成,AI跨文献综合,逐条语义核验v2,逐条解释v3,需核页码",
        relationToTopic: input.synthesis.judgement,
      })),
    });
    return updated;
  });
}

function buildEvidenceExplanation(node: NodeWithEvidence, evidence: NodeEvidence, judgement = "") {
  const page = evidence.pageNumber ? `第 ${evidence.pageNumber} 页` : "页码待核对";
  const role = evidenceRole(evidence.content);
  const judgementHint = judgement ? `它对应 AI 判断中的“${clean(judgement).slice(0, 72)}${clean(judgement).length > 72 ? "…" : ""}”。` : "";
  return `该原文句来自《${evidence.paper.title}》（${evidence.paper.year || "年份待补"}，${page}），直接提供${role}。${judgementHint}它只支撑原文明确讨论的对象、机制或效应，不代表未观察到的研究范围。`;
}

function buildClusterEvidenceExplanation(cluster: ClaimCluster, evidence: SynthesisEvidence, index: number, total: number) {
  const text = clean(evidence.content);
  let finding = evidenceRole(text);
  if (/交易成本/.test(text) && /补贴|市场竞争|需求结构|供给结构|市场转型/.test(text)) {
    finding = "外包交易成本与补贴、市场竞争共同推动服务供需结构和市场转型";
  } else if (/交易成本/.test(text) && /制度环境|制度安排|多主体|生态系统|制度冲突/.test(text)) {
    finding = "高交易成本与多主体制度冲突有关，制度环境和制度安排需要协同改进";
  } else if (/交易成本/.test(text) && /垂直协作|服务质量|服务成本|土地生产率/.test(text)) {
    finding = "垂直协作可通过降低外包交易成本改善服务质量、服务成本和土地生产率";
  } else if (/数字/.test(text) && /收入|增收/.test(text) && /不平等|鸿沟|差异/.test(text)) {
    finding = "数字能力具有增收潜力，但数字不平等会形成普惠边界";
  }
  const page = evidence.pageNumber ? `第 ${evidence.pageNumber} 页` : "页码待核";
  return `证据 ${index + 1}/${total} 来自《${evidence.paper.title}》（${evidence.paper.year || "年份待补"}，${page}）。它表明：${finding}；在“${cluster.focus}”综合中承担独立支撑或边界比较作用。`;
}

function evidenceRole(value: string) {
  const text = clean(value);
  if (/生产率|技术效率|生产效率|全要素生产率/.test(text)) return "生产率或技术效率方向的结果证据";
  if (/农民增收|农户收入|收入质量|收入增长/.test(text)) return "收入效应方向的结果证据";
  if (/交易成本|搜寻成本|信息成本|外包成本/.test(text)) return "交易成本机制证据";
  if (/供给模式|服务模式|供需匹配|价值共创|标准化|定制化|协同化/.test(text)) return "服务供给模式与组织机制证据";
  if (/风险偏好|农业保险|共担风险|不确定性/.test(text)) return "风险与行为边界证据";
  if (/绿色|韧性|气候|碳排放/.test(text)) return "绿色转型或韧性机制证据";
  if (/数字|智慧农业|数智化/.test(text)) return "数字化机制或应用边界证据";
  return `与“${nodeSafeLabel(text)}”相关的具体原文判断`;
}

function nodeSafeLabel(value: string) {
  const matched = clean(value).match(/[\u4e00-\u9fa5]{2,12}/)?.[0];
  return matched || "当前主题";
}

function writingUseForNode(node: NodeWithEvidence) {
  if (node.type === "theory") return "理论基础/机制分析";
  if (node.type === "method") return "方法比较/识别策略";
  if (node.type === "variable") return "变量设计/指标体系";
  if (node.type === "gap") return "研究空白/未来方向";
  return "文献综述";
}

function isUsefulEvidenceText(text?: string | null, paperTitle?: string | null) {
  const value = clean(text);
  if (value.length < 28 || value.length > 260) return false;
  if (/作者简介|基金项目|参考文献|DOI|journal homepage|Study\s*&\s*Exploration|E-GOVERNMENT|北京工商大学/i.test(value)) return false;
  if (/^图\d|^表\d|^\d+(\.\d+)?$|[,，;；:]$/.test(value)) return false;
  if (/革虽然|推”比例|农业大的闭环|各领与|无法达到其应有效果/.test(value.replace(/\s+/g, ""))) return false;
  if (paperTitle && clean(paperTitle).includes(value.slice(0, 28))) return false;
  return /研究|表明|发现|影响|促进|提高|降低|机制|路径|问题|发展|农民|农业|乡村|数字|服务|find|show|suggest|effect|impact|increase|decrease|promote|improve/i.test(value);
}

function evidenceScore(text: string) {
  let score = 0;
  if (/研究表明|结果表明|研究发现|显示|指出|认为|find|show|suggest/i.test(text)) score += 4;
  if (/机制|路径|影响|促进|提高|降低|制约|不平等|效率|收入|服务/.test(text)) score += 3;
  if (/[。.!?]$/.test(text)) score += 1;
  return score + Math.min(clean(text).length / 80, 3);
}

async function synthesizeStrongClaim(node: NodeWithEvidence, evidence: NodeEvidence[]) {
  return synthesizeEvidenceBundle(node.title, node.type, evidence);
}

async function synthesizeEvidenceBundle(contextTitle: string, contextType: string, evidence: SynthesisEvidence[]) {
  const evidenceBundle = evidence
    .map((item, index) => {
      const page = item.pageNumber ? `第${item.pageNumber}页` : "页码待核";
      return `[证据${index + 1}] 文献《${item.paper.title}》(${item.paper.year || "年份待补"}, ${page})\n${clean(item.content)}`;
    })
    .join("\n\n");
  const result = await runAiJson<StrongClaimSynthesis>({
    task: "cross-paper-evidence-synthesis",
    system: "你是严格的中文学术综述编辑。只能依据提供的原文证据作判断，不得补写未出现的事实、数值、方法、因果关系、作者、期刊或文献。输出 JSON。",
    prompt: [
      `请围绕“${contextTitle}”（类型：${contextType}）比较以下跨文献证据。`,
      "不要逐句复述，不要写‘已有多篇文献支持’之类空话。先判断这些证据是否足以形成一个可复核的学术综合；若不足，usable=false 并说明原因。",
      "证据可以是定量实证、定性案例或理论分析。定性/理论材料不要求必须出现数值：只要至少三篇不同文献明确讨论同一机制、概念或约束，就可以形成‘理论或案例层面的综合判断’，但必须在 boundary 中说明不能据此推断平均因果效应或效应量。只有当你要判断影响大小、显著性或因果效应时，才要求可比的样本、方法和数值。",
      "若足够，输出：usable=true；judgement=一条包含研究对象、方向或机制边界的中文学术判断（30-180字）；comparison=明确写出证据之间的共识与差异（80-320字）；boundary=说明方法、样本、语境或因果解释限制（30-180字）；evidenceReferences=实际使用的证据编号数组，至少3个。",
      "所有数字必须来自原文。不得把政策口号、背景句或单篇结论包装成跨文献共识。",
      evidenceBundle,
    ].join("\n\n"),
    temperature: 0.1,
    maxTokens: 1200,
    timeoutMs: 60_000,
  });
  if (!result.ok) return { ok: false as const, reason: `真实 AI 综合失败：${result.error}` };
  const data = result.data;
  if (!data?.usable) return { ok: false as const, reason: clean(data?.reason) || "证据不足以形成稳定的跨文献判断。" };
  const judgement = clean(data.judgement);
  const comparison = clean(data.comparison);
  const boundary = clean(data.boundary);
  const evidenceReferences = Array.from(new Set((data.evidenceReferences || []).map(Number).filter((value) => Number.isInteger(value) && value >= 1 && value <= evidence.length)));
  const validationReason = validateStrongSynthesis({ judgement, comparison, boundary, evidenceReferences }, contextTitle, evidence);
  if (validationReason) return { ok: false as const, reason: validationReason };
  const semanticSupport = evaluateSynthesisEvidenceSupport({
    judgement,
    contextTitle,
    evidence,
    references: evidenceReferences,
    minimumReferences: 3,
  });
  if (!semanticSupport.ok) return { ok: false as const, reason: semanticSupport.reason };
  if (semanticSupport.rejectedReferences.length) {
    return {
      ok: false as const,
      reason: `AI 引用的证据 ${semanticSupport.rejectedReferences.join("、")} 与学术判断的研究对象或作用维度不一致，已拒绝写入强证据链。`,
    };
  }
  return {
    ok: true as const,
    judgement,
    comparison,
    boundary,
    evidenceReferences: semanticSupport.supportedReferences,
    provider: `${result.provider}:${result.model}`,
  };
}

function validateStrongSynthesis(
  synthesis: { judgement: string; comparison: string; boundary: string; evidenceReferences: number[] },
  contextTitle: string,
  evidence: SynthesisEvidence[],
) {
  if (synthesis.judgement.length < 24 || synthesis.judgement.length > 220) return "AI 判断长度不合格，未写入证据链。";
  if (synthesis.comparison.length < 60 || synthesis.boundary.length < 20) return "AI 没有充分区分共识、差异和证据边界。";
  if (synthesis.evidenceReferences.length < 3) return "AI 没有实际引用至少三条原文证据。";
  if (/已有多篇文献(?:支持|提供)|当前证据来自|根据提供的证据|作为AI|无法判断/.test(synthesis.judgement)) return "AI 仍在输出模板话，而不是学术判断。";
  const sourceText = evidence.map((item) => clean(item.content)).join(" ");
  const unsupportedNumbers = (synthesis.judgement.match(/\d+(?:\.\d+)?%?/g) || []).filter((value) => !sourceText.includes(value));
  if (unsupportedNumbers.length) return `AI 判断出现原文没有的数字：${unsupportedNumbers.join("、")}。`;
  const topicTokens = topicKeywords(contextTitle);
  const combined = `${synthesis.judgement} ${synthesis.comparison}`;
  if (topicTokens.length && !topicTokens.some((token) => combined.includes(token))) return "AI 综合与当前知识节点缺少明确语义关联。";
  return "";
}

function topicKeywords(title: string) {
  const cleaned = clean(title).replace(/理论|机制|方法|模型|体系|研究|发展|影响|作用/g, " ");
  return cleaned.split(/[\s、，,;；/]+/).map((item) => item.trim()).filter((item) => item.length >= 2).slice(0, 6);
}

function clean(value?: string | null) {
  return String(value || "").replace(/\s+/g, " ").trim();
}
