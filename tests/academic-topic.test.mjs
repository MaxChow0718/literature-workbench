import test from "node:test";
import assert from "node:assert/strict";
import {
  abstractResearchTopicFromTitle,
  isTitleDerivedTopicPaste,
  normalizeResearchObjectCandidate,
} from "../src/lib/academic-topic.mjs";

test("题名主题去除逻辑基础、现实梗阻与路径修饰", () => {
  assert.equal(
    abstractResearchTopicFromTitle("人工智能+赋能农业农村现代化的逻辑基础、现实梗阻与纾解路径"),
    "人工智能赋能农业农村现代化",
  );
});

test("题名主题保留因果关系而去除研究体例词", () => {
  assert.equal(
    abstractResearchTopicFromTitle("数字乡村建设对农业全要素生产率的影响效应研究"),
    "数字乡村建设对农业全要素生产率的影响",
  );
  assert.equal(abstractResearchTopicFromTitle("农民的风险和共担风险偏好研究"), "农民风险与共担风险偏好");
});

test("题名主题清理文件名作者后缀与研究视角副标题", () => {
  assert.equal(abstractResearchTopicFromTitle("农民增收：基于要素配置视角的分析_倪国华.pdf"), "农民增收");
  assert.equal(
    abstractResearchTopicFromTitle("The impact of climate change on China's agricultural green total factor productivity"),
    "The impact of climate change on China's agricultural green total factor productivity",
  );
});

test("仅在题名确有可删除体例修饰时标记直接照抄", () => {
  assert.equal(isTitleDerivedTopicPaste("人工智能赋能农业农村现代化的逻辑基础、现实梗阻与纾解路径", "人工智能赋能农业农村现代化的逻辑基础、现实梗阻与纾解路径"), true);
  assert.equal(isTitleDerivedTopicPaste("数字农业与智慧农业", "数字农业与智慧农业"), false);
});

test("研究对象拒绝研究目的句并保留名词短语", () => {
  assert.equal(normalizeResearchObjectCandidate("系统分析人工智能赋能农业农村现代化的逻辑基础并提出纾解路径"), "");
  assert.equal(normalizeResearchObjectCandidate("本文旨在识别农业农村现代化的现实梗阻"), "");
  assert.equal(normalizeResearchObjectCandidate("低收入农户"), "低收入农户");
  assert.equal(normalizeResearchObjectCandidate("农业农村现代化进程"), "农业农村现代化进程");
});
