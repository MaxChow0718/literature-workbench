import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { buildClaimEvidenceTrace } from "@/lib/evidence-trace.mjs";
import { serializePaper } from "@/lib/papers";

type EvidenceInput = Record<string, string | number | null | undefined>;

const claimPaperSelect = {
  id: true,
  title: true,
  journal: true,
  year: true,
  doi: true,
  researchMethod: true,
  authors: { select: { author: { select: { name: true } } }, orderBy: { order: "asc" as const } },
} as const;

const claimExcerptSelect = {
  id: true,
  content: true,
  pageNumber: true,
  sourceSection: true,
  comment: true,
} as const;

export async function GET() {
  const userId = await getDefaultUserId();
  const claims = await prisma.claim.findMany({
    where: { userId },
    include: {
      evidenceLinks: {
        include: {
          paper: { select: claimPaperSelect },
          excerpt: { select: claimExcerptSelect },
        },
        orderBy: { createdAt: "desc" },
      },
      evidences: {
        include: {
          paper: { select: claimPaperSelect },
          excerpt: { select: claimExcerptSelect },
        },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({ claims: claims.map(serializeClaim) });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const evidenceInputs = Array.isArray(body.evidenceLinks || body.evidences) ? (body.evidenceLinks || body.evidences) : [];

  const claim = await prisma.claim.create({
    data: {
      userId,
      workspaceId,
      title: body.title || body.statement || "未命名观点",
      topic: body.topic || "未命名主题",
      statement: body.statement || body.title || "",
      explanation: body.explanation || null,
      tags: body.tags || null,
      applicableSection: body.applicableSection || null,
      evidenceLinks: {
        create: evidenceInputs
          .filter((link: EvidenceInput) => link.paperId)
          .map((link: EvidenceInput) => ({
            paperId: String(link.paperId),
            excerptId: link.excerptId ? String(link.excerptId) : null,
            originalText: String(link.originalText || ""),
            chineseExplanation: (link.chineseExplanation || link.explanationZh || null) as string | null,
            paperPosition: (link.paperPosition || link.writingUse || null) as string | null,
            relevanceNote: (link.relevanceNote || link.relationToTopic || null) as string | null,
          })),
      },
    },
    include: { evidenceLinks: { include: { paper: { select: claimPaperSelect }, excerpt: { select: claimExcerptSelect } } } },
  });

  for (const link of evidenceInputs as EvidenceInput[]) {
    if (!link.paperId) continue;
    await prisma.evidence.create({
      data: {
        claimId: claim.id,
        paperId: String(link.paperId),
        excerptId: link.excerptId ? String(link.excerptId) : null,
        userId,
        workspaceId,
        originalText: String(link.originalText || ""),
        explanationZh: (link.chineseExplanation || link.explanationZh || null) as string | null,
        explanationEn: (link.explanationEn || null) as string | null,
        pageNumber: link.pageNumber ? Number(link.pageNumber) : null,
        writingUse: (link.paperPosition || link.writingUse || body.applicableSection || null) as string | null,
        credibilityNote: (link.credibilityNote || null) as string | null,
        tags: body.tags || null,
        relationToTopic: (link.relevanceNote || link.relationToTopic || null) as string | null,
        userNote: (link.userNote || null) as string | null,
      },
    });
  }

  return NextResponse.json({ claim: serializeClaim(claim) }, { status: 201 });
}

function serializeClaim<T extends { evidenceLinks?: { paper: Record<string, unknown> }[]; evidences?: { paper: Record<string, unknown> }[] }>(claim: T) {
  const serializedEvidenceLinks = claim.evidenceLinks?.map((link) => ({ ...link, paper: serializePaper(link.paper) })) ?? [];
  const serializedEvidences = claim.evidences?.map((evidence) => ({ ...evidence, paper: serializePaper(evidence.paper) })) ?? [];
  return {
    ...claim,
    evidenceLinks: serializedEvidenceLinks,
    evidences: serializedEvidences,
    trace: buildClaimEvidenceTrace({
      ...claim,
      evidenceLinks: serializedEvidenceLinks,
      evidences: serializedEvidences,
    }),
  };
}
