import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const checks = {
    app: "ok",
    database: "ok",
    storage: "ok",
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    checks.database = error instanceof Error ? error.message : "database check failed";
  }

  try {
    const pdfDir = path.join(process.cwd(), "storage", "pdfs");
    await fs.mkdir(pdfDir, { recursive: true });
    await fs.access(pdfDir);
  } catch (error) {
    checks.storage = error instanceof Error ? error.message : "storage check failed";
  }

  const ok = Object.values(checks).every((value) => value === "ok");
  return NextResponse.json(
    {
      ok,
      service: "literature-workbench",
      time: new Date().toISOString(),
      checks,
    },
    { status: ok ? 200 : 503 },
  );
}
