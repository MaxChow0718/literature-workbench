import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { paperExportSelect } from "@/lib/papers";
import { wordCompatibleMarkdown } from "@/lib/exporters";
import { buildWordCitationDocx } from "@/lib/word-docx.mjs";

async function exportWordCompatible(paperIds: string[], format: "docx" | "markdown" = "docx") {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const papers = await prisma.paper.findMany({
    where: paperIds.length ? { userId, id: { in: paperIds } } : { userId },
    select: paperExportSelect,
  });

  await prisma.exportRecord.create({
    data: { userId, workspaceId, exportType: "word_citation_review_material", format, itemCount: papers.length },
  });

  if (format === "markdown") {
    return new Response(wordCompatibleMarkdown(papers), {
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": "attachment; filename=literature-workbench-review-material.md",
      },
    });
  }

  const buffer = buildWordCitationDocx(papers, { title: "文献工作台：引用与综述素材" });
  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": "attachment; filename=literature-workbench-citation-material.docx",
      "x-word-citation-mode": "native-bibliography-fields",
    },
  });
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const ids = searchParams.get("ids");
  const format = searchParams.get("format") === "markdown" ? "markdown" : "docx";
  return exportWordCompatible(ids ? ids.split(",").filter(Boolean) : [], format);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds : [];
  const format = body.format === "markdown" ? "markdown" : "docx";
  return exportWordCompatible(paperIds, format);
}
