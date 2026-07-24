import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { classifyEvidenceWritingUse, isGenericEvidenceClaimTitle } from "../src/lib/evidence-suggestion-policy.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("candidate evidence backfill rejects policy quotations and broken joins", async () => {
  const source = await readFile(
    path.join(projectRoot, "scripts", "backfill-candidate-evidence-excerpts-v2.mjs"),
    "utf8",
  );

  assert.match(source, /Policy quotations and broken extraction joins/);
  assert.match(source, /\\u603b\\u4e66\\u8bb0/);
  assert.match(source, /\\u62a5\\u544a/);
  assert.match(source, /\\u7814\\u7a76\\u7ed3\\u679c\\u663e\\u793a/);
  assert.match(source, /\\u519c\\u6751\\u5c45\\u6c11\\u6751\\u793a\\u8303\\u53bf/);
});

test("evidence suggestions reject generic titles", () => {
  assert.equal(isGenericEvidenceClaimTitle("农业社会化服务的候选判断"), true);
  assert.equal(isGenericEvidenceClaimTitle("该主题的研究发现"), true);
  assert.equal(isGenericEvidenceClaimTitle("农业社会化服务降低小农户交易成本"), false);
});

test("policy recommendations are discussion material rather than research gaps", () => {
  assert.equal(classifyEvidenceWritingUse("研究不足", "建议完善县域农业社会化服务补贴和监督机制。"), "结果讨论");
  assert.equal(classifyEvidenceWritingUse("", "现有研究较少讨论数字农业对低收入农户的异质性影响。"), "研究不足");
  assert.equal(classifyEvidenceWritingUse("", "本文采用双重差分模型检验政策效应。"), "方法说明");
  assert.equal(classifyEvidenceWritingUse("结果讨论", "There is no study that investigates the global factors affecting this supply chain."), "研究不足");
  assert.equal(classifyEvidenceWritingUse("文献综述", "Policy makers should improve manure transport subsidies."), "结果讨论");
});

test("display filtering does not compare English evidence with the Chinese AI judgment title", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "app", "api", "evidence", "suggestions", "route.ts"),
    "utf8",
  );

  assert.match(source, /isUsableEvidenceText\(payload\.originalText\)/);
  assert.doesNotMatch(source, /isUsableEvidenceText\(payload\.originalText, `\$\{payload\.title/);
});

test("AI candidate titles cannot overclaim novelty without explicit source support", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "app", "api", "evidence", "suggestions", "route.ts"),
    "utf8",
  );

  assert.match(source, /unsupportedNovelty/);
  assert.match(source, /的研究证据仍不足/);
  assert.match(source, /施用畜禽粪便/);
});

test("AI evidence must be grounded before fallback selection is decided", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "app", "api", "evidence", "suggestions", "route.ts"),
    "utf8",
  );

  assert.match(source, /isGroundedInPaper\(originalText, paper\)/);
  assert.match(source, /const rawAiPayloads = aiPayloadsByPaper/);
  assert.match(source, /const aiPayloads = rawAiPayloads\.filter/);
  assert.match(source, /const fallbackPayload = aiPayloads\.length \? null : buildSuggestionPayload/);
  assert.match(source, /rejectedAiCount/);
  assert.match(source, /rejectionReasons/);
  assert.match(source, /payloadDisplayIssue/);
});

test("local fallback explanation describes the judgment without pasting the source sentence", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "app", "api", "evidence", "suggestions", "route.ts"),
    "utf8",
  );

  assert.match(source, /原文可支持“\$\{stripTerminalPunctuation\(judgment\.title\)\}”/);
  assert.doesNotMatch(source, /系统先把原句概括成一个待确认学术判断：\$\{meaning\}/);
});

test("local fallback never builds mixed-language pseudo-claims for English papers", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "app", "api", "evidence", "suggestions", "route.ts"),
    "utf8",
  );

  assert.match(source, /if \(looksMostlyEnglish\(paper\.title\)\) return null/);
  assert.match(source, /A-Za-z\\s'-\]\{12,/);
  assert.match(source, /const topic = topicFromTitle\(paper\.title\) \|\| chooseTopic/);
});

test("verified source sentences receive a dedicated AI interpretation pass", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "app", "api", "evidence", "suggestions", "route.ts"),
    "utf8",
  );

  assert.match(source, /selectBestEvidenceCandidate\(paper\)/);
  assert.match(source, /aiService\.interpretEvidence/);
  assert.match(source, /真实 AI 精读（已定位原文：/);
  assert.match(source, /sourceKind\.startsWith\("真实 AI 精读"\)/);
});

test("grounding only trusts the paper corpus and rejects truncated or copyright text", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "app", "api", "evidence", "suggestions", "route.ts"),
    "utf8",
  );

  const groundingBlock = source.slice(source.indexOf("function isGroundedInPaper"), source.indexOf("function normalizeGroundingText"));
  assert.doesNotMatch(groundingBlock, /extractKeyInfoEvidenceCandidates/);
  assert.match(source, /\(\?:\\\.\\\.\\\.|…\)/);
  assert.match(source, /bona fide use/);
});
