import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalPaperKey,
  duplicatePaperInfoById,
  findDuplicatePaperGroups,
  normalizeDoi,
} from "../src/lib/paper-identity.mjs";

test("same DOI is one canonical paper", () => {
  assert.equal(canonicalPaperKey({ doi: "https://doi.org/10.1000/XYZ" }), canonicalPaperKey({ doi: "doi:10.1000/xyz" }));
  assert.equal(normalizeDoi("DOI: 10.1000/XYZ"), "10.1000/xyz");
});

test("same normalized title is not counted twice", () => {
  assert.equal(
    canonicalPaperKey({ id: "a", title: "数字乡村建设对农民增收的影响.pdf" }),
    canonicalPaperKey({ id: "b", title: "数字乡村建设对农民增收的影响" }),
  );
});

test("duplicate groups join records by DOI or distinctive title", () => {
  const groups = findDuplicatePaperGroups([
    { id: "a", title: "居民数字化水平的增收与分配效应", doi: "10.1000/demo", authorNames: ["甲"] },
    { id: "b", title: "居民数字化水平的增收与分配效应.pdf", authorNames: ["甲", "乙"], journal: "中国工业经济" },
    { id: "c", title: "另一篇论文", doi: "10.1000/demo", authorNames: ["甲", "乙", "丙"], abstract: "x".repeat(100) },
  ]);

  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].papers.map((paper) => paper.id).sort(), ["a", "b", "c"]);
  assert.equal(groups[0].preferredId, "c");
});

test("generic placeholder titles are not treated as duplicates", () => {
  assert.equal(findDuplicatePaperGroups([
    { id: "a", title: "扫描文档" },
    { id: "b", title: "扫描文档" },
  ]).length, 0);
});

test("duplicate info marks the richer record as preferred without deleting either record", () => {
  const info = duplicatePaperInfoById([
    { id: "a", title: "数字农业促进农民增收研究", doi: "10.1000/demo", authorNames: ["甲"] },
    { id: "b", title: "数字农业促进农民增收研究", doi: "10.1000/demo", authorNames: ["甲", "乙"], journal: "农业经济问题", year: 2025 },
  ]);

  assert.equal(info.a.count, 2);
  assert.equal(info.a.isPreferred, false);
  assert.equal(info.b.isPreferred, true);
});
