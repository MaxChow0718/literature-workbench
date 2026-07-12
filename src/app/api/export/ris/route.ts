import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { paperExportSelect } from "@/lib/papers";
import { papersToRis } from "@/lib/exporters";

async function exportRis(paperIds: string[]) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const papers = await prisma.paper.findMany({
    where: paperIds.length ? { userId, id: { in: paperIds } } : { userId },
    select: paperExportSelect,
  });

  await prisma.exportRecord.create({
    data: { userId, workspaceId, exportType: "references", format: "ris", itemCount: papers.length },
  });

  return new Response(papersToRis(papers), {
    headers: {
      "content-type": "application/x-research-info-systems; charset=utf-8",
      "content-disposition": "attachment; filename=references.ris",
    },
  });
}

export async function GET(request: Request) {
  const ids = new URL(request.url).searchParams.get("ids");
  return exportRis(ids ? ids.split(",").filter(Boolean) : []);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds : [];
  return exportRis(paperIds);
}
