import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";

export async function GET() {
  const userId = await getDefaultUserId();
  const terms = await prisma.glossaryTerm.findMany({ where: { userId }, orderBy: { sourceTerm: "asc" } });
  return NextResponse.json({ terms });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json();
  const term = await prisma.glossaryTerm.upsert({
    where: {
      userId_sourceTerm_targetLang: {
        userId,
        sourceTerm: body.sourceTerm,
        targetLang: body.targetLang || "zh",
      },
    },
    update: {
      targetTerm: body.targetTerm,
      sourceLang: body.sourceLang || "en",
      note: body.note || null,
    },
    create: {
      userId,
      sourceTerm: body.sourceTerm,
      targetTerm: body.targetTerm,
      sourceLang: body.sourceLang || "en",
      targetLang: body.targetLang || "zh",
      note: body.note || null,
    },
  });
  return NextResponse.json({ term }, { status: 201 });
}
