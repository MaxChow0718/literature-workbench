import { NextResponse } from "next/server";
import { createPaper } from "@/lib/papers";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const entries = parseRis(body.ris || "");
  const papers = [];

  for (const entry of entries) {
    const paper = await createPaper(
      {
        title: entry.TI || entry.T1 || "未命名 RIS 文献",
        authors: entry.AU,
        year: entry.PY ? Number.parseInt(entry.PY, 10) : null,
        journal: entry.JO || entry.JF || entry.T2,
        doi: entry.DO,
        url: entry.UR,
        sourceType: "manual_entry",
      },
      [],
    );
    papers.push(paper);
  }

  await prisma.importRecord.create({
    data: {
      userId,
      workspaceId,
      sourceType: "ris",
      recordCount: papers.length,
      status: "success",
      message: "MVP 支持 RIS 常见字段；Zotero RIS 可继续扩展字段映射。",
    },
  });

  return NextResponse.json({ count: papers.length, papers }, { status: 201 });
}

function parseRis(input: string) {
  const records = input.split(/\nER\s+-/i);
  return records
    .map((record) => {
      const fields: Record<string, string | string[]> = {};
      for (const line of record.split(/\r?\n/)) {
        const match = line.match(/^([A-Z0-9]{2})\s+-\s+(.*)$/);
        if (!match) continue;
        const [, key, value] = match;
        if (key === "AU") {
          fields.AU = Array.isArray(fields.AU) ? [...fields.AU, value] : [value];
        } else {
          fields[key] = value;
        }
      }
      return fields as Record<string, string> & { AU?: string[] };
    })
    .filter((entry) => Object.keys(entry).length > 0);
}
