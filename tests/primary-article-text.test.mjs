import test from "node:test";
import assert from "node:assert/strict";
import { primaryArticlePageTexts, trimPrimaryArticleBackMatter } from "../src/lib/primary-article-text.mjs";

test("primaryArticlePageTexts stops at references before a bundled next article", () => {
  const pages = [
    { pageNumber: 1, content: "文章标题\n摘要：本文研究农户风险偏好。\n一、引言\n正文内容" },
    { pageNumber: 2, content: "四、总结与讨论\n本文发现共担风险会改变农户选择。\n参考文献\n1. Example, A. Journal, 2020." },
    { pageNumber: 3, content: "另一篇文章标题\n内容提要：这是一篇不相关文章。\n关键词：生态补偿\nDOI:10.1/example" },
  ];
  const result = primaryArticlePageTexts(pages, "文章标题");
  assert.equal(result.length, 2);
  assert.match(result[1].content, /总结与讨论/);
  assert.doesNotMatch(result[1].content, /参考文献/);
  assert.equal(result.some((page) => /生态补偿/.test(page.content)), false);
});

test("trimPrimaryArticleBackMatter keeps body mentions but cuts a references heading", () => {
  const text = "本文在文献综述中讨论参考文献质量。\n" + "正文内容。".repeat(80) + "\n参考文献\n[1] Example";
  const result = trimPrimaryArticleBackMatter(text, { minCutIndex: 200 });
  assert.equal(result.reachedBackMatter, true);
  assert.match(result.content, /文献综述中讨论参考文献质量/);
  assert.doesNotMatch(result.content, /\[1\] Example/);
});
