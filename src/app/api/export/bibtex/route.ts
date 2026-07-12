import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { paperExportSelect } from "@/lib/papers";
import { papersToBibTex } from "@/lib/exporters";

async function exportBibtex(paperIds: string[]) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const papers = await prisma.paper.findMany({
    where: paperIds.length ? { userId, id: { in: paperIds } } : { userId },
    select: paperExportSelect,
  });

  await prisma.exportRecord.create({
    data: { userId, workspaceId, exportType: "references", format: "bibtex", itemCount: papers.length },
  });

  return new Response(papersToBibTex(papers), {
    headers: {
      "content-type": "application/x-bibtex; charset=utf-8",
      "content-disposition": "attachment; filename=references.bib",
    },
  });
}

export async function GET(request: Request) {
  const ids = new URL(request.url).searchParams.get("ids");
  return exportBibtex(ids ? ids.split(",").filter(Boolean) : []);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds : [];
  return exportBibtex(paperIds);
}
