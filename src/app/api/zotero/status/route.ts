import { NextResponse } from "next/server";
import { getZoteroStatus } from "@/lib/zotero-service";

export async function GET() {
  const status = await getZoteroStatus();
  return NextResponse.json(status);
}
