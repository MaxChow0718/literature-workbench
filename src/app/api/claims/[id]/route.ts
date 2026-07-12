import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const body = await request.json();

  const existing = await prisma.claim.findFirst({ where: { id, userId } });
  if (!existing) return NextResponse.json({ error: "观点不存在" }, { status: 404 });

  const claim = await prisma.claim.update({
    where: { id },
    data: {
      topic: body.topic ?? undefined,
      statement: body.statement ?? undefined,
      explanation: body.explanation ?? undefined,
      tags: body.tags ?? undefined,
      applicableSection: body.applicableSection ?? undefined,
    },
  });
  return NextResponse.json({ claim });
}

export async function DELETE(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const existing = await prisma.claim.findFirst({ where: { id, userId } });
  if (!existing) return NextResponse.json({ error: "观点不存在" }, { status: 404 });

  await prisma.claim.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
