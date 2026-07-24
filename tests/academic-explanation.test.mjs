import assert from "node:assert/strict";
import test from "node:test";
import {
  academicExplanationQualityIssue,
  buildAcademicExplanationFallback,
} from "../src/lib/academic-explanation.mjs";

test("中文解释不能只是把中文原句原样返回", () => {
  const source = "农业社会化服务通过生产托管缓解劳动力不足，并推动土地规模经营。";
  assert.match(
    academicExplanationQualityIssue(source, {
      translation: source,
      conciseMeaning: source,
      academicMeaning: source,
    }),
    /重复原文|解释增量不足/,
  );
});

test("中文解释需要区分简洁判断、学术含义和适用边界", () => {
  const source = "农业社会化服务通过生产托管缓解劳动力不足，并推动土地规模经营。";
  assert.equal(
    academicExplanationQualityIssue(source, {
      conciseMeaning: "生产托管可以替代部分家庭自有劳动力投入。",
      academicMeaning: "该句提示社会化服务可能通过要素替代和规模经营两条渠道影响农户生产决策。",
      mechanism: "服务供给替代劳动投入，并降低规模经营的组织成本。",
      boundary: "这只是机制线索，不能单独证明收入效应或因果关系。",
    }),
    "",
  );
});

test("真实 AI 失败时不再用原文复述伪装成解释", () => {
  const fallback = buildAcademicExplanationFallback("原文句子", "接口超时");
  assert.equal(fallback.translation, "");
  assert.doesNotMatch(fallback.academicMeaning, /^原文句子$/);
  assert.equal(fallback.boundary, "接口超时");
});
