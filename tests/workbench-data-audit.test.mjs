import assert from "node:assert/strict";
import { after, test } from "node:test";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const databasePath = path.join(projectRoot, "prisma", "dev.db");
const pdfRoot = path.join(projectRoot, "storage", "pdfs");
process.env.DATABASE_URL = `file:${databasePath.replaceAll("\\", "/")}`;

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

after(async () => {
  await prisma.$disconnect();
});

test("working SQLite database passes integrity and foreign-key checks", async () => {
  assert.ok(existsSync(databasePath), `Working database is missing: ${databasePath}`);
  const integrity = await prisma.$queryRawUnsafe("PRAGMA integrity_check");
  assert.equal(Object.values(integrity[0] ?? {})[0], "ok");
  const foreignKeyViolations = await prisma.$queryRawUnsafe("PRAGMA foreign_key_check");
  assert.equal(foreignKeyViolations.length, 0);
});

test("referenced PDFs are controlled, unique, present, and size-matched", async () => {
  const papers = await prisma.paper.findMany({
    select: { id: true, pdfPath: true, storageKey: true, fileSize: true },
  });
  assert.ok(papers.length > 0, "Expected the working library to contain papers");

  const controlledRoot = path.resolve(pdfRoot);
  const references = new Map();
  for (const paper of papers) {
    const relativePath = paper.pdfPath || paper.storageKey;
    if (!relativePath) continue;
    assert.equal(path.isAbsolute(relativePath), false, `Paper ${paper.id} exposes an absolute PDF path`);
    const resolved = path.resolve(controlledRoot, relativePath);
    assert.ok(
      resolved === controlledRoot || resolved.startsWith(controlledRoot + path.sep),
      `Paper ${paper.id} escapes the controlled PDF directory`,
    );
    assert.ok(existsSync(resolved), `Paper ${paper.id} PDF is missing: ${relativePath}`);
    assert.ok(Number.isInteger(paper.fileSize), `Paper ${paper.id} references a PDF without a recorded size`);
    assert.equal(statSync(resolved).size, paper.fileSize, `Paper ${paper.id} PDF size differs from the database`);
    const normalized = path.relative(controlledRoot, resolved).replaceAll("\\", "/");
    assert.equal(references.has(normalized), false, `Papers ${references.get(normalized)} and ${paper.id} reference the same PDF`);
    references.set(normalized, paper.id);
  }

  const storedFiles = readdirSync(controlledRoot, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".pdf"))
    .map((entry) => entry.name.replaceAll("\\", "/"));
  assert.deepEqual([...storedFiles].sort(), [...references.keys()].sort(), "Controlled PDF storage contains an orphan or untracked file");
});

test("working data has at most one confirmed version and one open draft per paper", async () => {
  const records = await prisma.keyInfoExtraction.findMany({
    where: { status: { in: ["confirmed", "pending", "needs_review"] } },
    select: { id: true, paperId: true, status: true, resultJson: true },
  });
  const byPaper = new Map();
  for (const record of records) {
    assert.doesNotThrow(() => JSON.parse(record.resultJson), `KeyInfo ${record.id} contains invalid JSON`);
    const state = byPaper.get(record.paperId) ?? { confirmed: 0, openDraft: 0 };
    if (record.status === "confirmed") state.confirmed += 1;
    else state.openDraft += 1;
    byPaper.set(record.paperId, state);
  }
  for (const [paperId, state] of byPaper) {
    assert.ok(state.confirmed <= 1, `Paper ${paperId} has ${state.confirmed} confirmed KeyInfo versions`);
    assert.ok(state.openDraft <= 1, `Paper ${paperId} has ${state.openDraft} open KeyInfo drafts`);
  }
});

test("each open KeyInfo draft has exactly one matching pending suggestion and no orphan remains", async () => {
  const [drafts, suggestions] = await Promise.all([
    prisma.keyInfoExtraction.findMany({
      where: { status: { in: ["pending", "needs_review"] } },
      select: { paperId: true },
    }),
    prisma.aiSuggestion.findMany({
      where: { type: "key_info_extraction", status: "pending" },
      select: { id: true, paperId: true },
    }),
  ]);

  const draftCounts = countByPaper(drafts);
  const suggestionCounts = countByPaper(suggestions);
  for (const suggestion of suggestions) assert.ok(suggestion.paperId, `Pending KeyInfo suggestion ${suggestion.id} has no paper`);
  for (const paperId of new Set([...draftCounts.keys(), ...suggestionCounts.keys()])) {
    assert.equal(draftCounts.get(paperId) ?? 0, 1, `Paper ${paperId} must have exactly one open draft when a pending suggestion exists`);
    assert.equal(suggestionCounts.get(paperId) ?? 0, 1, `Paper ${paperId} must have exactly one pending suggestion for its open draft`);
  }
});

function countByPaper(items) {
  const counts = new Map();
  for (const item of items) {
    if (!item.paperId) continue;
    counts.set(item.paperId, (counts.get(item.paperId) ?? 0) + 1);
  }
  return counts;
}
