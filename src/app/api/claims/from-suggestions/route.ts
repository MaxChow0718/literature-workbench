import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { assessAdoptedEvidenceConfirmation, markEvidenceTagsConfirmed } from "@/lib/evidence-confirmation.mjs";
import { prisma } from "@/lib/prisma";
import { assessClaimEvidenceSupport } from "@/lib/claim-evidence-semantics.mjs";

type EvidenceSuggestionPayload = {
  title?: string;
  topic?: string;
  originalText?: string;
  explanationZh?: string;
  writingUse?: string;
  sourceKind?: string;
  credibilityNote?: string;
};

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json().catch(() => ({}));
  const suggestionIds = Array.isArray(body.suggestionIds) ? body.suggestionIds.map(String).filter(Boolean) : [];
  const limit = Math.min(Math.max(Number(body.limit || 8), 1), 20);

  const suggestions = await prisma.aiSuggestion.findMany({
    where: {
      userId,
      type: "evidence_claim",
      status: "pending",
      ...(suggestionIds.length ? { id: { in: suggestionIds } } : {}),
    },
    include: { paper: { select: { id: true, title: true, journal: true, year: true } } },
    orderBy: { createdAt: "desc" },
    take: suggestionIds.length || limit,
  });

  const existing = await prisma.evidenceLink.findMany({
    where: { paperId: { in: suggestions.map((item) => item.paperId).filter(Boolean) as string[] } },
    select: { paperId: true, originalText: true },
  });
  const existingKeys = new Set(existing.map((item) => dedupeKey(item.paperId, item.originalText)));

  const created: Array<{ id: string; title: string; paperTitle: string }> = [];
  const skipped: Array<{ id: string; reason: string }> = [];

  for (const suggestion of suggestions) {
    if (!suggestion.paperId || !suggestion.paper) {
      skipped.push({ id: suggestion.id, reason: "缺少来源文献。" });
      continue;
    }
    const paperId = suggestion.paperId;
    const paper = suggestion.paper;

    const payload = parsePayload(suggestion.content);
    const validation = validatePayload(payload);
    if (!validation.ok) {
      skipped.push({ id: suggestion.id, reason: validation.reason });
      continue;
    }

    const originalText = cleanText(payload.originalText);
    const key = dedupeKey(paperId, originalText);
    if (existingKeys.has(key)) {
      await prisma.aiSuggestion.update({ where: { id: suggestion.id }, data: { status: "accepted" } });
      skipped.push({ id: suggestion.id, reason: "这条原文证据已经进入证据链。" });
      continue;
    }

    const title = cleanText(payload.title) || makeClaimTitle(originalText);
    const topic = cleanText(payload.topic) || topicFromPaperTitle(paper.title);
    const writingUse = normalizeWritingUse(payload.writingUse);
    const explanation = cleanText(payload.explanationZh) || `这条候选证据来自《${paper.title}》，适合先作为“${writingUse}”材料；正式写作前仍需核对页码和上下文。`;
    const semanticSupport = assessClaimEvidenceSupport({ claimTitle: title, explanation, originalText, topic });
    if (!semanticSupport.ok) {
      skipped.push({ id: suggestion.id, reason: `暂未采用：${semanticSupport.reason}。请修改观点，或回到阅读页重新选取能直接支撑它的原文。` });
      continue;
    }
    const confirmation = assessAdoptedEvidenceConfirmation({
      title,
      statement: title,
      originalText,
      explanation,
    });
    if (!confirmation.ok) {
      skipped.push({ id: suggestion.id, reason: `暂未采用：${confirmation.reasons.join("；")}。请打开候选卡修改后单条确认。` });
      continue;
    }
    const confirmedTags = markEvidenceTagsConfirmed("AI建议已采用,待核页码");

    const claim = await prisma.$transaction(async (tx) => {
      const nextClaim = await tx.claim.create({
        data: {
          userId,
          workspaceId,
          title,
          topic,
          statement: title,
          explanation,
          applicableSection: writingUse,
          tags: confirmedTags,
          evidenceLinks: {
            create: {
              paperId,
              originalText,
              chineseExplanation: explanation,
              paperPosition: writingUse,
              relevanceNote: `由系统候选证据批量采用；来源：${paper.title}。正式写作前请打开原文核对语境、页码和引用格式。`,
            },
          },
        },
      });

      await tx.evidence.create({
        data: {
          claimId: nextClaim.id,
          paperId,
          userId,
          workspaceId,
          originalText,
          explanationZh: explanation,
          writingUse,
          credibilityNote: cleanText(payload.credibilityNote) || "用户已采用系统建议；观点表述、解释与原文通过基础质量检查，页码和完整语境仍需核对。",
          tags: confirmedTags,
          relationToTopic: topic,
        },
      });

      await tx.aiSuggestion.update({ where: { id: suggestion.id }, data: { status: "accepted" } });
      return nextClaim;
    });

    existingKeys.add(key);
    created.push({ id: claim.id, title: claim.title, paperTitle: paper.title });
  }

  return NextResponse.json({
    created,
    skipped,
    message: created.length
      ? `已确认并生成 ${created.length} 条正式证据链卡片，均保留“待核页码”提醒。下一步：打开卡片核对 PDF 页码和完整语境。`
      : "没有生成新的正式证据链卡片：候选可能已采用、未通过观点/解释质量检查，或缺少来源文献。",
  });
}

function parsePayload(content: string | null | undefined): EvidenceSuggestionPayload {
  try {
    const value = JSON.parse(content || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function validatePayload(payload: EvidenceSuggestionPayload): { ok: true } | { ok: false; reason: string } {
  const originalText = cleanText(payload.originalText);
  if (originalText.length < 18) return { ok: false, reason: "原文证据太短，不能形成证据链。" };
  if (isBadEvidenceText(originalText)) return { ok: false, reason: "原文证据像页眉页脚、基金、参考文献或乱码。" };
  const title = cleanText(payload.title);
  if (title && isBadEvidenceText(title)) return { ok: false, reason: "观点标题质量不足。" };
  return { ok: true };
}

function cleanText(value?: string | null) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

function dedupeKey(paperId: string | null | undefined, text: string) {
  return `${paperId || ""}:${cleanText(text).slice(0, 180).toLowerCase()}`;
}

function isBadEvidenceText(text: string) {
  if (/^\d+(\s+\d+){5,}$/.test(text)) return true;
  if (/[�]{2,}|\(cid:\d+\)/.test(text)) return true;
  if (/基金|项目来源|作者简介|通讯作者|参考文献|References|Bibliography|CNKI|中国知网/i.test(text) && text.length < 120) return true;
  if ((text.match(/[0-9]/g)?.length ?? 0) > text.length * 0.45) return true;
  return false;
}

function makeClaimTitle(originalText: string) {
  const cleaned = cleanText(originalText).replace(/^候选观点[:：]\s*/, "");
  return cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned || "待确认观点";
}

function topicFromPaperTitle(title?: string | null) {
  const cleaned = cleanText(title).replace(/[：:——-].*$/, "");
  return cleaned.length > 30 ? cleaned.slice(0, 30) : cleaned || "待确认主题";
}

function normalizeWritingUse(value?: string | null) {
  const text = cleanText(value);
  if (/引言/.test(text)) return "引言";
  if (/理论|机制/.test(text)) return "理论机制";
  if (/方法/.test(text)) return "方法说明";
  if (/讨论/.test(text)) return "讨论部分";
  return "文献综述";
}
