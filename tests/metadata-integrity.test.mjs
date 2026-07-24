import assert from "node:assert/strict";
import test from "node:test";
import {
  extractTraceableAbstract,
  inspectAbstractIntegrity,
  inspectPublicationJournalIntegrity,
  inspectPublicationYearIntegrity,
  isTraceableLocalJournalCandidate,
} from "../src/lib/metadata-integrity.mjs";

const realAbstract = "促进农民增收是实现共同富裕的关键。本文从乡村网络基础设施和乡村信息服务基础设施两个维度构建发展水平指标体系并进行测度，研究发现乡村数字基础设施能够显著促进农民增收，并通过城乡融合发挥间接作用。";
const pdfLead = `乡村数字基础设施发展赋能农民增收研究\n内容提要：${realAbstract}\n关键词：数字基础设施；农民收入；城乡融合\n一、问题提出`;

test("只从 PDF 明确的摘要区提取可追溯摘要", () => {
  assert.equal(extractTraceableAbstract(pdfLead), realAbstract);
});

test("当数据库摘要与题名串篇时，选择 PDF 首页中与题名一致的摘要", () => {
  const review = inspectAbstractIntegrity({
    title: "乡村数字基础设施发展赋能农民增收研究",
    abstract: "This paper discusses multilateral price indexes, dynamic methods, weighting models and price statistics in retail markets.",
    extractedText: pdfLead,
  });
  assert.equal(review.replace, true);
  assert.equal(review.candidate, realAbstract);
  assert.match(review.reason, /主题不一致/);
});

test("无法从 PDF 定位摘要时不用 AI 猜测替换", () => {
  const review = inspectAbstractIntegrity({ title: "一篇理论文章", abstract: "AI 摘要草稿：尚未稳定识别。", extractedText: "这里只有正文，没有摘要标识。" });
  assert.equal(review.replace, false);
  assert.equal(review.candidate, "");
});

test("PDF 期次与 DOI 年份一致时纠正误识别的正文年份", () => {
  const review = inspectPublicationYearIntegrity({
    year: 2014,
    doi: "10.19744/j.cnki.11-1235/f.2026.0006",
    fileName: "农机作业服务市场的历史演进与转型逻辑_魏素豪.pdf",
    pageTexts: [
      { pageNumber: 1, content: "摘要：但是，2014 年以来服务市场呈现转型。DOI:10.19744/j.cnki.11-1235/f.2026.0006" },
      { pageNumber: 2, content: "2026 年第 1 期" },
    ],
  });
  assert.equal(review.candidateYear, 2026);
  assert.equal(review.shouldReplace, true);
  assert.ok(review.confidence >= 0.9);
  assert.ok(review.sources.some((source) => source.type === "page_header"));
  assert.ok(review.sources.some((source) => source.type === "doi"));
});

test("只有摘要中的历史年份时不覆盖现有出版年份", () => {
  const review = inspectPublicationYearIntegrity({
    year: 2022,
    extractedText: "摘要：本文使用 2014 年以来的面板数据研究农民增收。",
  });
  assert.equal(review.candidateYear, null);
  assert.equal(review.shouldReplace, false);
});

test("文件名和版权页一致时可以补充缺失年份", () => {
  const review = inspectPublicationYearIntegrity({
    year: null,
    fileName: "Song - 2022 - Climate change and agricultural productivity.pdf",
    pageTexts: [{ pageNumber: 1, content: "Copyright 2022 Elsevier Ltd." }],
  });
  assert.equal(review.candidateYear, 2022);
  assert.equal(review.shouldFill, true);
});

test("期刊页眉首行可以纠正误用的样本年份", () => {
  const review = inspectPublicationYearIntegrity({
    year: 2017,
    pageTexts: [
      {
        pageNumber: 1,
        content: "农业技术经济 2019 年第 9 期 农业社会化服务能推动小农对接农业现代化吗\n本文利用 2017 年调查数据。",
      },
    ],
  });
  assert.equal(review.candidateYear, 2019);
  assert.equal(review.shouldReplace, true);
});

test("页内参考文献期次不能压过与 DOI 一致的当前年份", () => {
  const review = inspectPublicationYearIntegrity({
    year: 2024,
    doi: "10.15981/j.cnki.dongyueluncong.2024.09.005",
    pageTexts: [
      {
        pageNumber: 1,
        content: "农村发展研究\n基金项目说明\n①某作者：《既有研究》，《中国农村观察》，2019 年第 1 期。",
      },
    ],
  });
  assert.equal(review.shouldReplace, false);
});

test("首页脚注中的被引文献期次不会制造年份冲突", () => {
  const review = inspectPublicationYearIntegrity({
    year: 2024,
    pageTexts: [
      {
        pageNumber: 1,
        content: "农村发展研究\n[基金项目] 国家社会科学基金项目。\n①某作者：《既有研究》，《中国农村观察》，2019 年第 1 期。\n论文题名与摘要",
      },
    ],
  });
  assert.equal(review.conflict, false);
  assert.equal(review.candidateYear, null);
});

test("DOI 中的在线首发年份不能单独制造正式刊年冲突", () => {
  const review = inspectPublicationYearIntegrity({
    year: 2025,
    doi: "10.13246/j.cnki.jae.20241108.001",
    pageTexts: [{ pageNumber: 1, content: "数字素养对农户粮食生产韧性的影响研究\n作者与摘要" }],
  });
  assert.equal(review.candidateYear, 2024);
  assert.equal(review.conflict, false);
  assert.equal(review.shouldReplace, false);
});

test("期刊名与刊年同处页眉时可以识别出版年份", () => {
  const review = inspectPublicationYearIntegrity({
    year: 2019,
    pageTexts: [{ pageNumber: 1, content: "第 22 卷第 2 期 经济学(季刊) 2022 年 3 月\n论文题名" }],
  });
  assert.equal(review.candidateYear, 2022);
  assert.equal(review.shouldReplace, true);
});

test("用期刊页眉纠正已有但错误的期刊字段", () => {
  const review = inspectPublicationJournalIntegrity({
    journal: "中国农村经济",
    pageTexts: [
      {
        pageNumber: 1,
        content: "农业技术经济 2019 年第 9 期 农业社会化服务能推动小农对接农业现代化吗\n作者信息",
      },
    ],
  });
  assert.equal(review.candidateJournal, "农业技术经济");
  assert.equal(review.shouldReplace, true);
  assert.ok(review.confidence >= 0.9);
});

test("正文参考文献中的期刊不能覆盖当前期刊", () => {
  const review = inspectPublicationJournalIntegrity({
    journal: "农村发展研究",
    pageTexts: [
      {
        pageNumber: 1,
        content: "农村发展研究\n基金项目说明\n①某作者：《既有研究》，《中国农村观察》，2019 年第 1 期。",
      },
    ],
  });
  assert.equal(review.candidateJournal, "农村发展研究");
  assert.equal(review.shouldReplace, false);
});

test("版权协会名称中的通用学科词不能覆盖正式期刊", () => {
  const review = inspectPublicationJournalIntegrity({
    journal: "Journal of Agricultural and Applied Economics",
    pageTexts: [{ pageNumber: 1, content: "© 2007 Southern Agricultural Economics Association\nHow Far Can Poultry Litter Go?" }],
  });
  assert.equal(review.conflict, false);
  assert.equal(review.shouldReplace, false);
  assert.equal(review.candidateJournal, null);
});

test("普通词和机构名不能误识别成短期刊名", () => {
  const review = inspectPublicationJournalIntegrity({
    journal: "农业经济",
    pageTexts: [
      { pageNumber: 1, content: "(中国农业科学院农业经济与发展研究所)\n作者简介" },
      { pageNumber: 2, content: "二、改革开放以来的历史演进\n正文内容" },
    ],
  });
  assert.equal(review.candidateJournal, null);
  assert.equal(review.shouldReplace, false);
});

test("较长完整刊名优先于其包含的短刊名", () => {
  const review = inspectPublicationJournalIntegrity({
    journal: "经济研究",
    pageTexts: [{ pageNumber: 1, content: "2016 年第 6 期 ·上海经济研究·\n论文题名" }],
  });
  assert.equal(review.candidateJournal, "上海经济研究");
  assert.equal(review.shouldReplace, true);
});

test("全文参考文献里的英文期刊不能成为当前论文期刊建议", () => {
  const pageTexts = [
    {
      pageNumber: 1,
      content: "农业服务业促进粮食高质量发展了吗\n作者与摘要\n参考文献\nWooldridge, J. Journal of Econometrics, 2017.",
    },
  ];
  assert.equal(isTraceableLocalJournalCandidate("Journal of Econometrics", pageTexts), false);
});

test("首页或页眉中的期刊名可以作为本地期刊建议", () => {
  const pageTexts = [{ pageNumber: 1, content: "农业技术经济 2024 年第 9 期\n论文题名\n作者信息" }];
  assert.equal(isTraceableLocalJournalCandidate("农业技术经济", pageTexts), true);
});
