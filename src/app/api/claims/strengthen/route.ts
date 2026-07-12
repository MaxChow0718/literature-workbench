import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { prisma } from "@/lib/prisma";

type NodeWithEvidence = Awaited<ReturnType<typeof loadCandidateNodes>>[number];
type NodeEvidence = NodeWithEvidence["excerpts"][number]["excerpt"];

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json().catch(() => ({}));
  const limit = Math.min(Math.max(Number(body.limit || 6), 1), 10);
  const nodes = await loadCandidateNodes(userId);
  const created: Array<{ id: string; title: string; evidenceCount: number; paperCount: number }> = [];
  const skipped: Array<{ nodeTitle: string; reason: string }> = [];

  for (const node of nodes) {
    if (created.length >= limit) break;
    const evidence = selectNodeEvidence(node);
    const paperCount = new Set(evidence.map((item) => item.paper.id)).size;
    if (evidence.length < 3 || paperCount < 3) {
      skipped.push({ nodeTitle: node.title, reason: "支撑文献或原文证据不足，暂不生成强证据链。" });
      continue;
    }

    const title = buildClaimTitle(node);
    const existing = await prisma.claim.findFirst({ where: { userId, title } });
    if (existing) {
      skipped.push({ nodeTitle: node.title, reason: "已存在同名强证据链。" });
      continue;
    }

    const claim = await prisma.claim.create({
      data: {
        userId,
        workspaceId,
        title,
        topic: node.title,
        statement: buildClaimStatement(node, evidence),
        explanation: buildClaimExplanation(node, evidence, paperCount),
        applicableSection: node.writingUse || writingUseForNode(node),
        tags: "知识网络生成,强证据链,需核页码",
        evidenceLinks: {
          create: evidence.map((item) => ({
            paperId: item.paper.id,
            excerptId: item.id,
            originalText: item.content,
            chineseExplanation: buildEvidenceExplanation(node, item),
            paperPosition: node.writingUse || writingUseForNode(node),
            relevanceNote: `由知识网络节点“${node.title}”生成；正式写作前请核对原文页码、语境和引用格式。`,
          })),
        },
      },
    });

    await prisma.evidence.createMany({
      data: evidence.map((item) => ({
        claimId: claim.id,
        paperId: item.paper.id,
        excerptId: item.id,
        userId,
        workspaceId,
        originalText: item.content,
        explanationZh: buildEvidenceExplanation(node, item),
        pageNumber: item.pageNumber ?? null,
        writingUse: node.writingUse || writingUseForNode(node),
        credibilityNote: "由已完成知识网络节点自动整理；正式写作前仍需核对原文页码和上下文。",
        tags: "知识网络生成,强证据链,需核页码",
        relationToTopic: buildClaimStatement(node, evidence),
      })),
    });

    created.push({ id: claim.id, title: claim.title, evidenceCount: evidence.length, paperCount });
  }

  return NextResponse.json({
    created,
    skipped: skipped.slice(0, 8),
    message: created.length
      ? `已从知识网络生成 ${created.length} 条强证据链。请逐条核对原文页码和语境。`
      : "没有生成新的强证据链：当前完成节点可能已经生成过，或缺少跨文献原文证据。",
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

function selectNodeEvidence(node: NodeWithEvidence) {
  const seenPapers = new Set<string>();
  const selected: NodeEvidence[] = [];
  const candidates = node.excerpts
    .map((item) => item.excerpt)
    .filter((excerpt) => isUsefulEvidenceText(excerpt.content, excerpt.paper.title))
    .sort((left, right) => evidenceScore(right.content) - evidenceScore(left.content));

  for (const excerpt of candidates) {
    if (selected.length >= 5) break;
    if (seenPapers.has(excerpt.paper.id) && selected.length < 3) continue;
    seenPapers.add(excerpt.paper.id);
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

function buildClaimStatement(node: NodeWithEvidence, evidence: NodeEvidence[]) {
  const papers = evidence.map((item) => item.paper.title).slice(0, 3).join("；");
  if (node.type === "theory") {
    return `围绕“${node.title}”，已有多篇文献将其作为解释框架或机制线索。当前证据来自：${papers}。`;
  }
  if (node.type === "method") {
    return `围绕“${node.title}”，已有多篇文献提供方法或识别证据。当前证据来自：${papers}。`;
  }
  return `围绕“${node.title}”，已有多篇文献提供相互支撑的原文证据，但正式写作时仍需区分事实描述、机制解释和因果识别边界。当前证据来自：${papers}。`;
}

function buildClaimExplanation(node: NodeWithEvidence, evidence: NodeEvidence[], paperCount: number) {
  return `这条强证据链由知识网络节点“${node.title}”自动整理，包含 ${paperCount} 篇支撑文献和 ${evidence.length} 条原文摘录。它适合作为“${node.writingUse || writingUseForNode(node)}”的候选综述主干；正式写作前仍需逐条核对页码、语境和引用格式。`;
}

function buildEvidenceExplanation(node: NodeWithEvidence, evidence: NodeEvidence) {
  const page = evidence.pageNumber ? `第 ${evidence.pageNumber} 页` : "页码待核对";
  return `该原文句来自《${evidence.paper.title}》（${evidence.paper.year || "年份待补"}，${page}），可用于支撑“${node.title}”相关判断。正式写作前请核对上下文，避免脱离作者原意。`;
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

function clean(value?: string | null) {
  return String(value || "").replace(/\s+/g, " ").trim();
}
