import { promises as fs } from "node:fs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { pdfStorageDir } from "@/lib/storage";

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
    await fs.mkdir(pdfStorageDir, { recursive: true });
    await fs.access(pdfStorageDir);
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
