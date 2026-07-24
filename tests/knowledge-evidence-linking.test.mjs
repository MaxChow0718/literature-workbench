import test from "node:test";
import assert from "node:assert/strict";
import { assessKnowledgeEvidenceLink, assessKnowledgePaperSupport } from "../src/lib/knowledge-evidence-linking.mjs";

test("links an excerpt that directly supports the node concept", () => {
  const result = assessKnowledgeEvidenceLink({
    nodeTitle: "交易成本理论",
    nodeType: "theory",
    excerptText: "农户购买社会化服务能够降低信息搜寻、谈判与监督等交易成本，因此交易成本理论可以解释其服务选择。",
  });
  assert.equal(result.ok, true);
  assert.ok(result.score >= 5);
});

test("does not cross-link a broad but unrelated excerpt", () => {
  const result = assessKnowledgeEvidenceLink({
    nodeTitle: "交易成本理论",
    nodeType: "theory",
    excerptText: "数字素养显著提高家庭金融市场参与深度，且在不同收入群体之间存在异质性。",
  });
  assert.equal(result.ok, false);
});

test("does not let a generic agricultural word create a node link", () => {
  const result = assessKnowledgeEvidenceLink({
    nodeTitle: "农业现代化",
    nodeType: "topic",
    excerptText: "农业生产资料价格上涨会压缩农户的经营利润，并改变下一期投入安排。",
  });
  assert.equal(result.ok, false);
});

test("rejects acknowledgements even when the node words appear", () => {
  const result = assessKnowledgeEvidenceLink({
    nodeTitle: "风险偏好",
    nodeType: "variable",
    excerptText: "致谢：感谢课题组成员在风险偏好问卷设计和数据收集方面提供帮助。",
  });
  assert.equal(result.ok, false);
});

test("topic support requires a visible bibliographic title match", () => {
  assert.equal(
    assessKnowledgePaperSupport({
      nodeTitle: "农业社会化服务",
      nodeType: "topic",
      paper: { title: "农业社会化服务如何促进小农户与现代农业衔接", researchTopic: "农业社会化服务" },
    }).ok,
    true,
  );
  assert.equal(
    assessKnowledgePaperSupport({
      nodeTitle: "农业社会化服务",
      nodeType: "topic",
      paper: { title: "高铁开通促进了农业全要素生产率增长吗", researchTopic: "农业社会化服务" },
    }).ok,
    false,
  );
});

test("typed nodes may use their dedicated reviewed paper field", () => {
  assert.equal(
    assessKnowledgePaperSupport({
      nodeTitle: "交易成本理论",
      nodeType: "theory",
      paper: {
        title: "社会化服务模式与农户行为",
        theoreticalBases: "新制度经济学；交易成本理论",
        keyInfoReviewStatus: "confirmed",
        hasKeyInfoHistory: true,
      },
    }).ok,
    true,
  );
});

test("pending AI fields cannot become formal paper support", () => {
  const result = assessKnowledgePaperSupport({
    nodeTitle: "交易成本理论",
    nodeType: "theory",
    paper: {
      title: "社会化服务模式与农户行为",
      theoreticalBases: "新制度经济学；交易成本理论",
      keyInfoReviewStatus: "needs_review",
      hasKeyInfoHistory: true,
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join("；"), /待复核 AI 结果/);
});

test("manually maintained fields without AI history remain usable", () => {
  assert.equal(
    assessKnowledgePaperSupport({
      nodeTitle: "交易成本理论",
      nodeType: "theory",
      paper: {
        title: "社会化服务模式与农户行为",
        theoreticalBases: "新制度经济学；交易成本理论",
        hasKeyInfoHistory: false,
      },
    }).ok,
    true,
  );
});

test("a reviewed questionnaire method can support a questionnaire-data node", () => {
  const result = assessKnowledgePaperSupport({
    nodeTitle: "问卷调查数据",
    nodeType: "data",
    paper: {
      title: "Does Digital Literacy Increase Farmers’ Willingness to Adopt Livestock Manure Resource Utilization Modes",
      researchMethod: "问卷调查；回归分析",
      dataSources: null,
      keyInfoReviewStatus: "confirmed",
      hasKeyInfoHistory: true,
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.matchedField, "data");
});

test("a generic regression method cannot invent a missing data source", () => {
  const result = assessKnowledgePaperSupport({
    nodeTitle: "农户调查数据",
    nodeType: "data",
    paper: {
      title: "数字技术与农业生产率",
      researchMethod: "固定效应回归；工具变量法",
      dataSources: null,
      keyInfoReviewStatus: "confirmed",
      hasKeyInfoHistory: true,
    },
  });
  assert.equal(result.ok, false);
});
