import test from "node:test";
import assert from "node:assert/strict";
import { evidenceRoleIssue, isEvidenceRoleCompatible } from "../src/lib/key-info-evidence-role.mjs";

test("致谢和一般结果不能成为创新证据", () => {
  assert.equal(isEvidenceRoleCompatible("innovations", "感谢 Elaine Liu 对问卷设计和数据收集作出的贡献。"), false);
  assert.equal(isEvidenceRoleCompatible("innovations", "研究结果表明农业社会化服务提高了技术效率。"), false);
  assert.equal(isEvidenceRoleCompatible("innovations", "本文的边际贡献在于把服务使用与经营规模的交互项纳入随机前沿模型。"), true);
});

test("从既有研究缺口到本文回应的定位段可支撑贡献判断", () => {
  const positioned = "已有研究主要关注服务需求，服务供给研究相对较少，鲜有研究将需求行为和供给行为纳入统一框架。基于此，本文提出需求端和供给端双重组织化的服务联合体路径。";
  assert.equal(isEvidenceRoleCompatible("academicContribution", positioned), true);
  assert.equal(isEvidenceRoleCompatible("innovations", positioned), true);
});

test("本文局限、既有研究空白和未来方向各自独立", () => {
  const gap = "现有研究较少检验农业社会化服务对不同规模小农户技术效率的异质性影响。";
  const limitation = "本研究样本仅来自江苏两个县，结论外推到其他地区时需要谨慎。";
  const future = "未来研究应使用多省追踪数据进一步检验服务影响的动态变化。";
  assert.equal(isEvidenceRoleCompatible("researchGaps", gap), true);
  assert.equal(isEvidenceRoleCompatible("limitations", gap), false);
  assert.equal(isEvidenceRoleCompatible("limitations", limitation), true);
  assert.equal(isEvidenceRoleCompatible("researchGaps", limitation), false);
  assert.equal(isEvidenceRoleCompatible("futureDirections", future), true);
  assert.match(evidenceRoleIssue("futureDirections", "建议完善农业社会化服务补贴制度。"), /政策建议/);
});
