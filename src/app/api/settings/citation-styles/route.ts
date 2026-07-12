import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";

export async function GET() {
  const userId = await getDefaultUserId();
  const styles = await prisma.citationStyle.findMany({ where: { userId }, orderBy: { name: "asc" } });
  return NextResponse.json({ styles });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json();
  const style = await prisma.citationStyle.upsert({
    where: { userId_name: { userId, name: body.name } },
    update: { template: body.template, styleType: body.styleType || "custom" },
    create: {
      userId,
      name: body.name,
      template: body.template,
      styleType: body.styleType || "custom",
      isDefault: Boolean(body.isDefault),
    },
  });
  return NextResponse.json({ style }, { status: 201 });
}
