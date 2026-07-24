import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";
import { hasExactTag } from "@/lib/tag-state.mjs";
import {
  applyEvidenceDecisionMarker,
  assessCrossPaperConfirmation,
  assessEvidenceDecisionSet,
  assessEvidenceSupportQuality,
  extractEvidenceDecision,
  normalizeEvidenceDecision,
} from "@/lib/evidence-confirmation.mjs";
import { assessCrossPaperStatementCoherence } from "@/lib/review-synthesis.mjs";
import { recordHumanReview } from "@/lib/task-observability";

type Context = { params: Promise<{ id: string }> };
type EvidenceDecisionInput = { id?: unknown; decision?: unknown };
type EvidenceSourceRef =
  | { kind: "evidence"; id: string; paperId: string; excerptId: string | null; marker: string | null }
  | { kind: "claim_link"; id: string; paperId: string; excerptId: string | null; marker: string | null };

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const body = await request.json();

  const existing = await prisma.claim.findFirst({
    where: { id, userId },
    include: {
      evidences: { select: { id: true, paperId: true, excerptId: true, originalText: true, explanationZh: true, tags: true, credibilityNote: true } },
      evidenceLinks: { select: { id: true, paperId: true, excerptId: true, originalText: true, chineseExplanation: true, relevanceNote: true } },
    },
  });
  if (!existing) return NextResponse.json({ error: "观点不存在" }, { status: 404 });

  const requestsConfirmation = hasExactTag(body.tags, "用户确认");
  const decisionInputs = Array.isArray(body.verification?.evidenceDecisions)
    ? (body.verification.evidenceDecisions as EvidenceDecisionInput[]).slice(0, 20)
    : [];
  const availableEvidence = new Map<string, EvidenceSourceRef>([
    ...existing.evidences.map((item) => [
      `evidence:${item.id}`,
      { kind: "evidence" as const, id: item.id, paperId: item.paperId, excerptId: item.excerptId, marker: item.tags },
    ] as const),
    ...existing.evidenceLinks.map((item) => [
      `claim_link:${item.id}`,
      { kind: "claim_link" as const, id: item.id, paperId: item.paperId, excerptId: item.excerptId, marker: item.relevanceNote },
    ] as const),
  ]);
  const seenDecisionIds = new Set<string>();
  const evidenceDecisions = decisionInputs.map((input) => {
    const sourceId = String(input.id || "").trim();
    const source = availableEvidence.get(sourceId);
    if (!source || seenDecisionIds.has(sourceId)) return null;
    seenDecisionIds.add(sourceId);
    return { sourceId, source, decision: normalizeEvidenceDecision(input.decision) };
  }).filter((item): item is NonNullable<typeof item> => Boolean(item));
  if (decisionInputs.length && evidenceDecisions.length !== decisionInputs.length) {
    return NextResponse.json({ error: "部分证据不存在、重复或不属于当前观点，请刷新后重新核验。" }, { status: 409 });
  }
  const decisionAudit = assessEvidenceDecisionSet(
    evidenceDecisions.map((item) => ({ id: item.sourceId, paperId: item.source.paperId, decision: item.decision })),
  );
  if (requestsConfirmation && decisionInputs.length && !decisionAudit.ok) {
    return NextResponse.json(
      { error: `还不能确认这条跨文献判断：${decisionAudit.reasons.join("；")}。请逐条标记证据作用，并确保至少两篇不同文献直接支持。` },
      { status: 409 },
    );
  }
  const unusableMarker = /不可采用|AI复核未通过|证据无法定位|原文无法定位/;
  const hasUsableEvidence = [
    ...existing.evidences.map((item) => ({ text: item.originalText, marker: `${item.tags || ""} ${item.credibilityNote || ""}` })),
    ...existing.evidenceLinks.map((item) => ({ text: item.originalText, marker: item.relevanceNote || "" })),
  ].some((item) => String(item.text || "").trim().length >= 24 && !unusableMarker.test(item.marker));

  if (requestsConfirmation && unusableMarker.test(String(existing.tags || ""))) {
    return NextResponse.json(
      { error: "这条观点已被质量检查判定为不可采用。请先回到原文重新保存证据，再生成新的候选观点。" },
      { status: 409 },
    );
  }
  if (requestsConfirmation && !hasUsableEvidence) {
    return NextResponse.json(
      { error: "当前没有可定位的原文证据，不能确认为正式观点。请先在阅读页保存完整原文句。" },
      { status: 409 },
    );
  }
  const hasReviewableSupport = [
    ...existing.evidences.map((item) => ({ originalText: item.originalText, explanation: item.explanationZh, marker: `${item.tags || ""} ${item.credibilityNote || ""}` })),
    ...existing.evidenceLinks.map((item) => ({ originalText: item.originalText, explanation: item.chineseExplanation, marker: item.relevanceNote || "" })),
  ].some((item) => !unusableMarker.test(item.marker) && assessEvidenceSupportQuality(item).ok);
  if (requestsConfirmation && !hasReviewableSupport) {
    return NextResponse.json(
      { error: "当前原文或中文解释还不能说明它如何支撑这条观点。请先回原文修复证据句，并补充具体支撑关系，再确认观点。" },
      { status: 409 },
    );
  }
  const crossPaperBoundary = assessCrossPaperConfirmation(existing.tags, [
    ...existing.evidences.map((item) => ({ paperId: item.paperId, originalText: item.originalText, marker: `${item.tags || ""} ${item.credibilityNote || ""}` })),
    ...existing.evidenceLinks.map((item) => ({ paperId: item.paperId, originalText: item.originalText, marker: item.relevanceNote || "" })),
  ]);
  if (requestsConfirmation && !decisionInputs.length && !crossPaperBoundary.ok) {
    return NextResponse.json(
      { error: `这是一条跨文献综合，但当前只有 ${crossPaperBoundary.paperCount} 篇文献提供可用证据。至少核对 2 篇不同文献后才能确认。` },
      { status: 409 },
    );
  }
  const coherenceAudit = assessCrossPaperStatementCoherence(body.statement ?? existing.statement ?? existing.title);
  if (requestsConfirmation && !coherenceAudit.ok) {
    return NextResponse.json(
      { error: `这条判断存在逻辑冲突，不能直接确认：${coherenceAudit.reasons[0]}。请先拆分或修改判断。` },
      { status: 409 },
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const claim = await tx.claim.update({
      where: { id },
      data: {
        title: body.title ?? undefined,
        topic: body.topic ?? undefined,
        statement: body.statement ?? undefined,
        explanation: body.explanation ?? undefined,
        tags: body.tags ?? undefined,
        applicableSection: body.applicableSection ?? undefined,
      },
    });
    for (const item of evidenceDecisions) {
      if (item.source.kind === "evidence") {
        await tx.evidence.update({
          where: { id: item.source.id },
          data: { tags: applyEvidenceDecisionMarker(item.source.marker, item.decision) || null },
        });
      } else {
        await tx.evidenceLink.update({
          where: { id: item.source.id },
          data: { relevanceNote: applyEvidenceDecisionMarker(item.source.marker, item.decision) || null },
        });
      }
    }

    let knowledgeSync: { nodeId: string; paperCount: number; evidenceCount: number } | null = null;
    if (requestsConfirmation && evidenceDecisions.length) {
      const nodeTitle = buildKnowledgeNodeTitle(body.title ?? claim.title ?? body.statement ?? claim.statement);
      const nodeDescription = String(body.statement ?? claim.statement ?? body.title ?? claim.title).trim();
      const writingUse = String(body.applicableSection ?? claim.applicableSection ?? "文献综述").trim();
      const sourceMarker = `来源观点:${id}`;
      const existingNode = await tx.knowledgeNode.findFirst({
        where: {
          userId,
          type: "finding",
          OR: [
            { userNote: { contains: sourceMarker } },
            { title: nodeTitle, workspaceId: existing.workspaceId },
          ],
        },
        orderBy: { updatedAt: "desc" },
      });
      const node = existingNode
        ? await tx.knowledgeNode.update({
            where: { id: existingNode.id },
            data: {
              title: nodeTitle,
              description: nodeDescription,
              writingUse,
              userNote: buildKnowledgeNodeNote(sourceMarker, body.explanation ?? claim.explanation),
              aiSuggested: true,
              confirmedByUser: true,
              lastLitAt: new Date(),
            },
          })
        : await tx.knowledgeNode.create({
            data: {
              userId,
              workspaceId: existing.workspaceId,
              title: nodeTitle,
              type: "finding",
              description: nodeDescription,
              status: "appeared",
              writingUse,
              userNote: buildKnowledgeNodeNote(sourceMarker, body.explanation ?? claim.explanation),
              aiSuggested: true,
              confirmedByUser: true,
              lastLitAt: new Date(),
            },
          });

      const acceptedDecisions = evidenceDecisions.filter((item) =>
        ["support", "boundary", "counter"].includes(item.decision),
      );
      for (const item of acceptedDecisions) {
        const relationType = item.decision === "support"
          ? "supports"
          : item.decision === "counter"
            ? "contradicts"
            : "qualifies";
        await tx.paperKnowledgeNode.upsert({
          where: { paperId_nodeId: { paperId: item.source.paperId, nodeId: node.id } },
          update: {
            relationType,
            note: `由跨文献证据复核同步：${evidenceDecisionLabel(item.decision)}`,
          },
          create: {
            paperId: item.source.paperId,
            nodeId: node.id,
            relationType,
            note: `由跨文献证据复核同步：${evidenceDecisionLabel(item.decision)}`,
          },
        });
        if (item.source.excerptId) {
          await tx.excerptKnowledgeNode.upsert({
            where: { excerptId_nodeId: { excerptId: item.source.excerptId, nodeId: node.id } },
            update: { writingUse, note: `由跨文献证据复核同步：${evidenceDecisionLabel(item.decision)}` },
            create: {
              excerptId: item.source.excerptId,
              nodeId: node.id,
              writingUse,
              note: `由跨文献证据复核同步：${evidenceDecisionLabel(item.decision)}`,
            },
          });
        }
      }
      const paperCount = await tx.paperKnowledgeNode.count({ where: { nodeId: node.id } });
      const excerptCount = await tx.excerptKnowledgeNode.count({ where: { nodeId: node.id } });
      const evidenceCount = Math.max(excerptCount, acceptedDecisions.length);
      const status = paperCount > 0 && evidenceCount > 0 && writingUse
        ? "completed"
        : paperCount >= 3
          ? "frequent"
          : "appeared";
      await tx.knowledgeNode.update({
        where: { id: node.id },
        data: { paperCount, evidenceCount, status },
      });
      knowledgeSync = { nodeId: node.id, paperCount, evidenceCount };
    }
    return { claim, knowledgeSync };
  });
  const changedClaimFields = (["title", "topic", "statement", "explanation", "applicableSection"] as const)
    .filter((field) => Object.prototype.hasOwnProperty.call(body, field))
    .filter((field) => String(body[field] ?? "").trim() !== String(existing[field] ?? "").trim());
  const changedEvidenceDecisions = evidenceDecisions.filter(
    (item) => extractEvidenceDecision(item.source.marker || "") !== item.decision,
  );
  const reviewedItems = decisionInputs.length + (requestsConfirmation ? 1 : 0) + changedClaimFields.length;
  if (reviewedItems > 0) {
    await recordHumanReview({
      taskType: "claim_evidence_review",
      userId,
      workspaceId: existing.workspaceId,
      reviewedItems,
      corrections: changedClaimFields.length + changedEvidenceDecisions.length,
      metadata: {
        claimId: id,
        confirmed: requestsConfirmation,
        changedClaimFields,
        evidenceDecisionCount: decisionInputs.length,
      },
    });
  }
  return NextResponse.json({
    claim: result.claim,
    knowledgeSync: result.knowledgeSync,
    verification: decisionInputs.length
      ? {
          reviewedCount: decisionAudit.reviewedCount,
          supportPaperCount: decisionAudit.supportPaperCount,
          counts: decisionAudit.counts,
        }
      : null,
  });
}

function buildKnowledgeNodeTitle(value: unknown) {
  const cleaned = String(value || "跨文献研究结论")
    .replace(/^(?:候选观点|待确认观点|候选判断|待判断)[：:]?\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || "跨文献研究结论").slice(0, 90);
}

function buildKnowledgeNodeNote(sourceMarker: string, explanation: unknown) {
  const detail = String(explanation || "").replace(/\s+/g, " ").trim().slice(0, 900);
  return [`由用户确认的跨文献判断同步。${sourceMarker}`, detail].filter(Boolean).join("\n");
}

function evidenceDecisionLabel(decision: string) {
  return ({ support: "直接支持", boundary: "限定边界", counter: "反向证据" } as Record<string, string>)[decision] || "已核验";
}

export async function DELETE(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const existing = await prisma.claim.findFirst({ where: { id, userId } });
  if (!existing) return NextResponse.json({ error: "观点不存在" }, { status: 404 });

  await prisma.claim.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
