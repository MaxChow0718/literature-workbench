import test from "node:test";
import assert from "node:assert/strict";
import { locateSourcePage } from "../src/lib/source-page-locator.mjs";

test("locateSourcePage finds a unique full-text match", () => {
  const result = locateSourcePage("农业社会化服务水平持续提升，并改善小农户的市场衔接能力。", [
    { pageNumber: 1, content: "无关内容。" },
    { pageNumber: 2, content: "研究发现，农业社会化服务水平持续提升，并改善小农户的市场衔接能力。" },
  ]);

  assert.deepEqual(result, { ok: true, pageNumber: 2, confidence: 1, method: "full_exact" });
});

test("locateSourcePage uses a unique long prefix when a table interrupts the sentence", () => {
  const source =
    "本人依据前人研究的理论成果和对江苏、湖北、四川三个省份的实地调研成果以及咨询相关的农业专家意见，依据系统性、一致性、层次性、可比性和可行性原则，整合不同视角的研究成果，从而筛选农业社会化服务服务水平的系统评价指标。";
  const result = locateSourcePage(source, [
    {
      pageNumber: 1,
      content:
        "1 农业社会化服务服务水平衡量指标 本人依据前人研究的理论成果和对江苏、湖北、四川三个省份的实地调研成果以及咨询相关的农业专家意见，依据系统性、一致性、层次性、可比性和可行性原则，整合不同视 准则层 生产资料服务水平 表1 指标体系。",
    },
    { pageNumber: 2, content: "角的研究成果，从而筛选农业社会化服务服务水平的系统评价指标。" },
  ]);

  assert.deepEqual(result, {
    ok: true,
    pageNumber: 1,
    confidence: 0.9,
    method: "unique_long_prefix",
  });
});

test("locateSourcePage refuses an ambiguous repeated prefix", () => {
  const repeated =
    "研究结果表明农业社会化服务能够促进农户增收并改善生产效率，但这一影响会受到地区条件、服务类型和经营规模的共同约束";
  const source = `${repeated}，并且需要结合样本特征、识别方法和制度背景谨慎解释，不能脱离原始研究设计直接推广。`;
  const result = locateSourcePage(source, [
    { pageNumber: 1, content: repeated },
    { pageNumber: 2, content: repeated },
  ]);

  assert.equal(result.ok, false);
  assert.equal(result.reason, "ambiguous");
});
