import test from "node:test";
import assert from "node:assert/strict";
import { stripAcademicTitleSubtitle } from "../src/lib/paper-title-match.mjs";

test("English hyphenated concepts stay in the title used for source matching", () => {
  assert.equal(
    stripAcademicTitleSubtitle("Operational costs and neglect of end-users are the main barriers.pdf"),
    "Operational costs and neglect of end-users are the main barriers",
  );
  assert.equal(
    stripAcademicTitleSubtitle("Crop-livestock systems and cost-benefit trade-offs"),
    "Crop-livestock systems and cost-benefit trade-offs",
  );
});

test("academic subtitle separators are still removed", () => {
  assert.equal(stripAcademicTitleSubtitle("数字乡村建设——基于县域面板的研究"), "数字乡村建设");
  assert.equal(stripAcademicTitleSubtitle("Digital agriculture - evidence from China"), "Digital agriculture");
});
