import assert from "node:assert/strict";
import test from "node:test";
import { isClosedKeyInfoSourceReview, resolveIgnoredKeyInfoField } from "../src/lib/key-info-review-state.mjs";
import { selectConfirmedKeyInfoInput } from "../src/lib/key-info-confirmation-policy.mjs";

test("ignoring a weaker AI suggestion preserves an existing official field", () => {
  assert.deepEqual(resolveIgnoredKeyInfoField("2017 年江苏省两县农户调查数据"), {
    value: "2017 年江苏省两县农户调查数据",
    status: "edited",
    preservedOfficial: true,
  });
});

test("ignoring an empty field keeps it excluded", () => {
  assert.deepEqual(resolveIgnoredKeyInfoField(""), {
    value: "",
    status: "ignored",
    preservedOfficial: false,
  });
});

test("explicitly confirmed human text wins over generated text", () => {
  const selected = selectConfirmedKeyInfoInput(
    { mainArguments: "人工核验后的完整学术判断" },
    { mainArguments: "AI 自动压缩文本" },
    "mainArguments",
  );
  assert.deepEqual(selected, { value: "人工核验后的完整学术判断", fromUser: true });
});

test("a not-applicable field stays closed even when a provisional candidate is retained for traceability", () => {
  assert.equal(isClosedKeyInfoSourceReview({
    reviewStatus: "not_applicable",
    suggestionType: "not_applicable",
    provisionalSuggestion: "仅供追溯的候选内容",
  }), true);
});
