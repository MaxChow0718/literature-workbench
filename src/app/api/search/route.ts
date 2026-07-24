import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { searchLocalLibrary } from "@/lib/search";
import { aiService } from "@/lib/ai-service";

export async function GET(request: Request) {
  const userId = await getDefaultUserId();
  const params = new URL(request.url).searchParams;
  const query = params.get("q") || "";
  const paperIds = params.getAll("paperId");
  const result = await searchLocalLibrary(userId, query, { paperIds });
  return NextResponse.json({ ...(await aiService.searchLocalLibrary({ query })), ...result });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json();
  const query = String(body.query || body.text || "");
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds.map(String) : [];
  const limit = Number(body.limit);
  const result = await searchLocalLibrary(userId, query, {
    paperIds,
    limit: Number.isFinite(limit) ? limit : undefined,
  });
  return NextResponse.json({ ...(await aiService.searchLocalLibrary({ query })), ...result });
}
