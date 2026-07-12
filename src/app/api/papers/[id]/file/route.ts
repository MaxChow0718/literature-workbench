import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";
import { storagePathForKey } from "@/lib/storage";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const paper = await prisma.paper.findFirst({ where: { id, userId } });

  if (!paper?.storageKey) return NextResponse.json({ error: "该文献没有上传 PDF" }, { status: 404 });

  const buffer = await readFile(storagePathForKey(paper.storageKey));
  return new Response(buffer, {
    headers: {
      "content-type": paper.mimeType || "application/pdf",
      "content-disposition": `inline; filename="${encodeURIComponent(paper.fileName ?? "paper.pdf")}"`,
      "cache-control": "private, max-age=60",
      "content-length": String(buffer.byteLength),
      "x-content-type-options": "nosniff",
    },
  });
}
