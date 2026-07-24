import assert from "node:assert/strict";
import test from "node:test";
import { isUsableReaderAssist, normalizeReaderAssistBlocks, normalizeReaderAssistSourceKey } from "../src/lib/reader-assist.ts";
import { assessTranslationPair, chooseBestTranslation, translationSourceKey } from "../src/lib/translation-review.mjs";

test("英文助读只接收有限、去重且可读的正文段", () => {
  const paragraph = "This study examines how agricultural extension services reduce information costs and improve farm decisions under different institutional arrangements.";
  const blocks = normalizeReaderAssistBlocks([
    { id: "a", text: paragraph, pageNumber: 1 },
    { id: "b", text: paragraph, pageNumber: 1 },
    { id: "c", text: "中文段落不会进入英文助读。", pageNumber: 1 },
    { id: "d", text: `${paragraph} Additional evidence is reported for rural households.`, pageNumber: 2 },
  ]);

  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].pageNumber, 1);
  assert.equal(blocks[1].id, "d");
});

test("助读结果必须是真实中文而不是失败占位符", () => {
  assert.equal(isUsableReaderAssist("研究考察农业推广服务如何降低信息成本，并改善农户生产决策。"), true);
  assert.equal(isUsableReaderAssist("【真实 AI 未返回，以下不是正式翻译】This study examines extension."), false);
  assert.equal(isUsableReaderAssist("translation failed"), false);
});

test("助读缓存键忽略引号、空格和标点差异", () => {
  assert.equal(normalizeReaderAssistSourceKey("Farmers’ income , and services."), normalizeReaderAssistSourceKey("farmers' income, and services."));
  assert.equal(translationSourceKey("Farmers’ income , and services."), translationSourceKey("farmers' income, and services."));
});

test("翻译审核拒绝截断句和失败占位内容", () => {
  assert.equal(
    assessTranslationPair({ sourceText: "This article evaluates agricultural services in rural China.", translatedText: "本文评估中国农村地区的农业服务。", sourceLang: "en", targetLang: "zh" }).ok,
    true,
  );
  assert.equal(
    assessTranslationPair({ sourceText: "This article evaluates agricultural services...", translatedText: "本文评估中国农村地区的农业服务……", sourceLang: "en", targetLang: "zh" }).ok,
    false,
  );
  assert.equal(
    assessTranslationPair({ sourceText: "This article evaluates agricultural services in rural China.", translatedText: "【真实 AI 未返回，以下不是正式翻译】", sourceLang: "en", targetLang: "zh" }).ok,
    false,
  );
});

test("重复助译优先保留已审核且完整的版本", () => {
  const selected = chooseBestTranslation([
    { id: "old", sourceText: "This study examines agricultural services.", translatedText: "本研究考察农业服务。", sourceLang: "en", targetLang: "zh", humanReviewed: false, updatedAt: "2026-01-01" },
    { id: "reviewed", sourceText: "This study examines agricultural services.", translatedText: "本研究系统考察农业服务的作用。", sourceLang: "en", targetLang: "zh", humanReviewed: true, updatedAt: "2025-01-01" },
  ]);
  assert.equal(selected?.id, "reviewed");
});
