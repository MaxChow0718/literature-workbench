import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { searchLocalLibrary } from "@/lib/search";
import { aiService } from "@/lib/ai-service";

export async function GET(request: Request) {
  const userId = await getDefaultUserId();
  const query = new URL(request.url).searchParams.get("q") || "";
  const result = await searchLocalLibrary(userId, query);
  return NextResponse.json({ ...(await aiService.searchLocalLibrary({ query })), ...result });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json();
  const query = String(body.query || body.text || "");
  const result = await searchLocalLibrary(userId, query);
  return NextResponse.json({ ...(await aiService.searchLocalLibrary({ query })), ...result });
}
