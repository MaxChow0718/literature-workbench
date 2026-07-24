import test from "node:test";
import assert from "node:assert/strict";
import {
  findReaderArticleBodyStart,
  looksLikeLeadingYearProseContinuation,
  looksLikeReaderModelTableFragment,
  mergeReaderContinuationBlocks,
  mergeReaderCrossPageContinuations,
  stripInlineReaderChromeText,
  stripReaderFootnoteTailText,
} from "../src/lib/reader-block-refinement.mjs";

test("merges same-page Chinese continuation split before a book-title quote", () => {
  const result = mergeReaderContinuationBlocks([
    { kind: "paragraph", text: "2006 年，国务院发布", pageNumber: 1 },
    { kind: "paragraph", text: "《关于深化改革加强基层农业技术推广体系建设的意见》，要求各地全面推进改革。", pageNumber: 1 },
  ]);
  assert.equal(result.length, 1);
  assert.match(result[0].text, /国务院发布《关于深化改革/);
});

test("does not merge across pages or after a completed sentence", () => {
  assert.equal(
    mergeReaderContinuationBlocks([
      { kind: "paragraph", text: "第一段已经结束。", pageNumber: 1 },
      { kind: "paragraph", text: "第二段继续讨论改革问题。", pageNumber: 1 },
    ]).length,
    2,
  );
  assert.equal(
    mergeReaderContinuationBlocks([
      { kind: "paragraph", text: "第一页面尚未结束", pageNumber: 1 },
      { kind: "paragraph", text: "第二页面开始新的内容", pageNumber: 2 },
    ]).length,
    2,
  );
});

test("continuous reader repairs a sentence split exactly at a page boundary", () => {
  const result = mergeReaderCrossPageContinuations([
    { kind: "paragraph", text: "人才是乡村振兴的第一基础，但农民参与数字治理的参", pageNumber: 4 },
    { kind: "page", text: "第 5 页", pageNumber: 5 },
    { kind: "paragraph", text: "与度仍然不够。一方面，农民缺乏数字化思维。", pageNumber: 5 },
  ]);
  assert.equal(result.length, 2);
  assert.equal(result[0].text, "人才是乡村振兴的第一基础，但农民参与数字治理的参与度仍然不够。");
  assert.equal(result[0].endPageNumber, 5);
  assert.match(result[1].text, /^一方面/);
});

test("merges only the first continuation sentence and keeps later sentences readable", () => {
  const result = mergeReaderContinuationBlocks([
    { kind: "paragraph", text: "2006 年，国务院发布", pageNumber: 1 },
    {
      kind: "paragraph",
      text: "《关于加强基层农业技术推广体系建设的意见》，要求各地推进改革。2011 年，相关部门继续完善分类改革。",
      pageNumber: 1,
    },
  ]);
  assert.equal(result.length, 2);
  assert.match(result[0].text, /国务院发布《.+推进改革。$/);
  assert.match(result[1].text, /^2011 年/);
});

test("merges English continuation split after an abbreviated organization name", () => {
  const result = mergeReaderContinuationBlocks([
    { kind: "paragraph", text: "The workshop was convened by the World Bank and the U.", pageNumber: 1 },
    { kind: "paragraph", text: "Agency for International Development to review recent approaches.", pageNumber: 1 },
  ]);
  assert.equal(result.length, 1);
  assert.match(result[0].text, /the U\. Agency for International Development/);
});

test("keeps two complete English paragraphs separate", () => {
  const result = mergeReaderContinuationBlocks([
    { kind: "paragraph", text: "The first paragraph reports a complete finding.", pageNumber: 1 },
    { kind: "paragraph", text: "The second paragraph introduces a different argument with enough context.", pageNumber: 1 },
  ]);
  assert.equal(result.length, 2);
});

test("removes inline journal chrome without deleting article text", () => {
  assert.equal(
    stripInlineReaderChromeText("农技推广部门是基层较大的事业单位之一，RESEARCH ON KEY AREAS OF REFORM 89"),
    "农技推广部门是基层较大的事业单位之一，",
  );
});

test("stops rendering project and acknowledgement tails after article body", () => {
  const result = stripReaderFootnoteTailText(`风险共担研究仍有许多问题需要回答。本文以中国农民为研究对象，并讨论不同群体之间的偏好差异。${"正文证据。".repeat(30)}
* 项目来源：国家重大科学研究计划项目
“气候变化对社会经济系统的影响与适应策略”
(编号：2012CB955700)
感谢研究团队对问卷设计和数据收集所做的贡献。`);
  assert.match(result, /本文以中国农民为研究对象/);
  assert.doesNotMatch(result, /项目来源|2012CB955700|感谢研究团队/);
});

test("front-matter funding lines do not hide a later article heading", () => {
  const result = stripReaderFootnoteTailText(`基金项目：示例项目
项目编号：123
一、引言
本文讨论农业社会化服务的作用机制。`);
  assert.match(result, /一、引言/);
  assert.match(result, /作用机制/);
});

test("warming and ordinary prose are not mistaken for Min table fields", () => {
  assert.equal(
    looksLikeReaderModelTableFragment(
      "As global warming worsens, the average temperature in China has increased by 0.23 C since 1951.",
    ),
    false,
  );
  assert.equal(looksLikeReaderModelTableFragment("TFP Coefficient 0.231 0.104 3.220"), true);
});

test("finds an inline numbered introduction after first-page metadata", () => {
  const text = "Title Authors Abstract The study reports several results.1. Introduction The global climate has changed.";
  const start = findReaderArticleBodyStart(text);
  assert.equal(text.slice(start).startsWith("1. Introduction"), true);
  assert.equal(findReaderArticleBodyStart("The literature provides an introduction to this debate."), -1);
});

test("keeps prose continuations that begin with a forecast year", () => {
  const continuation =
    "2030. The United Nations Intergovernmental Panel on Climate change (IPCC, 2017) estimates that climate change may increase the risk of hunger and malnutrition by 20 % by 2050.";
  const bibliography = "2020. Smith, J. Agricultural productivity under climate change. Journal of Rural Studies, 12, 1-20.";

  assert.equal(looksLikeLeadingYearProseContinuation(continuation), true);
  assert.equal(looksLikeLeadingYearProseContinuation(bibliography), false);
});
