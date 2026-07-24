import assert from "node:assert/strict";
import test from "node:test";
import { formatApaAuthors, formatCitationRecord, formatGbAuthors, normalizeCitationDoi, splitPageRange } from "../src/lib/citation-format.mjs";

const paper = {
  title: "Agricultural Extension: Good Intentions and Hard Realities",
  year: 2004,
  journal: "The World Bank Research Observer",
  volume: "19",
  issue: "1",
  pages: "41-60",
  doi: "https://doi.org/10.1093/wbro/lkh013",
};

test("APA formats western author names and complete journal coordinates", () => {
  const value = formatCitationRecord(paper, ["Jock R. Anderson", "Gershon Feder"], "apa");
  assert.equal(
    value,
    "Anderson, J. R., & Feder, G. (2004). Agricultural Extension: Good Intentions and Hard Realities. The World Bank Research Observer, 19(1), 41-60. https://doi.org/10.1093/wbro/lkh013",
  );
});

test("GB/T formats western author surnames and initials", () => {
  const value = formatCitationRecord(paper, ["Jock R. Anderson", "Gershon Feder"], "gbt7714");
  assert.equal(
    value,
    "ANDERSON J R, FEDER G. Agricultural Extension: Good Intentions and Hard Realities[J]. The World Bank Research Observer, 2004, 19(1): 41-60. DOI:10.1093/wbro/lkh013.",
  );
});

test("Chinese names remain readable and long author lists use 等", () => {
  assert.equal(formatApaAuthors(["王小明", "李华"]), "王小明, & 李华");
  assert.equal(formatGbAuthors(["王小明", "李华", "周强", "陈平"]), "王小明, 李华, 周强, 等");
});

test("DOI and page range normalization are deterministic", () => {
  assert.equal(normalizeCitationDoi("DOI: https://doi.org/10.1000/test."), "10.1000/test");
  assert.deepEqual(splitPageRange("41–60"), { start: "41", end: "60" });
  assert.deepEqual(splitPageRange("e12345"), { start: "e12345", end: "" });
});
