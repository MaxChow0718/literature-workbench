import { NextResponse } from "next/server";
import { getAiServiceStatus } from "@/lib/ai-service";
import { getAiProviderPresets, testAiProviderConnection, testConfiguredAiProviders } from "@/lib/ai-provider";
import { getOcrRuntimeStatus } from "@/lib/ocr-service";

export const runtime = "nodejs";

export async function GET() {
  const [ai, ocr] = await Promise.all([Promise.resolve(getAiServiceStatus()), getOcrRuntimeStatus()]);
  return NextResponse.json({ ai, ocr, presets: getAiProviderPresets() });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const [ai, ocr] = await Promise.all([Promise.resolve(getAiServiceStatus()), getOcrRuntimeStatus()]);
  if (body?.action === "testAll") {
    const testAll = await testConfiguredAiProviders();
    return NextResponse.json({
      ai,
      ocr,
      presets: getAiProviderPresets(),
      testAll,
    });
  }

  const test = await testAiProviderConnection(body?.connection || {});
  return NextResponse.json({
    ai,
    ocr,
    presets: getAiProviderPresets(),
    test,
  });
}
