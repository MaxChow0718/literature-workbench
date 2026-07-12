import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { evidenceCsv, evidenceMarkdown } from "@/lib/exporters";

export async function GET(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const format = new URL(request.url).searchParams.get("format") || "markdown";
  const claims = await prisma.claim.findMany({
    where: { userId },
    include: { evidenceLinks: { include: { paper: true } } },
    orderBy: { updatedAt: "desc" },
  });

  await prisma.exportRecord.create({
    data: { userId, workspaceId, exportType: "evidence_chain", format, itemCount: claims.length },
  });

  if (format === "csv") {
    return new Response(`\uFEFF${evidenceCsv(claims)}`, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": "attachment; filename=evidence-chain.csv",
      },
    });
  }

  return new Response(evidenceMarkdown(claims), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": "attachment; filename=evidence-chain.md",
    },
  });
}
