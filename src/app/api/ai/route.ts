import { NextResponse } from "next/server";
import { aiService } from "@/lib/ai-service";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";

export async function POST(request: Request) {
  const body = await request.json();
  const userId = await getDefaultUserId();
  const glossary = await prisma.glossaryTerm.findMany({ where: { userId } });
  const action = body.action || body.task;

  switch (action) {
    case "translate":
      return NextResponse.json(await aiService.translateText(body.text || "", body.sourceLang, body.targetLang, glossary));
    case "explain":
      return NextResponse.json(
        await aiService.explainAcademicText({ text: body.text || "", context: body.context || "", language: body.language || "zh" }),
      );
    case "rewrite":
      return NextResponse.json(await aiService.rewriteAcademicText(body.text || "", body.mode, body.language));
    case "extractKeyInfo":
      return NextResponse.json(await aiService.extractKeyInfo(body.text || ""));
    case "extractTheories":
      return NextResponse.json(await aiService.extractTheories(body.text || ""));
    case "extractMethods":
      return NextResponse.json(await aiService.extractMethods(body.text || ""));
    default:
      return NextResponse.json(
        {
          error: "未知 AI action",
          expectedActions: ["translate", "explain", "rewrite", "extractKeyInfo", "extractTheories", "extractMethods"],
          received: action || null,
        },
        { status: 400 },
      );
  }
}
