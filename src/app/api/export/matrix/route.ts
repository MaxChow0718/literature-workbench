import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { paperExportSelect } from "@/lib/papers";
import { literatureMatrixCsv } from "@/lib/exporters";

async function exportMatrix(paperIds: string[]) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const papers = await prisma.paper.findMany({
    where: paperIds.length ? { userId, id: { in: paperIds } } : { userId },
    select: paperExportSelect,
  });

  await prisma.exportRecord.create({
    data: { userId, workspaceId, exportType: "literature_matrix", format: "csv", itemCount: papers.length },
  });

  return new Response(`\uFEFF${literatureMatrixCsv(papers)}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": "attachment; filename=literature-matrix.csv",
    },
  });
}

export async function GET(request: Request) {
  const ids = new URL(request.url).searchParams.get("ids");
  return exportMatrix(ids ? ids.split(",").filter(Boolean) : []);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds : [];
  return exportMatrix(paperIds);
}
