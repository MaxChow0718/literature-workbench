import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { paperExportSelect } from "@/lib/papers";
import { wordCompatibleMarkdown } from "@/lib/exporters";

async function exportWordCompatible(paperIds: string[]) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const papers = await prisma.paper.findMany({
    where: paperIds.length ? { userId, id: { in: paperIds } } : { userId },
    select: paperExportSelect,
  });

  await prisma.exportRecord.create({
    data: { userId, workspaceId, exportType: "word_compatible_review_material", format: "markdown", itemCount: papers.length },
  });

  return new Response(wordCompatibleMarkdown(papers), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": "attachment; filename=review-material-word-compatible.md",
    },
  });
}

export async function GET(request: Request) {
  const ids = new URL(request.url).searchParams.get("ids");
  return exportWordCompatible(ids ? ids.split(",").filter(Boolean) : []);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds : [];
  return exportWordCompatible(paperIds);
}
