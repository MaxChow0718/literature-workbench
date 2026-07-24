import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("completed metadata and citation tools stay collapsed while key-info review is primary", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "paper-detail-client.tsx"), "utf8");
  assert.match(source, /第 1 步：基础信息与引用/);
  assert.match(source, /open=\{metadataReviewOpen \|\| metadataIssueCount > 0 \|\| \(isCoreVerificationWorkflow && activeCoreWorkflowCheckId === "metadata"\)\}/);
  assert.match(source, /已完成，可展开编辑/);
  assert.match(source, /id="key-info-review"[\s\S]{0,360}open=\{hasPendingKeyInfoReview \|\| keyInfoIssueCount > 0 \|\| \(isCoreVerificationWorkflow && activeCoreWorkflowCheckId === "analysis"\)\}/);
});

test("core-paper verification keeps one active gate and records a distinct reviewed state", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "paper-detail-client.tsx"), "utf8");
  assert.match(source, /const isCoreVerificationWorkflow = workflowSource === "review-core"/);
  assert.match(source, /const activeCoreWorkflowCheckId = coreFocusOverride \?\? nextCoreWorkflowCheck\?\.id \?\? "review"/);
  assert.match(source, /现在只做：\{checks\.find\(\(check\) => check\.id === activeCheckId\)\?\.label \|\| "完成本篇"\}/);
  assert.match(source, /readingStatus: "reviewed"/);
  assert.match(source, /window\.location\.assign\(safeReturnTo\)/);
  assert.match(source, /source=review-core&returnTo=\$\{encodeURIComponent\(safeReturnTo\)\}/);
  assert.match(source, /const coreDetailReturnTo = `\/papers\/\$\{encodeURIComponent\(paperId\)\}\?source=review-core/);
  assert.match(source, /readerReturnTo=\{isCoreVerificationWorkflow \? coreDetailReturnTo : undefined\}/);
  assert.match(source, /params\.set\("returnTo", returnTo\)/);
});

test("metadata actions open their destination before scrolling", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "paper-detail-client.tsx"), "utf8");
  assert.match(source, /function scrollToMetadataReview\(\) \{\s*setMetadataReviewOpen\(true\)/);
  assert.match(source, /function scrollToMetadataField\(field: keyof MetadataDraft\) \{\s*setMetadataReviewOpen\(true\)/);
  assert.match(source, /target instanceof HTMLDetailsElement\) target\.open = true/);
});

test("key-info review distinguishes retaining an official value from dropping a field", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "paper-detail-client.tsx"), "utf8");
  assert.match(source, /已忽略.*AI 建议，并保留当前正式值/);
  assert.match(source, /保留正式值/);
  assert.match(source, /忽略此项/);
});

test("confirmed key-info no longer reappears as a pending AI suggestion", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "paper-detail-client.tsx"), "utf8");
  assert.match(source, /const reviewPending = isOpenKeyInfoReview\(pending\) \? pending : null/);
  assert.match(source, /buildKeyInfoDraft\(nextPaper, reviewPending\)/);
  assert.match(source, /buildKeyInfoFieldStatus\(keyInfo, reviewPending, nextPaper\)/);
  assert.match(source, /hasPendingKeyInfoReview && isAdoptableKeyInfoSuggestion/);
  assert.match(source, /hasPendingKeyInfoReview \? visibleKeyInfoFields : savedKeyInfoFields/);
  assert.match(source, /尚未形成可靠判断的 \{missingKeyInfoFields\.length\} 项/);
});

test("key-info evidence links carry a located page into the reader", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "paper-detail-client.tsx"), "utf8");
  assert.match(source, /params\.set\("page", String\(pageNumber\)\)/);
  assert.match(source, /pageNumber: source\?\.pageNumber/);
  assert.match(source, /isEvidenceRoleCompatible\(fieldKey, sourceText\)/);
});

test("paper detail exposes a compact verification result and defers repair tools", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "paper-detail-client.tsx"), "utf8");
  assert.match(source, /<PaperVerificationSnapshot/);
  assert.match(source, /本篇核验结论/);
  assert.match(source, /已核对并保存/);
  assert.match(source, /系统谨慎判断 · 不是作者原句/);
  assert.match(source, /当前未找到作者明确说明/);
  assert.match(source, /PDF、题录或识别有问题时再展开修复/);
});

test("reviewed multi-hypothesis summaries stay adoptable without admitting raw source paragraphs", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "paper-detail-client.tsx"), "utf8");
  assert.match(source, /isReviewedStructuredHypothesisSummary\(key, text, source\)/);
  assert.match(source, /source\?\.suggestionType !== "reviewable_evidence_judgment"/);
  assert.match(source, /evidenceConfidence < 0\.72 \|\| suggestionConfidence < 0\.56/);
  assert.match(source, /基于上述分析\.\{0,20\}提出如下假设\|假设\\s\*H\\d/);
  assert.match(source, /作者预期\|本文预期\|研究预期\|作者提出\|作者假定/);
});

test("paper write routes reject question-mark corruption before it reaches confirmed fields", async () => {
  const patchRoute = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "[id]", "route.ts"), "utf8");
  const confirmRoute = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "[id]", "key-info", "confirm", "route.ts"), "utf8");
  assert.match(patchRoute, /isLikelyMojibake\(body\[field\]\)/);
  assert.match(patchRoute, /检测到疑似乱码或问号串，已拒绝写入/);
  assert.match(confirmRoute, /if \(isLikelyMojibake\(text\)\) return true/);
});
