import { NextResponse } from "next/server";
import { bibTexEntryToPaper, parseBibTex } from "@/lib/bibtex";
import { createPaper } from "@/lib/papers";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const entries = parseBibTex(body.bibtex || "");
  const created = [];

  for (const entry of entries) {
    const paperInput = bibTexEntryToPaper(entry);
    const paper = await createPaper({ ...paperInput, status: body.status || "to_read" }, []);
    created.push(paper);
  }

  await prisma.importRecord.create({
    data: {
      userId,
      workspaceId,
      sourceType: "bibtex",
      recordCount: created.length,
      status: "success",
      message: "兼容 Zotero 导出的 BibTeX 常见字段。",
    },
  });

  return NextResponse.json({ count: created.length, papers: created }, { status: 201 });
}
