import test from "node:test";
import assert from "node:assert/strict";
import { assessCrossPaperStatementCoherence, buildCrossPaperSynthesis } from "../src/lib/review-synthesis.mjs";

function source(id, paperId, title, explanation, pageNumber = 3) {
  return {
    id,
    paperId,
    originalText: `${title}的原文证据表明，这一机制在特定样本和研究情境中得到经验支持。`,
    explanationZh: explanation,
    pageNumber,
    paper: { id: paperId, title, year: 2024, journal: "农业经济问题", doi: `10.1/${paperId}` },
  };
}

function claim(overrides = {}) {
  return {
    id: "claim-1",
    title: "社会化服务通过降低交易成本促进小农户增收",
    topic: "农业社会化服务",
    statement: "农业社会化服务能够通过降低信息搜寻和要素配置成本改善小农户收入表现",
    explanation: "不同研究分别从服务可得性与交易成本角度提供了相近证据",
    applicableSection: "文献综述",
    tags: "AI跨文献综合,待用户确认",
    evidences: [
      source("e1", "p1", "文献甲", "服务组织降低了农户获取生产要素的信息成本"),
      source("e2", "p2", "文献乙", "托管服务改善了小农户的要素配置效率"),
    ],
    evidenceLinks: [],
    ...overrides,
  };
}

test("pending cross-paper claims never enter formal review prose", () => {
  const result = buildCrossPaperSynthesis([claim()], ["p1", "p2"]);
  assert.equal(result.confirmedCount, 0);
  assert.equal(result.pendingCount, 1);
  assert.equal(result.pending[0].paragraph, "");
  assert.match(result.nextAction, /先核验/);
});

test("claim-level review reminders do not invalidate evidence-specific explanations", () => {
  const result = buildCrossPaperSynthesis([
    claim({
      explanation: "三篇研究从市场转型、制度冲突和垂直协作解释交易成本机制。正式写作前仍需核对页码、研究对象和识别边界。",
      evidences: [
        source("e1", "p1", "文献甲", "证据 1/2 表明服务组织降低了农户获取生产要素的信息成本"),
        source("e2", "p2", "文献乙", "证据 2/2 表明托管服务改善了小农户的要素配置效率"),
      ],
    }),
  ], ["p1", "p2"]);
  assert.equal(result.pendingCount, 1);
  assert.deepEqual(result.pending[0].reasons, ["尚未由用户确认这条跨文献判断"]);
});

test("only user-confirmed claims with two independent papers produce a verified paragraph", () => {
  const result = buildCrossPaperSynthesis([claim({ tags: "AI跨文献综合,用户确认,需核页码" })], ["p1", "p2"]);
  assert.equal(result.confirmedCount, 1);
  assert.equal(result.verifiedParagraphCount, 1);
  assert.equal(result.confirmed[0].paperCount, 2);
  assert.match(result.confirmed[0].paragraph, /文献甲/);
  assert.match(result.confirmed[0].paragraph, /文献乙/);
  assert.match(result.confirmed[0].paragraph, /适用边界/);
});

test("located evidence replaces stale pending-page wording in review prose", () => {
  const result = buildCrossPaperSynthesis([
    claim({
      tags: "AI跨文献综合,用户确认",
      evidences: [
        source("e1", "p1", "文献甲", "证据来自《文献甲》（2024，页码待核），并支持信息成本机制。", 6),
        source("e2", "p2", "文献乙", "证据来自《文献乙》（2024，页码待补），并支持要素配置机制。", 9),
      ],
    }),
  ], ["p1", "p2"]);
  assert.equal(result.confirmedCount, 1);
  assert.match(result.confirmed[0].paragraph, /第 6 页/);
  assert.match(result.confirmed[0].paragraph, /第 9 页/);
  assert.doesNotMatch(result.confirmed[0].paragraph, /页码待核|页码待补/);
});

test("duplicate evidence from the same paper cannot create a cross-paper consensus", () => {
  const duplicate = source("e2", "p1", "文献甲", "同一篇文献中的另一条解释", 4);
  const result = buildCrossPaperSynthesis([claim({ evidences: [source("e1", "p1", "文献甲", "第一条解释"), duplicate] })]);
  assert.equal(result.confirmedCount, 0);
  assert.equal(result.pendingCount, 0);
});

test("selected-paper scope excludes evidence outside the requested review set", () => {
  const result = buildCrossPaperSynthesis([claim({ tags: "用户确认" })], ["p1"]);
  assert.equal(result.confirmedCount, 0);
  assert.equal(result.pendingCount, 0);
});

test("broken or template-like evidence is rejected instead of padded into prose", () => {
  const bad = source("e2", "p2", "文献乙", "根据文献内容生成，待人工确认");
  const result = buildCrossPaperSynthesis([claim({ tags: "用户确认", evidences: [source("e1", "p1", "文献甲", "有效解释"), bad] })]);
  assert.equal(result.confirmedCount, 0);
  assert.equal(result.pendingCount, 0);
});

test("reported results and unreported directions cannot be bundled into one consensus", () => {
  const statement = "数字乡村建设不仅提升农民收入，还可能影响城乡收入差距，但现有证据仅涉及研究设计，未报告具体影响方向。";
  const audit = assessCrossPaperStatementCoherence(statement);
  assert.equal(audit.ok, false);
  assert.match(audit.reasons[0], /已有结果/);

  const result = buildCrossPaperSynthesis([
    claim({
      statement,
      tags: "AI跨文献综合,用户确认",
    }),
  ], ["p1", "p2"]);
  assert.equal(result.confirmedCount, 0);
  assert.equal(result.pendingCount, 1);
  assert.equal(result.pending[0].coherent, false);
  assert.match(result.pending[0].reasons.join(" "), /方向待核/);
});

test("a result and a separately stated open question remain coherent", () => {
  const audit = assessCrossPaperStatementCoherence("已有研究发现数字乡村建设提高了农户收入；至于其是否改变城乡收入差距，现有材料只提供研究设计，影响方向仍待核验。");
  assert.equal(audit.ok, true);
});

test("explicit evidence roles create a layered paragraph with qualifications", () => {
  const result = buildCrossPaperSynthesis([
    claim({
      tags: "AI跨文献综合,用户确认",
      evidences: [
        { ...source("e1", "p1", "文献甲", "社会化服务降低了信息搜寻成本"), tags: "人工核验:支持" },
        { ...source("e2", "p2", "文献乙", "托管服务改善了要素配置效率"), tags: "人工核验:支持" },
        { ...source("e3", "p3", "文献丙", "这一机制在高交易半径地区明显减弱"), tags: "人工核验:限定" },
      ],
    }),
  ], ["p1", "p2", "p3"]);
  assert.equal(result.confirmedCount, 1);
  assert.equal(result.confirmed[0].supportPaperCount, 2);
  assert.equal(result.confirmed[0].boundaryEvidenceCount, 1);
  assert.match(result.confirmed[0].paragraphParts.judgment, /学术判断/);
  assert.match(result.confirmed[0].paragraphParts.evidence, /交叉证据/);
  assert.match(result.confirmed[0].paragraphParts.interpretation, /适用边界/);
  assert.match(result.confirmed[0].paragraphParts.boundary, /不能自动代表整个领域|正式写作/);
});

test("explicitly reviewed claims stay pending when only one paper directly supports", () => {
  const result = buildCrossPaperSynthesis([
    claim({
      tags: "AI跨文献综合,用户确认",
      evidences: [
        { ...source("e1", "p1", "文献甲", "社会化服务降低了信息搜寻成本"), tags: "人工核验:支持" },
        { ...source("e2", "p2", "文献乙", "该机制仅适用于经营规模较大的农户"), tags: "人工核验:限定" },
      ],
    }),
  ], ["p1", "p2"]);
  assert.equal(result.confirmedCount, 0);
  assert.equal(result.pendingCount, 1);
  assert.match(result.pending[0].reasons.join(" "), /只有 1 篇独立文献/);
});

test("AI role suggestions are exposed for review but never count as manual decisions", () => {
  const result = buildCrossPaperSynthesis([
    claim({
      evidences: [
        {
          ...source("e1", "p1", "文献甲", "社会化服务降低了信息搜寻成本"),
          tags: "AI预判:支持；AI预判置信度:86；AI预判理由:该句直接报告了与主判断一致的结果",
        },
        {
          ...source("e2", "p2", "文献乙", "托管服务改善了要素配置效率"),
          tags: "AI预判:限定；AI预判置信度:71；AI预判理由:该句只说明特定经营规模下的适用边界",
        },
      ],
    }),
  ], ["p1", "p2"]);
  assert.equal(result.pendingCount, 1);
  assert.equal(result.pending[0].reviewedEvidenceCount, 0);
  assert.equal(result.pending[0].hasExplicitVerification, false);
  assert.equal(result.pending[0].evidence[0].suggestedDecision, "support");
  assert.equal(result.pending[0].evidence[0].suggestionConfidence, 86);
  assert.match(result.pending[0].evidence[0].suggestionReason, /直接报告/);
});

test("partially saved reviews keep every unreviewed source visible", () => {
  const result = buildCrossPaperSynthesis([
    claim({
      evidences: [
        { ...source("e1", "p1", "文献甲", "社会化服务降低了信息搜寻成本"), tags: "人工核验:支持" },
        source("e2", "p2", "文献乙", "托管服务改善了要素配置效率"),
        source("e3", "p3", "文献丙", "研究样本只覆盖规模经营户，因此外推需要谨慎"),
      ],
    }),
  ], ["p1", "p2", "p3"]);
  assert.equal(result.pendingCount, 1);
  assert.equal(result.pending[0].evidence.length, 3);
  assert.equal(result.pending[0].reviewedEvidenceCount, 1);
  assert.equal(result.pending[0].evidence.filter((item) => item.decision === "unreviewed").length, 2);
});
