import test from "node:test";
import assert from "node:assert/strict";
import { isKeyInfoSuggestionImprovement } from "../src/lib/key-info-suggestion-quality.mjs";

test("accepts a grounded suggestion when the official field is empty", () => {
  assert.equal(isKeyInfoSuggestionImprovement("researchMethods", "", "双重差分模型"), true);
});

test("rejects a suggestion identical to the official field", () => {
  assert.equal(isKeyInfoSuggestionImprovement("researchTopic", "数字农业", "数字农业"), false);
});

test("rejects a generic method already covered by a richer official field", () => {
  const official = "非期望超效率MetaFrontier-Malmquist模型；核密度估计；半参数面板数据模型；合成控制法；中介效应模型";
  assert.equal(
    isKeyInfoSuggestionImprovement("researchMethods", official, "面板数据分析", { evidenceConfidence: 0.92, suggestionConfidence: 0.92 }),
    false,
  );
});

test("rejects a shorter list that drops established methods", () => {
  assert.equal(isKeyInfoSuggestionImprovement("researchMethods", "双重差分；工具变量；安慰剂检验", "双重差分"), false);
});

test("accepts a supported correction when the old method is demonstrably wrong", () => {
  assert.equal(
    isKeyInfoSuggestionImprovement("researchMethods", "面板数据分析", "问卷调查与风险游戏实验", { evidenceConfidence: 0.78 }),
    true,
  );
});

test("accepts a genuinely richer method suggestion", () => {
  assert.equal(isKeyInfoSuggestionImprovement("researchMethods", "双重差分", "多期双重差分；平行趋势检验；安慰剂检验"), true);
});

test("does not replace a longer original quotation with a shorter candidate", () => {
  assert.equal(isKeyInfoSuggestionImprovement("quotableStatements", "这是作者在结论部分给出的完整原文证据句。", "完整原文证据句"), false);
});

test("rejects a generic survey label when the official data source is more specific", () => {
  assert.equal(
    isKeyInfoSuggestionImprovement(
      "dataSources",
      "2017 年江苏省盐城市射阳县与南通市海安县农户调查数据",
      "问卷/调查数据",
      { evidenceConfidence: 0.76 },
    ),
    false,
  );
});
