import assert from "node:assert/strict";
import test from "node:test";
import { citationSearchStem, extractLocalCitationMetadata } from "../src/lib/local-citation-metadata.mjs";

test("从本地参考文献交叉提取期刊年份期号和页码", () => {
  const title = "农业服务业促进粮食高质量发展了吗——基于272个地级市面板数据的门槛回归分析";
  const result = extractLocalCitationMetadata({
    title,
    documents: [
      { paperId: "a", paperTitle: "来源一", text: `参考文献\n李明文,王振华,张广胜. ${title}[J]. 农业技术经济, 2020(7): 4-16.` },
      { paperId: "b", paperTitle: "来源二", text: `［17］李明文等．农业服务业促进粮食高质量发展了吗：基于272个地级市面板数据的门槛回归分析［J］．农业技术经济，2020（7）：4—16．` },
    ],
  });

  assert.equal(result.journal, "农业技术经济");
  assert.equal(result.authors, "李明文; 王振华; 张广胜");
  assert.equal(result.year, 2020);
  assert.equal(result.issue, "7");
  assert.equal(result.pages, "4-16");
  assert.equal(result.independentSources, 2);
  assert.ok(result.confidence >= 0.9);
});

test("单条完整引用仍可作为待核建议", () => {
  const title = "农业服务业促进粮食高质量发展了吗——基于272个地级市面板数据的门槛回归分析";
  const result = extractLocalCitationMetadata({
    title,
    documents: [{ paperId: "a", paperTitle: "来源一", text: `8. 李明文,王振华,张广胜. ${title}[J]. 农业技术经济,2020(7):4~16.` }],
  });

  assert.equal(result.authors, "李明文; 王振华; 张广胜");
  assert.equal(result.journal, "农业技术经济");
  assert.equal(result.confidence, 0.78);
  assert.equal(result.independentSources, 1);
});

test("不完整正文提及不会被当成正式题录", () => {
  const result = extractLocalCitationMetadata({
    title: "数字农业促进农民增收研究",
    documents: [{ paperId: "a", text: "本文讨论数字农业促进农民增收研究，但没有给出完整参考文献。" }],
  });
  assert.equal(result, null);
});

test("为数据库检索生成稳定题名词干", () => {
  assert.equal(citationSearchStem("数字乡村建设、农村居民增收与城乡收入差距"), "数字乡村建设");
});
