import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

type CleanupIssue = {
  type: "paper_field" | "tag" | "knowledge_node" | "ai_suggestion";
  id: string;
  label: string;
  reason: string;
  action: "clear_field" | "delete";
  field?: string;
};

const repairablePaperFields = [
  "researchArea",
  "researchMethod",
  "researchRegion",
  "researchTopic",
  "researchObject",
  "dataSources",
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

export async function GET() {
  return cleanup({ apply: false });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return cleanup({ apply: Boolean(body.apply) });
}

async function cleanup({ apply }: { apply: boolean }) {
  const userId = await getDefaultUserId();
  const [papers, tags, nodes, suggestions] = await Promise.all([
    prisma.paper.findMany({
      where: { userId },
      select: Object.fromEntries(["id", "title", ...repairablePaperFields].map((field) => [field, true])) as { id: true; title: true } & Record<(typeof repairablePaperFields)[number], true>,
    }),
    prisma.tag.findMany({ where: { userId }, select: { id: true, name: true } }),
    prisma.knowledgeNode.findMany({
      where: { userId },
      select: { id: true, title: true, description: true, userNote: true, aiSuggested: true, confirmedByUser: true, evidenceCount: true, paperCount: true },
    }),
    prisma.aiSuggestion.findMany({ where: { userId, status: "pending" }, select: { id: true, type: true, content: true, reason: true } }),
  ]);

  const issues: CleanupIssue[] = [];

  for (const paper of papers) {
    for (const field of repairablePaperFields) {
      const value = paper[field];
      if (looksLikeEncodedMojibake(value)) {
        issues.push({
          type: "paper_field",
          id: paper.id,
          label: `${paper.title || "未命名文献"} · ${field}`,
          reason: "该派生字段含明显编码乱码，继续保留会污染矩阵、知识网络和综述素材。",
          action: "clear_field",
          field,
        });
      }
    }
  }

  for (const tag of tags) {
    if (isBadShortLabel(tag.name)) {
      issues.push({
        type: "tag",
        id: tag.id,
        label: tag.name,
        reason: "标签像乱码、网址、DOI 或过长碎片，会影响筛选和归档。",
        action: "delete",
      });
    }
  }

  for (const node of nodes) {
    if (isBadKnowledgeNode(node)) {
      issues.push({
        type: "knowledge_node",
        id: node.id,
        label: node.title,
        reason: "未确认知识节点质量过低，像乱码、页眉、机构名、网址或整句碎片。",
        action: "delete",
      });
    }
  }

  for (const suggestion of suggestions) {
    if (looksLikeEncodedMojibake(suggestion.content) || looksLikeEncodedMojibake(suggestion.reason) || isMostlyGarbage(suggestion.content)) {
      issues.push({
        type: "ai_suggestion",
        id: suggestion.id,
        label: `${suggestion.type} · ${suggestion.content.slice(0, 48)}`,
        reason: "待确认 AI 建议含乱码或不可读内容，继续展示会干扰用户判断。",
        action: "delete",
      });
    }
  }

  if (apply && issues.length) {
    await prisma.$transaction(async (tx) => {
      const paperFieldIssues = issues.filter((issue) => issue.type === "paper_field" && issue.field);
      for (const issue of paperFieldIssues) {
        await tx.paper.update({ where: { id: issue.id }, data: { [issue.field as string]: null } });
      }

      const tagIds = issues.filter((issue) => issue.type === "tag").map((issue) => issue.id);
      if (tagIds.length) await tx.tag.deleteMany({ where: { id: { in: tagIds }, userId } });

      const nodeIds = issues.filter((issue) => issue.type === "knowledge_node").map((issue) => issue.id);
      if (nodeIds.length) await tx.knowledgeNode.deleteMany({ where: { id: { in: nodeIds }, userId, confirmedByUser: false } });

      const suggestionIds = issues.filter((issue) => issue.type === "ai_suggestion").map((issue) => issue.id);
      if (suggestionIds.length) await tx.aiSuggestion.deleteMany({ where: { id: { in: suggestionIds }, userId, status: "pending" } });
    });
  }

  return NextResponse.json({
    applied: apply,
    summary: summarizeIssues(issues),
    issues: issues.slice(0, 120),
    reviewReminder: apply
      ? "已清理明显低质的派生内容。正式题录未被自动删除；建议回到文献详情页重新生成 AI 建议。"
      : "这是预览结果。只有点击执行清理后，才会删除低质候选或清空可重新生成的派生字段。",
  });
}

function summarizeIssues(issues: CleanupIssue[]) {
  return {
    total: issues.length,
    paperFields: issues.filter((issue) => issue.type === "paper_field").length,
    tags: issues.filter((issue) => issue.type === "tag").length,
    knowledgeNodes: issues.filter((issue) => issue.type === "knowledge_node").length,
    aiSuggestions: issues.filter((issue) => issue.type === "ai_suggestion").length,
  };
}

function isBadKnowledgeNode(node: { title: string; description?: string | null; userNote?: string | null; aiSuggested?: boolean; confirmedByUser?: boolean; evidenceCount?: number; paperCount?: number }) {
  if (node.confirmedByUser) return false;
  const title = node.title || "";
  if (isBadShortLabel(title)) return true;
  if (looksLikeEncodedMojibake(node.description) || looksLikeEncodedMojibake(node.userNote)) return true;
  if (node.aiSuggested && !node.confirmedByUser && Number(node.evidenceCount || 0) === 0 && Number(node.paperCount || 0) === 0 && title.length > 28) return true;
  return false;
}

function isBadShortLabel(value?: string | null) {
  const text = String(value || "").trim();
  if (!text) return true;
  if (looksLikeEncodedMojibake(text)) return true;
  if (/https?:\/\/|www\.|doi[:：]?|10\.\d{4,9}\//i.test(text)) return true;
  if (text.length > 64 && !/[；;、]/.test(text)) return true;
  if (/^\d+[\d\s.,:%~/\\-]+$/.test(text)) return true;
  if (/^(未识别|待识别|unknown|untitled)$/i.test(text)) return true;
  return false;
}

function isMostlyGarbage(value?: string | null) {
  const text = String(value || "").replace(/\s+/g, "");
  if (!text) return true;
  const visible = text.length;
  const digits = (text.match(/\d/g) || []).length;
  const letters = (text.match(/[A-Za-z\u4e00-\u9fff]/g) || []).length;
  return visible > 30 && digits / visible > 0.45 && letters / visible < 0.35;
}

function looksLikeEncodedMojibake(value?: string | null) {
  const text = String(value || "").trim();
  if (!text) return false;
  const compact = text.replace(/\s+/g, "");
  const cjk = (compact.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin1Hits = (compact.match(/[ÃÂÄÅÆÇÈÉãäåæçèé]/g) || []).length;
  const classicHits = (compact.match(/�|锟|閿|鐎|闂|濞|绗|脙|脗|鈥|鈧|â€|ã|ï¼|å\u0085|å\u008f|||||||||||||||/g) || []).length;
  const hits = latin1Hits + classicHits * 2;
  if (hits < 3) return false;
  return cjk < hits * 1.5 || hits / Math.max(compact.length, 1) > 0.035;
}
