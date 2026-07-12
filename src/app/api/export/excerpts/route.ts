import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { excerptsMarkdown } from "@/lib/exporters";

export async function GET() {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const excerpts = await prisma.excerpt.findMany({
    where: { userId },
    include: { paper: true },
    orderBy: { createdAt: "desc" },
  });
  await prisma.exportRecord.create({
    data: { userId, workspaceId, exportType: "excerpts", format: "markdown", itemCount: excerpts.length },
  });
  return new Response(excerptsMarkdown(excerpts), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": "attachment; filename=excerpts.md",
    },
  });
}
