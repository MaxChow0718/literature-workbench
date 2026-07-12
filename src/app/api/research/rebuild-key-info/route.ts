import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { aiService } from "@/lib/ai-service";
import { prisma } from "@/lib/prisma";
import { assessTextQuality, cleanExtractedText, safeCleanValue } from "@/lib/text-quality";

export const runtime = "nodejs";

type RebuildResult = {
  paperId: string;
  title: string;
  status: "rebuilt" | "skipped";
  reason: string;
  extractionId?: string;
};

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json().catch(() => ({}));
  const requestedIds = Array.isArray(body.paperIds) ? body.paperIds.filter((id: unknown) => typeof id === "string" && id.trim()) : [];
  const limit = Math.max(1, Math.min(Number(body.limit || 8), 12));
  const offset = Math.max(0, Number(body.offset || 0));
  const clearOld = body.clearOld !== false;
  const includeWeakText = Boolean(body.includeWeakText);

  const papers = await prisma.paper.findMany({
    where: requestedIds.length ? { userId, id: { in: requestedIds } } : { userId },
    select: {
      id: true,
      workspaceId: true,
      title: true,
      abstract: true,
      keywords: true,
      extractedText: true,
      pdfText: true,
      updatedAt: true,
      keyInfoExtractions: {
        select: { id: true, status: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
    orderBy: [{ updatedAt: "desc" }],
    skip: requestedIds.length ? 0 : offset,
    take: requestedIds.length ? Math.min(requestedIds.length, limit) : limit,
  });

  const results: RebuildResult[] = [];

  for (const paper of papers) {
    const sourceText = buildRebuildSourceText([paper.title, paper.abstract, paper.keywords, paper.extractedText || paper.pdfText].filter(Boolean).join("\n\n"));
    const quality = assessTextQuality(sourceText);
    if (!quality.usable && !includeWeakText) {
      results.push({
        paperId: paper.id,
        title: paper.title,
        status: "skipped",
        reason: `正文质量不足，未重建：${quality.reason}。请先 OCR 或补摘要。`,
      });
      continue;
    }

    if (clearOld) {
      await prisma.$transaction([
        prisma.keyInfoExtraction.updateMany({
          where: { userId, paperId: paper.id, status: "pending" },
          data: { status: "superseded" },
        }),
        prisma.aiSuggestion.updateMany({
          where: { userId, paperId: paper.id, type: "key_info_extraction", status: "pending" },
          data: { status: "superseded" },
        }),
      ]);
    }

    const keyInfo = await aiService.extractKeyInfoFromPaper({
      title: paper.title,
      keywords: paper.keywords || undefined,
      text: sourceText,
    });

    const resultJson = JSON.stringify({
      ...keyInfo,
      rebuildPolicy:
        "批量重建的 AI 精读草稿只作为候选。用户点击采用或保存检查前，不会写入正式文献字段、知识网络或综述矩阵。",
      sourcePolicy:
        "系统只基于用户已上传 PDF、摘要、关键词和合法开放元数据生成判断；没有原文证据的字段必须显示为候选或待补证据。",
      generatedBy: "batch_rebuild_key_info",
    });

    const extraction = await prisma.keyInfoExtraction.create({
      data: {
        userId,
        workspaceId: paper.workspaceId,
        paperId: paper.id,
        resultJson,
        status: "pending",
        aiGenerated: true,
      },
    });

    await prisma.aiSuggestion.create({
      data: {
        userId,
        workspaceId: paper.workspaceId,
        paperId: paper.id,
        type: "key_info_extraction",
        content: resultJson,
        reason: "批量重建生成的新精读候选。请进入文献详情页核对、采用、修改或标记需补证据。",
        sourceText: safeCleanValue(sourceText, "", 1400),
        status: "pending",
      },
    });

    results.push({
      paperId: paper.id,
      title: paper.title,
      status: "rebuilt",
      reason: keyInfo.reviewReminder || "已生成新的 AI 精读候选，等待人工确认。",
      extractionId: extraction.id,
    });
  }

  return NextResponse.json({
    processed: results.length,
    rebuilt: results.filter((item) => item.status === "rebuilt").length,
    skipped: results.filter((item) => item.status === "skipped").length,
    nextOffset: requestedIds.length ? null : offset + papers.length,
    results,
    reviewReminder:
      "建议按每批 8-12 篇重建。全库 90 多篇可以连续运行多批；系统会清掉旧 pending 草稿，但不会覆盖已确认字段和人工笔记。",
  });
}

function buildRebuildSourceText(raw: string) {
  const text = cleanExtractedText(raw).replace(/\s+/g, " ").trim();
  if (text.length <= 18_000) return text;
  const head = text.slice(0, 7600);
  const signal = text
    .split(/(?<=[。！？!?;；.])\s+/)
    .filter((sentence) => /(研究发现|结果表明|结论|方法|模型|变量|理论|创新|局限|不足|future|finding|result|method|model|variable|limitation|contribution)/i.test(sentence))
    .slice(0, 40)
    .join("\n");
  const tail = text.slice(-4200);
  return [head, signal, tail].filter(Boolean).join("\n\n---\n\n").slice(0, 18_000);
}
