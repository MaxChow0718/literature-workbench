import test from "node:test";
import assert from "node:assert/strict";
import { parseOptionalPaperIds } from "../src/lib/paper-selection-request.mjs";

test("omitting paperIds explicitly selects the whole-library workflow", () => {
  assert.deepEqual(parseOptionalPaperIds({ limit: 12 }), { ok: true, supplied: false, paperIds: [] });
});

test("paper selection rejects empty, nested and non-string identifiers", () => {
  assert.equal(parseOptionalPaperIds({ paperIds: [] }).ok, false);
  assert.equal(parseOptionalPaperIds({ paperIds: [["paper-1"]] }).ok, false);
  assert.equal(parseOptionalPaperIds({ paperIds: ["paper-1", 2] }).ok, false);
  assert.equal(parseOptionalPaperIds({ paperIds: ["paper-1", " "] }).ok, false);
});

test("paper selection trims, deduplicates and limits identifiers", () => {
  assert.deepEqual(parseOptionalPaperIds({ paperIds: [" paper-1 ", "paper-1", "paper-2"] }, { maxItems: 1 }), {
    ok: true,
    supplied: true,
    paperIds: ["paper-1"],
  });
});
