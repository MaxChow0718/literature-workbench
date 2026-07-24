import assert from "node:assert/strict";
import test from "node:test";
import { hasAnyExactTag, hasExactTag, splitTags } from "../src/lib/tag-state.mjs";

test("待用户确认不能被误判为用户确认", () => {
  assert.equal(hasExactTag("AI跨文献综合,待用户确认,需核页码", "用户确认"), false);
  assert.equal(hasExactTag("AI跨文献综合,用户确认,需核页码", "用户确认"), true);
});

test("tag parsing supports Chinese and English separators", () => {
  assert.deepEqual(splitTags("用户确认，需核页码;强证据链"), ["用户确认", "需核页码", "强证据链"]);
  assert.equal(hasAnyExactTag("AI复核未通过,不可采用", ["不可采用", "用户确认"]), true);
});
