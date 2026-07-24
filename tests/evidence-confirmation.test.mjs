import test from "node:test";
import assert from "node:assert/strict";
import {
  applyAiEvidenceSuggestionMarker,
  applyEvidenceDecisionMarker,
  assessAdoptedEvidenceConfirmation,
  assessCrossPaperConfirmation,
  assessEvidenceDecisionSet,
  assessEvidenceReviewState,
  assessEvidenceSupportQuality,
  extractAiEvidenceSuggestion,
  extractEvidenceDecision,
  markEvidenceTagsConfirmed,
} from "../src/lib/evidence-confirmation.mjs";

test("accepts a synthesized academic claim with traceable source evidence", () => {
  const result = assessAdoptedEvidenceConfirmation({
    statement: "数字乡村示范政策能够通过改善要素配置持续提高农民收入",
    originalText: "研究结果表明，数字乡村示范政策显著提升了农民收入，且政策效应在三年后仍然存在。",
    explanation: "作者将收入增长归因于数字基础设施改善所带来的信息获取和要素配置效率提升。",
  });
  assert.equal(result.ok, true);
});

test("rejects generic candidate titles", () => {
  const result = assessAdoptedEvidenceConfirmation({
    statement: "农业社会化服务的候选判断",
    originalText: "农业社会化服务通过降低生产环节的交易成本，能够提高小农户参与现代农业的能力。",
    explanation: "该句说明社会化服务可能通过交易成本机制改善小农户的生产参与。",
  });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some((reason) => reason.includes("泛化")));
});

test("rejects source paste and template explanation", () => {
  const source = "研究结果表明，农业技术推广制度改革没有达到预期效果，仍需改善人员激励机制。";
  const result = assessAdoptedEvidenceConfirmation({
    statement: source,
    originalText: source,
    explanation: "这条候选证据来自《农业技术推广研究》，正式写作前仍需核对页码和上下文。",
  });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some((reason) => reason.includes("照抄")));
  assert.ok(result.reasons.some((reason) => reason.includes("模板")));
});

test("confirmed tags remove candidate state and retain page reminder", () => {
  assert.equal(markEvidenceTagsConfirmed("AI建议已采用,候选证据,待复核,待用户确认"), "用户确认,AI建议已采用,待核页码");
  assert.equal(markEvidenceTagsConfirmed("AI建议,候选证据,待用户确认"), "用户确认,AI建议已采用,待核页码");
});

test("explicit user confirmation wins over stale pending tags", () => {
  assert.deepEqual(assessEvidenceReviewState("用户确认,AI建议已采用,待用户确认"), {
    confirmed: true,
    pending: false,
    pendingTags: ["待用户确认"],
    contradictory: true,
    aiAssisted: true,
  });
  assert.equal(assessEvidenceReviewState("AI建议,待用户确认").pending, true);
});

test("generic support explanations cannot pass the confirmation gate", () => {
  const result = assessEvidenceSupportQuality({
    originalText: "研究结果表明，农业社会化服务参与程度越高，对农业生产技术效率的促进作用越明显。",
    explanation: "这句话可理解为：文献围绕农业社会化服务给出了一个研究发现或判断，适合先作为候选证据。",
  });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some((reason) => reason.includes("模板")));
});

test("accepts evidence-specific explanations in a cross-paper synthesis", () => {
  const result = assessEvidenceSupportQuality({
    originalText: "垂直协作能够降低农业服务外包中的交易成本，并进一步改善服务质量和土地生产率。",
    explanation: "证据 3/3 来自《农业社会化服务的组织机制》（2022，页码待核）。它表明：垂直协作可通过降低外包交易成本改善服务质量、服务成本和土地生产率；在“交易成本机制”综合中承担独立支撑或边界比较作用。",
  });
  assert.equal(result.ok, true);
});

test("cross-paper synthesis requires usable evidence from at least two papers", () => {
  assert.deepEqual(
    assessCrossPaperConfirmation("AI跨文献综合,待用户确认", [
      { paperId: "paper-a", originalText: "这是一条足够长且可以回到来源文献核验的原文证据句。", marker: "" },
    ]),
    { crossPaper: true, paperCount: 1, ok: false },
  );
  assert.equal(
    assessCrossPaperConfirmation("AI跨文献综合,待用户确认", [
      { paperId: "paper-a", originalText: "第一篇文献的研究结果表明，该机制在控制其他因素之后仍然具有显著影响。", marker: "" },
      { paperId: "paper-b", originalText: "第二篇文献使用不同样本后也观察到相同方向的结果，并说明了适用边界。", marker: "" },
    ]).ok,
    true,
  );
});

test("evidence decisions can be stored without destroying the existing relevance note", () => {
  const marked = applyEvidenceDecisionMarker("说明交易成本机制；待核页码", "boundary");
  assert.equal(extractEvidenceDecision(marked), "boundary");
  assert.match(marked, /说明交易成本机制/);
  assert.match(marked, /人工核验:限定/);
  assert.equal(extractEvidenceDecision(applyEvidenceDecisionMarker(marked, "counter")), "counter");
  assert.doesNotMatch(applyEvidenceDecisionMarker(marked, "unreviewed"), /人工核验/);
});

test("AI evidence-role suggestions round-trip without becoming manual decisions", () => {
  const marked = applyAiEvidenceSuggestionMarker("待核页码；人工核验:限定", {
    decision: "support",
    confidence: 87.6,
    reason: "该句报告了与主判断方向一致的实证结果；仍需核对样本范围。",
  });
  assert.deepEqual(extractAiEvidenceSuggestion(marked), {
    decision: "support",
    confidence: 88,
    reason: "该句报告了与主判断方向一致的实证结果，仍需核对样本范围。",
  });
  assert.equal(extractEvidenceDecision(marked), "boundary");
  assert.match(marked, /待核页码/);
});

test("replacing an AI suggestion clamps confidence and removes the stale suggestion", () => {
  const first = applyAiEvidenceSuggestionMarker("来源可定位", {
    decision: "support",
    confidence: 82,
    reason: "原文直接报告了与判断一致的结果。",
  });
  const replaced = applyAiEvidenceSuggestionMarker(first, {
    decision: "counter",
    confidence: 130,
    reason: "原文报告相反方向的结果，因此应作为反向证据。",
  });
  assert.deepEqual(extractAiEvidenceSuggestion(replaced), {
    decision: "counter",
    confidence: 100,
    reason: "原文报告相反方向的结果，因此应作为反向证据。",
  });
  assert.equal((replaced.match(/AI预判:/g) || []).length, 1);
});

test("cross-paper confirmation requires two explicitly supporting papers", () => {
  const result = assessEvidenceDecisionSet([
    { id: "e1", paperId: "p1", decision: "support" },
    { id: "e2", paperId: "p2", decision: "boundary" },
    { id: "e3", paperId: "p3", decision: "unreviewed" },
  ]);
  assert.equal(result.ok, false);
  assert.equal(result.supportPaperCount, 1);
  assert.equal(result.counts.boundary, 1);
  assert.match(result.reasons.join(" "), /未判断/);

  const ready = assessEvidenceDecisionSet([
    { id: "e1", paperId: "p1", decision: "support" },
    { id: "e2", paperId: "p2", decision: "support" },
    { id: "e3", paperId: "p3", decision: "counter" },
  ]);
  assert.equal(ready.ok, true);
  assert.equal(ready.supportPaperCount, 2);
  assert.equal(ready.counts.counter, 1);
});

test("explicit exclusions cannot count toward cross-paper support", () => {
  const result = assessCrossPaperConfirmation("AI跨文献综合,用户确认", [
    { paperId: "p1", originalText: "第一篇文献提供了一条足够完整且可以回到原文核验的支持证据。", marker: "人工核验:支持" },
    { paperId: "p2", originalText: "第二篇文献提供了一条足够完整但经用户判断与当前观点不一致的证据。", marker: "人工核验:排除" },
  ]);
  assert.equal(result.paperCount, 1);
  assert.equal(result.ok, false);
});
