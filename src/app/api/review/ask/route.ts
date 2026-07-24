import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { answerFromLibrarySources, selectAnswerSources } from "@/lib/library-qa";
import { searchLocalLibrary } from "@/lib/search";
import { safeCleanValue } from "@/lib/text-quality";

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json().catch(() => ({}));
  const question = safeCleanValue(body.question || body.query, "", 500);
  const rawPaperIds: unknown[] = Array.isArray(body.paperIds) ? body.paperIds : [];
  const paperIds = Array.from(new Set(rawPaperIds.map((item) => String(item)).filter(Boolean))).slice(0, 500);

  if (question.length < 6) {
    return NextResponse.json({ error: "请把问题写得更具体一些，例如询问共识、争议、理论差异、方法差异或研究空白。" }, { status: 400 });
  }

  const search = await searchLocalLibrary(userId, question, { paperIds, limit: 48 });
  const sources = selectAnswerSources(search.sources, 18);
  const answer = await answerFromLibrarySources(question, sources);

  return NextResponse.json({
    question,
    scopePaperCount: search.scopePaperCount,
    strategy: search.strategy,
    answer,
    sources: sources.map((source, index) => ({ ...source, sourceId: `S${index + 1}` })),
  });
}
