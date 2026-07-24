import { PrismaClient } from "@prisma/client";
import { normalizeKeyInfoSourceEvidenceQuality, normalizeKeyInfoSourceLifecycle } from "../src/lib/key-info-grounding.mjs";

const prisma = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");
const maxPapers = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 300);

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      keyInfoExtractions: {
        where: { status: "pending" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: maxPapers,
  });

  const changed = [];
  for (const paper of papers) {
    const extraction = paper.keyInfoExtractions[0];
    if (!extraction) continue;
    const parsed = parseJson(extraction.resultJson);
    if (!parsed.sources || typeof parsed.sources !== "object") continue;

    const fields = [];
    const downgradedFields = [];
    for (const [field, source] of Object.entries(parsed.sources)) {
      const lifecycle = normalizeKeyInfoSourceLifecycle(field, source);
      const evidence = normalizeKeyInfoSourceEvidenceQuality(field, lifecycle.source);
      if (!lifecycle.changed && !evidence.changed) continue;
      parsed.sources[field] = evidence.source;
      if (lifecycle.clearField || evidence.clearField) parsed[field] = "";
      fields.push(field);
      if (lifecycle.downgraded || evidence.downgraded) downgradedFields.push(field);
    }
    if (!fields.length) continue;
    const nextJson = JSON.stringify(parsed);

    if (!dryRun) {
      await prisma.keyInfoExtraction.update({
        where: { id: extraction.id },
        data: { resultJson: nextJson },
      });
    }
    changed.push({
      id: paper.id,
      title: paper.title,
      fields,
      downgradedFields,
    });
  }

  console.log(JSON.stringify({ mode: dryRun ? "dry-run" : "fix", changedCount: changed.length, changed: changed.slice(0, 100) }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
