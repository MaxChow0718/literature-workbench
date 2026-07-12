import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { paperListSelect } from "@/lib/papers";
import { prisma } from "@/lib/prisma";
import { analyzeResearchWorkspace, type PaperLike } from "@/lib/research-intelligence";

type IntelligencePaperShape = {
  id: string;
  title: string;
  fileName: string | null;
  abstract: string | null;
  journal: string | null;
  year: number | null;
  doi: string | null;
  keywords: string | null;
  status: string;
  readingStatus: string | null;
  ocrStatus: string | null;
  researchTopic: string | null;
  researchMethod: string | null;
  theoreticalBases: string | null;
  coreVariables: string | null;
  researchGaps: string | null;
  futureDirections: string | null;
  limitations: string | null;
  authors: Array<{ author: { name: string } }>;
  excerpts: unknown[];
  knowledgeNodes: unknown[];
  _count: { pageTexts: number; excerpts: number; evidenceLinks: number; evidences: number; knowledgeNodes: number };
};

export async function GET() {
  const userId = await getDefaultUserId();
  const [papers, claims, nodes] = await Promise.all([
    prisma.paper.findMany({
      where: { userId },
      select: paperListSelect,
      orderBy: [{ updatedAt: "desc" }],
      take: 200,
    }),
    prisma.claim.findMany({
      where: { userId },
      select: {
        title: true,
        topic: true,
        statement: true,
        applicableSection: true,
        evidenceLinks: {
          select: {
            originalText: true,
            chineseExplanation: true,
            paperPosition: true,
            paper: { select: { title: true, doi: true, researchMethod: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
    }),
    prisma.knowledgeNode.findMany({
      where: { userId },
      select: {
        id: true,
        title: true,
        type: true,
        status: true,
        evidenceCount: true,
        paperCount: true,
        confirmedByUser: true,
        outgoingEdges: { select: { id: true } },
        incomingEdges: { select: { id: true } },
        papers: { select: { id: true } },
        excerpts: { select: { id: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 260,
    }),
  ]);

  const report = analyzeResearchWorkspace({
    papers: papers.map(toIntelligencePaperAnalysis),
    claims,
    nodes,
  });

  return NextResponse.json({ report });
}

function toIntelligencePaperAnalysis(paper: IntelligencePaperShape): PaperLike {
  const counts = paper._count;
  return {
    ...paper,
    extractedText: counts.pageTexts > 0 || paper.ocrStatus !== "needs_ocr" ? "可读文本".repeat(200) : "",
    pdfText: null,
    authorNames: paper.authors.map((item) => item.author.name),
    evidenceLinks: countArray(counts.evidenceLinks),
    evidences: countArray(counts.evidences),
    excerpts: countArray(Math.max(counts.excerpts, paper.excerpts.length)),
    knowledgeNodes: countArray(Math.max(counts.knowledgeNodes, paper.knowledgeNodes.length)),
  };
}

function countArray(count: number) {
  return Array.from({ length: Math.min(count, 30) });
}
