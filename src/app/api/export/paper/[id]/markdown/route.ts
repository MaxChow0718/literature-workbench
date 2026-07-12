import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";
import { paperDetailInclude } from "@/lib/papers";
import { paperNotesMarkdown } from "@/lib/exporters";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const paper = await prisma.paper.findFirst({ where: { id, userId }, include: paperDetailInclude });
  if (!paper) return new Response("Not found", { status: 404 });

  return new Response(paperNotesMarkdown(paper), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="${encodeURIComponent(paper.title)}.md"`,
    },
  });
}
