import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const officialFields = [
  "researchTopic",
  "researchObject",
  "researchRegion",
  "dataSources",
  "researchMethod",
  "theoreticalBases",
  "coreVariables",
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "quotableStatements",
  "relevanceToUser",
];
const officialWritePattern = new RegExp(`\\b(?:${officialFields.join("|")})\\s*:`, "g");

test("automatic extraction paths cannot write unconfirmed KeyInfo into Paper fields", async () => {
  const cases = [
    {
      file: "src/app/api/papers/route.ts",
      start: "async function autoSummarizeAndClassify",
      end: "async function createKnowledgeAndEvidenceSuggestions",
    },
    {
      file: "src/app/api/papers/batch/route.ts",
      start: "async function repairTextAndMetadataForPaper",
      end: "function withTimeout",
    },
    {
      file: "src/app/api/papers/[id]/ocr/route.ts",
      start: "export async function POST",
      end: null,
    },
    {
      file: "src/app/api/research/repair/route.ts",
      start: "export async function POST",
      end: "async function linkPaperExcerptsToKnowledgeNodes",
    },
  ];

  for (const item of cases) {
    const source = await readFile(path.join(projectRoot, item.file), "utf8");
    const startIndex = source.indexOf(item.start);
    const endIndex = item.end ? source.indexOf(item.end, startIndex + item.start.length) : source.length;
    assert.ok(startIndex >= 0 && endIndex > startIndex, `Could not isolate protected workflow in ${item.file}`);
    const workflow = source.slice(startIndex, endIndex);
    assert.deepEqual(workflow.match(officialWritePattern) ?? [], [], `${item.file} writes unconfirmed KeyInfo into Paper fields`);
  }
});

test("only confirmation commits prepared KeyInfo fields to Paper", async () => {
  const lifecycle = await readFile(path.join(projectRoot, "src/lib/key-info-lifecycle.mjs"), "utf8");
  assert.match(lifecycle, /confirmOpenKeyInfoDraft[\s\S]*tx\.paper\.update\([\s\S]*prepared\.paperData/);
});

test("generic suggestion updates cannot accept KeyInfo or reject it outside the lifecycle transaction", async () => {
  const route = await readFile(path.join(projectRoot, "src/app/api/ai-suggestions/route.ts"), "utf8");
  assert.match(route, /suggestion\.type === "key_info_extraction"/);
  assert.match(route, /requestedStatus !== "rejected"[\s\S]*status: 409/);
  assert.match(route, /rejectOpenKeyInfoSuggestion\(prisma, \{ suggestionId: suggestion\.id, userId \}\)/);
});

test("research cleanup coordinates KeyInfo field and suggestion cleanup through the lifecycle", async () => {
  const route = await readFile(path.join(projectRoot, "src/app/api/research/cleanup/route.ts"), "utf8");
  assert.match(route, /typeof body\.apply !== "boolean"/);
  assert.doesNotMatch(route, /Boolean\(body\.apply\)/);
  assert.match(route, /invalidateKeyInfoForPaperInTransaction\(tx,[\s\S]*mutate:[\s\S]*paper\.update/);
  assert.match(route, /rejectOpenKeyInfoDraftsInTransaction\(tx, \{ paperId, userId \}\)/);
  assert.match(route, /issue\.suggestionType !== "key_info_extraction"/);
});
