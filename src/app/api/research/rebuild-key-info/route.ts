import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { resolveBackgroundTask, updateBackgroundTask } from "@/lib/background-tasks";
import { prisma } from "@/lib/prisma";
import { assessTextQuality, cleanExtractedText } from "@/lib/text-quality";
import { regenerateGroundedKeyInfo } from "@/lib/grounded-key-info-client";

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
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json().catch(() => ({}));
  const requestedIds = Array.isArray(body.paperIds) ? body.paperIds.filter((id: unknown) => typeof id === "string" && id.trim()) : [];
  const limit = Math.max(1, Math.min(Number(body.limit || 8), 12));
  const offset = Math.max(0, Number(body.offset || 0));
  const includeWeakText = Boolean(body.includeWeakText);
  const resultUrl = normalizeLocalResultUrl(body.resultUrl, "/health");
  const backgroundTask = await resolveBackgroundTask(request, {
    userId,
    workspaceId,
    kind: "ai_analysis",
    title: `重建 ${requestedIds.length || limit} 篇 AI 精读候选`,
    totalItems: requestedIds.length || limit,
    resultUrl,
  });

  try {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "running",
      stage: "metadata",
      message: "正在读取正文质量和已有精读版本。",
    });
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
    const totalItems = Math.max(1, papers.length);

    for (const [index, paper] of papers.entries()) {
      await updateBackgroundTask(backgroundTask.id, userId, {
        status: "running",
        stage: "ai_analysis",
        processedItems: index,
        totalItems,
        paperId: paper.id,
        resultUrl: `/papers/${paper.id}#key-info-review`,
        message: `${index + 1}/${papers.length} · 正在精读《${paper.title}》。`,
      });
      const sourceText = buildRebuildSourceText([paper.title, paper.abstract, paper.keywords, paper.extractedText || paper.pdfText].filter(Boolean).join("\n\n"));
      const quality = assessTextQuality(sourceText);
      if (!quality.usable && !includeWeakText) {
        results.push({
          paperId: paper.id,
          title: paper.title,
          status: "skipped",
          reason: `正文质量不足，未重建：${quality.reason}。请先 OCR 或补摘要。`,
        });
        await updateBackgroundTask(backgroundTask.id, userId, {
          status: "running",
          stage: "ai_analysis",
          processedItems: index + 1,
          totalItems,
          message: `${index + 1}/${papers.length} · 《${paper.title}》正文不足，已跳过并保留原数据。`,
        });
        continue;
      }

      // Reuse the single-paper production pipeline so batch and manual rebuilds
      // share the same field normalization, grounding and not-applicable rules.
      const keyInfoPayload = await regenerateGroundedKeyInfo(request, paper.id);
      const keyInfo = keyInfoPayload.keyInfo || {};
      const extraction = keyInfoPayload.extraction;

      results.push({
        paperId: paper.id,
        title: paper.title,
        status: "rebuilt",
        reason: keyInfo.reviewReminder || keyInfoPayload.reviewReminder || "已生成新的 AI 精读候选，等待人工确认。",
        extractionId: extraction?.id,
      });
      await updateBackgroundTask(backgroundTask.id, userId, {
        status: "running",
        stage: "verifying",
        processedItems: index + 1,
        totalItems,
        paperId: paper.id,
        resultUrl: `/papers/${paper.id}#key-info-review`,
        message: `${index + 1}/${papers.length} · 新精读候选已保存，等待人工确认。`,
      });
    }

    const rebuilt = results.filter((item) => item.status === "rebuilt").length;
    const skipped = results.filter((item) => item.status === "skipped").length;
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "completed",
      stage: "completed",
      processedItems: papers.length,
      totalItems,
      resultUrl,
      message: `已重建 ${rebuilt} 篇精读候选，跳过 ${skipped} 篇正文不足文献；所有结果仍需人工确认。`,
    });
    return NextResponse.json({
      processed: results.length,
      rebuilt,
      skipped,
      nextOffset: requestedIds.length ? null : offset + papers.length,
      results,
      backgroundTaskId: backgroundTask.id,
      reviewReminder:
        "建议按每批 8-12 篇重建。全库 90 多篇可以连续运行多批；系统会清掉旧 pending 草稿，但不会覆盖已确认字段和人工笔记。",
    });
  } catch (error) {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "failed",
      stage: "failed",
      message: "批量精读在处理中断，已确认字段和人工笔记没有被覆盖。",
      error: error instanceof Error ? error.message : "批量精读失败",
      resultUrl,
    });
    return NextResponse.json({ error: error instanceof Error ? error.message : "批量精读失败" }, { status: 500 });
  }
}

function normalizeLocalResultUrl(value: unknown, fallback: string) {
  const candidate = typeof value === "string" ? value.trim() : "";
  return candidate.startsWith("/") && !candidate.startsWith("//") ? candidate : fallback;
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
