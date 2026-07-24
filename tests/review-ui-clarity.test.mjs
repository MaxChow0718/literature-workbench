import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("review UI exposes one primary task and defers secondary work", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /coreVerificationPending/);
  assert.match(source, /当前任务完成前无需处理/);
  assert.match(source, /查看系统生成的候选稿/);
  assert.match(source, /当前还不能定题/);
  assert.match(source, /先说清一个真正的问题/);
  assert.match(source, /已有认识/);
  assert.match(source, /尚未回答/);
  assert.match(source, /为什么值得研究/);
  assert.match(source, /如何验证/);
});

test("saved reviews are tied to the source state instead of being refreshed forever", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /lw\.latestReviewWorkspace\.v3/);
  assert.match(source, /lw\.latestReviewWorkspace\.v2/);
  assert.match(source, /sourceFingerprint/);
  assert.match(source, /currentFingerprint === savedWorkspace\.sourceFingerprint/);
  assert.match(source, /旧综述已停止恢复/);
});

test("a generated review is saved against the final evidence state created during generation", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /fetch\("\/api\/claims", \{ cache: "no-store" \}\)/);
  assert.match(source, /fetch\("\/api\/knowledge-nodes", \{ cache: "no-store" \}\)/);
  assert.match(source, /finalSourceFingerprint = buildReviewWorkspaceFingerprint/);
  assert.match(source, /sourceFingerprint: finalSourceFingerprint/);
});

test("legacy core-verification links are upgraded to refresh and open the next paper", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /function normalizeCoreVerificationActionHref\(href\?: string \| null\)/);
  assert.match(source, /url\.searchParams\.set\("returnTo", "\/review\?refreshCore=1&advanceCore=1#core-verification"\)/);
  assert.match(source, /nextCoreHref = normalizeCoreVerificationActionHref/);
  assert.match(source, /href=\{normalizeCoreVerificationActionHref\(result\.overallGate\.actionHref\)\}/);
});

test("returning to the core queue never claims an unsaved verification was saved", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /已返回核心核验队列，正在按当前保存状态重新计算证据门槛和综述准备度/);
  assert.doesNotMatch(source, /本篇核验已保存，正在重新计算核心队列/);
});

test("paper verification keeps the global navigation in the review context", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "layout", "app-shell.tsx"), "utf8");
  assert.match(source, /const searchParams = new URLSearchParams\(window\.location\.search\)/);
  assert.match(source, /pathname\.startsWith\("\/papers\/"\) && searchParams\.get\("source"\) === "review-core"/);
  assert.match(source, /if \(isCoreVerificationContext\) return item\.href === "\/review"/);
});

test("research gaps start collapsed and verification denominators are named", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /useState<number \| null>\(null\)/);
  assert.match(source, /候选池第/);
  assert.match(source, /完成 \{plan\.requiredForDraft\} 篇即可进入下一步/);
  assert.doesNotMatch(source, /投稿前候选稿 \{result\.submissionCandidate\.score\}/);
  assert.doesNotMatch(source, /<Badge tone=\{report\.tone\}>\{report\.score\} 分<\/Badge>/);
  assert.match(source, /素材覆盖度 \{report\.score\}\/100/);
});

test("core verification offers bounded AI preparation without pretending it is human review", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  const route = await readFile(path.join(projectRoot, "src", "app", "api", "research", "rebuild-key-info", "route.ts"), "utf8");
  assert.match(source, /AI 预处理只生成候选卡片，不会增加“已核验”数量/);
  assert.match(source, /preparablePapers[\s\S]*slice\(0, 5\)/);
  assert.match(source, /\/api\/research\/rebuild-key-info/);
  assert.match(route, /normalizeLocalResultUrl/);
  assert.match(route, /candidate\.startsWith\("\/"\) && !candidate\.startsWith\("\/\/"\)/);
});

test("cross-paper verification leads to the verified draft or an explicit repair action", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /reachesVerifiedDraftGate/);
  assert.match(source, /跨文献判断达到正文门槛/);
  assert.match(source, /查看已确认综述段落/);
  assert.match(source, /重新比较文献/);
  assert.match(source, /先回到核心文献补原文证据/);
});

test("cross-paper evidence opens the exact page and source sentence", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /readerParams\.set\("page", String\(source\.pageNumber\)\)/);
  assert.match(source, /q: source\.originalText/);
});

test("AI writing directions keep empirical designs explicitly unverified", async () => {
  const route = await readFile(path.join(projectRoot, "src", "app", "api", "review", "top-journal", "route.ts"), "utf8");
  assert.match(route, /empiricalPath: asUnverifiedDesignSuggestion\(cleanAcademic\(direction\.empiricalPath/);
  assert.match(route, /buildReviewCorpusBoundary\(cards\.map/);
  assert.match(route, /stripReviewBoundaryProgress\(localPackage\.thesis\.boundary\)/);
  assert.match(route, /replace\(\/\^当前仅用于选题和综述框架/);
  assert.doesNotMatch(route, /cleanAcademic\(ai\.thesis\?\.boundary/);
  assert.match(route, /不预设首创性/);
  assert.doesNotMatch(route, /更像“主题堆积”/);
});

test("an explicit topic with zero matches never falls back to the whole library", async () => {
  const route = await readFile(path.join(projectRoot, "src", "app", "api", "review", "top-journal", "route.ts"), "utf8");
  assert.match(route, /code: "NO_TOPIC_MATCH"/);
  assert.match(route, /系统不会改用无关文献凑出综述/);
  assert.doesNotMatch(route, /const scopeCandidates = paperLevelMatches\.length \? paperLevelMatches : cards/);
});

test("review source selection defaults to the research direction and bounds long libraries", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /useState<"all" \| "topic" \| "processed" \| "review">\("topic"\)/);
  assert.match(source, /const \[visiblePaperLimit, setVisiblePaperLimit\] = useState\(24\)/);
  assert.match(source, /const displayedPapers = useMemo\(\(\) => visiblePapers\.slice\(0, visiblePaperLimit\)/);
  assert.match(source, /全库 \$\{papers\.length\} 篇只是候选池/);
  assert.match(source, /不需要逐篇勾选/);
  assert.match(source, /默认由系统按研究方向筛选/);
  assert.match(source, /再显示 24 篇/);
  assert.match(source, /const analysisPapers = useMemo/);
  assert.match(source, /paperIds: analysisPapers\.map/);
  assert.match(source, /候选池 \{candidatePaperCount\} 篇/);
  assert.match(source, /当前按研究方向快速匹配 \$\{paperCount\} 篇/);
  assert.doesNotMatch(source, /当前范围较大。研究单一主题时，先用上方“选择文献与方向”筛成一组/);
});

test("review parsing status follows readable page text instead of the reading-status label", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "review", "review-client.tsx"), "utf8");
  assert.match(source, /function paperHasParsedText\(paper: Paper\)/);
  assert.match(source, /paper\._count\?\.pageTexts/);
  assert.match(source, /papers\.filter\(paperHasParsedText\)/);
  assert.match(source, /paperHasParsedText\(paper\) \? "已解析" : "待处理"/);
});
