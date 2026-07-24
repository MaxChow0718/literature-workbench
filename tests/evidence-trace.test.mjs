import test from "node:test";
import assert from "node:assert/strict";
import { buildClaimEvidenceTrace } from "../src/lib/evidence-trace.mjs";

test("buildClaimEvidenceTrace produces a complete page-level trace", () => {
  const trace = buildClaimEvidenceTrace({
    id: "claim-1",
    statement: "数字技术通过降低信息成本促进农户增收。",
    evidences: [
      {
        id: "evidence-1",
        paperId: "paper-1",
        excerptId: "excerpt-1",
        originalText: "研究结果表明，数字技术显著降低了农户获取市场信息的成本，并提高了家庭经营收入。",
        pageNumber: 12,
        explanationZh: "该句直接报告信息成本与经营收入的关系。",
        tags: "evidenceDecision:support",
        paper: {
          id: "paper-1",
          title: "数字技术与农户增收",
          journal: "中国农村经济",
          year: 2024,
          doi: "10.1234/example",
          authors: [{ author: { name: "张三" } }],
        },
        excerpt: { id: "excerpt-1", pageNumber: 12, sourceSection: "实证结果" },
      },
    ],
  });

  assert.equal(trace.status, "complete");
  assert.equal(trace.pageCoverage, 100);
  assert.equal(trace.sources[0].locatorLabel, "第 12 页 · 实证结果");
  assert.match(trace.sources[0].readerHref, /paperId=paper-1/);
  assert.match(trace.sources[0].readerHref, /page=12/);
  assert.match(trace.sources[0].readerHref, /claimId=claim-1/);
  assert.equal(trace.readerLocatorCoverage, 100);
});

test("buildClaimEvidenceTrace blocks evidence without source text", () => {
  const trace = buildClaimEvidenceTrace({
    id: "claim-2",
    statement: "农业社会化服务改善生产效率。",
    evidences: [
      {
        id: "evidence-2",
        paperId: "paper-2",
        originalText: "摘要",
        paper: { id: "paper-2", title: "农业社会化服务研究" },
      },
    ],
  });

  assert.equal(trace.status, "blocked");
  assert.equal(trace.sources[0].status, "blocked");
  assert.ok(trace.missing.some((item) => item.field === "sourceText"));
  assert.ok(trace.missing.some((item) => item.field === "pageNumber"));
});

test("buildClaimEvidenceTrace deduplicates mirrored evidence records", () => {
  const shared = {
    paperId: "paper-3",
    excerptId: "excerpt-3",
    originalText: "同一条原文证据会同时存在于 Evidence 与 EvidenceLink，但追溯视图只应展示一次。",
    pageNumber: 3,
    paper: { id: "paper-3", title: "证据追溯测试" },
    excerpt: { id: "excerpt-3", pageNumber: 3 },
  };
  const trace = buildClaimEvidenceTrace({
    id: "claim-3",
    statement: "镜像记录不应重复计数。",
    evidences: [{ id: "evidence-3", ...shared }],
    evidenceLinks: [{ id: "link-3", ...shared }],
  });

  assert.equal(trace.sourceCount, 1);
  assert.equal(trace.paperCount, 1);
});

test("page-level trace remains complete when optional excerpt anchor is missing", () => {
  const trace = buildClaimEvidenceTrace({
    id: "claim-4",
    statement: "农业服务通过规模经济降低生产成本。",
    evidences: [
      {
        id: "evidence-4",
        paperId: "paper-4",
        originalText: "研究结果显示，农业社会化服务通过集中采购与机械共享显著降低了单位生产成本。",
        pageNumber: 16,
        paper: {
          id: "paper-4",
          title: "农业社会化服务与生产成本",
          year: 2023,
          authors: [{ author: { name: "李四" } }],
        },
      },
    ],
  });

  assert.equal(trace.status, "complete");
  assert.equal(trace.completeCount, 1);
  assert.equal(trace.score, 91);
  assert.equal(trace.sources[0].locatorType, "page_text_query");
  assert.match(trace.sources[0].readerHref, /page=16/);
  assert.ok(trace.missing.some((item) => item.field === "excerptAnchor"));
});
