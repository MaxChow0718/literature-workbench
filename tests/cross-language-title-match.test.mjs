import assert from "node:assert/strict";
import test from "node:test";
import { hasCrossLanguageTitleSupport } from "../src/lib/cross-language-title-match.mjs";

test("中文译名可以和英文论文题名及正文建立跨语言匹配", () => {
  assert.equal(
    hasCrossLanguageTitleSupport(
      "农业推广-良好意图与艰难现实：Anderson",
      "Agricultural Extension: Good Intentions and Hard Realities. This article provides a framework for extension systems.",
    ),
    true,
  );
});

test("只有泛化农业词时不能掩盖真正的题文错配", () => {
  assert.equal(
    hasCrossLanguageTitleSupport("数字农业促进农民增收", "This paper studies manure treatment costs and livestock waste recycling."),
    false,
  );
});
