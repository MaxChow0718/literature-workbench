import assert from "node:assert/strict";
import test from "node:test";
import { buildSubmissionCandidate } from "../src/lib/submission-candidate.mjs";

const evidence = (paperId, pageNumber = null, decision = "support") => ({
  paperId,
  paperTitle: `文献${paperId}`,
  authors: `作者${paperId}`,
  year: "2024",
  pageNumber,
  originalText: "结果表明，服务采用能够降低生产组织成本。",
  explanation: "该结果直接支持服务采用降低组织成本的判断。",
  decision,
});

test("没有跨文献支撑时不会自动拼出可投稿段落", () => {
  const result = buildSubmissionCandidate({ confirmed: [], pending: [] });
  assert.equal(result.status, "blocked");
  assert.equal(result.paragraphs.length, 0);
  assert.match(result.nextAction, /两篇独立文献/);
});

test("自动预写作先形成连贯学术段落，同时保留判断、证据和边界", () => {
  const result = buildSubmissionCandidate({
    confirmed: [],
    pending: [{
      id: "c1",
      title: "服务采用降低组织成本",
      statement: "农业社会化服务可能通过降低生产组织成本改善经营绩效。",
      boundary: "当前只覆盖两项农户调查研究。",
      coherent: true,
      paperCount: 2,
      evidenceCount: 2,
      evidence: [evidence("a", 3), evidence("b", 7)],
      status: "pending",
      reasons: ["尚未由用户确认"],
    }],
  });
  assert.equal(result.status, "preflight");
  assert.equal(result.label, "待核验候选段落");
  assert.equal(result.paragraphs.length, 1);
  assert.match(result.paragraphs[0].draft, /现有文献形成了一个仍需核验的初步判断/);
  assert.match(result.paragraphs[0].draft, /作者a（2024）指出/);
  assert.match(result.paragraphs[0].parts.judgement, /AI 学术判断/);
  assert.match(result.paragraphs[0].parts.evidence, /交叉证据/);
  assert.match(result.paragraphs[0].parts.boundary, /适用边界/);
  assert.equal(result.metrics.sourcePaperCount, 2);
});

test("自动定位但未人工核对的页码不会冒充正式页码", () => {
  const result = buildSubmissionCandidate({
    confirmed: [],
    pending: [{
      id: "c2",
      title: "数字能力改善市场连接",
      statement: "数字能力可能通过改善市场连接提高经营绩效。",
      boundary: "当前只覆盖两项调查研究。",
      coherent: true,
      paperCount: 2,
      evidenceCount: 2,
      evidence: [evidence("a", 1, "unreviewed"), evidence("b", 5, "unreviewed")],
      status: "pending",
      reasons: ["尚未由用户确认"],
    }],
  });
  assert.match(result.paragraphs[0].evidence[0].pageLabel, /自动定位，待核/);
  assert.equal(result.metrics.autoPageRatio, 100);
  assert.equal(result.metrics.verifiedPageRatio, 0);
  assert.match(result.blockers.join("；"), /人工核对页码覆盖率 0%/);
});

test("evidence clauses do not produce mechanical sentences such as 表明提供了", () => {
  const result = buildSubmissionCandidate({
    confirmed: [],
    pending: [{
      id: "c3",
      title: "数字能力改善市场连接",
      statement: "数字能力可能改善农户的市场连接。",
      boundary: "当前只覆盖两项调查研究。",
      coherent: true,
      paperCount: 2,
      evidenceCount: 2,
      evidence: [
        { ...evidence("a", 2), explanation: "提供了数字能力改善市场连接的路径证据，可用于支撑机制讨论。" },
        { ...evidence("b", 4), explanation: "补充了不同地区数字基础设施的边界条件，适合支撑异质性讨论。" },
      ],
      status: "pending",
      reasons: ["尚未由用户确认"],
    }],
  });
  assert.match(result.paragraphs[0].draft, /作者a（2024）的研究提供了/);
  assert.match(result.paragraphs[0].draft, /作者b（2024）的研究补充了/);
  assert.doesNotMatch(result.paragraphs[0].draft, /表明，提供了|指出，补充了|可用于支撑|适合支撑/);
});
