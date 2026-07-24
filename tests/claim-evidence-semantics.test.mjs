import test from "node:test";
import assert from "node:assert/strict";
import { assessClaimEvidenceSupport } from "../src/lib/claim-evidence-semantics.mjs";

test("证据链拒绝同主题但不同作用维度的原文", () => {
  const evidence = "研究结果表明，农业社会化服务显著提高了小农户的农业生产技术效率。";
  const mismatch = assessClaimEvidenceSupport({
    claimTitle: "农业社会化服务显著降低小农户交易成本",
    originalText: evidence,
    topic: "农业社会化服务",
  });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.reason, /交易成本|核心维度|不足以推出/);

  const supported = assessClaimEvidenceSupport({
    claimTitle: "农业社会化服务显著提高小农户技术效率",
    originalText: evidence,
    topic: "农业社会化服务",
  });
  assert.equal(supported.ok, true);
});

test("证据链拒绝原文中不存在的数字和相反方向", () => {
  assert.equal(assessClaimEvidenceSupport({
    claimTitle: "数字农业使农户收入提高 18%",
    originalText: "研究结果表明，数字农业显著提高了农户收入。",
  }).ok, false);
  assert.equal(assessClaimEvidenceSupport({
    claimTitle: "气候变化提高农业绿色全要素生产率",
    originalText: "Climate change significantly decreases agricultural green total factor productivity.",
  }).ok, false);
});
