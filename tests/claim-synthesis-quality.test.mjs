import test from "node:test";
import assert from "node:assert/strict";
import { evidenceFitsSynthesisContext, evaluateSynthesisEvidenceSupport } from "../src/lib/claim-synthesis-quality.mjs";

test("社会化服务观点不会吸收只谈合作社数智化的原文", () => {
  assert.equal(
    evidenceFitsSynthesisContext("研究表明，网络嵌入通过主体协同和资源获取促进农民合作社数智化转型。", "农业社会化服务的文献共识与证据边界"),
    false,
  );
  assert.equal(
    evidenceFitsSynthesisContext("结果表明，农户社会化服务参与程度越高，对技术效率的促进作用越明显。", "农业社会化服务的文献共识与证据边界"),
    true,
  );
});

test("生产率判断只保留真正讨论效率或生产率的引用", () => {
  const evidence = [
    { content: "农业社会化服务能够有效提高农业生产技术效率。" },
    { content: "农业社会化服务模式是价值共创过程，可采用标准化、定制化供给策略。" },
    { content: "网络嵌入为农民合作社数智化转型提供支撑。" },
    { content: "农户社会化服务参与程度越高，对技术效率的促进作用越明显。" },
    { content: "农业社会化服务总体上能显著提升农业生产率。" },
  ];
  const result = evaluateSynthesisEvidenceSupport({
    judgement: "农业社会化服务总体上能够提升农业生产率和技术效率。",
    contextTitle: "农业社会化服务",
    evidence,
    references: [1, 2, 3, 4, 5],
  });
  assert.deepEqual(result.supportedReferences, [1, 4, 5]);
  assert.deepEqual(result.rejectedReferences, [2, 3]);
  assert.equal(result.ok, true);
});

test("引用编号很多但语义匹配不足时必须拒绝强证据链", () => {
  const result = evaluateSynthesisEvidenceSupport({
    judgement: "农业社会化服务能够提升技术效率。",
    contextTitle: "农业社会化服务",
    evidence: [
      { content: "研究结果表明，农业社会化服务参与能够显著提高农业生产技术效率。" },
      { content: "社会化服务有标准化和定制化两种供给策略。" },
      { content: "合作社数智化转型依赖网络嵌入。" },
    ],
    references: [1, 2, 3],
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.supportedReferences, [1]);
});
