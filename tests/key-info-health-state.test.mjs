import test from "node:test";
import assert from "node:assert/strict";
import { resolveKeyInfoHealthState } from "../src/lib/key-info-health-state.mjs";

test("a confirmed extraction is not re-opened as a pending AI suggestion", () => {
  assert.deepEqual(
    resolveKeyInfoHealthState([{ status: "confirmed", resultJson: '{"researchTopic":"已确认主题"}' }]),
    { reviewStatus: "confirmed", activeSuggestionResultJson: null, confirmedResultJson: '{"researchTopic":"已确认主题"}' },
  );
});

test("an open draft remains the active review even when a confirmed version exists", () => {
  assert.deepEqual(
    resolveKeyInfoHealthState([
      { status: "pending", resultJson: '{"researchTopic":"新建议"}' },
      { status: "confirmed", resultJson: '{"researchTopic":"正式主题"}' },
    ]),
    { reviewStatus: "pending", activeSuggestionResultJson: '{"researchTopic":"新建议"}', confirmedResultJson: '{"researchTopic":"正式主题"}' },
  );
});
