import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");
const targetEvidenceCount = Number(process.argv.find((arg) => arg.startsWith("--target="))?.split("=")[1] || 3);
const maxPapers = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 140);

const fields = [
  ["mainFindings", "主要结论", "研究结论"],
  ["mainArguments", "主要观点", "文献综述"],
  ["academicContribution", "学术创新", "创新点比较"],
  ["researchGaps", "研究空白", "研究不足"],
  ["limitations", "局限性", "研究不足"],
  ["futureDirections", "发展方向", "研究不足"],
  ["innovations", "创新点", "创新点比较"],
  ["quotableStatements", "可引用语句", "文献综述"],
];

function clean(value, max = 600) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function normalize(value) {
  return clean(value, 800)
    .replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "")
    .toLowerCase();
}

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function sourceCandidates(paper) {
  const parsed = parseJson(paper.keyInfoExtractions?.[0]?.resultJson);
  const sources = parsed?.sources || {};
  const seen = new Set();
  const candidates = [];

  for (const [field, label, writingUse] of fields) {
    const source = sources[field] || {};
    const confidence = Number(source.evidenceConfidence ?? source.confidence ?? 0);
    const sourceText = clean(source.sourceText, 360);
    if (confidence < 0.5 || !isUsableSourceText(sourceText, field)) continue;

    const key = normalize(sourceText).slice(0, 140);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    candidates.push({
      field,
      label,
      writingUse,
      content: sourceText,
      confidence,
      section: clean(source.sourceSection, 40),
    });
  }

  return candidates.sort((left, right) => sourcePriority(right) - sourcePriority(left));
}

function sourcePriority(item) {
  const fieldWeight = {
    mainFindings: 30,
    mainArguments: 24,
    academicContribution: 20,
    researchGaps: 18,
    limitations: 15,
    futureDirections: 12,
    innovations: 10,
    quotableStatements: 8,
  }[item.field] || 0;
  return fieldWeight + item.confidence * 10 + evidenceSignalScore(item.content);
}

function isUsableSourceText(text, field) {
  const value = clean(text, 420);
  if (value.length < 24 || value.length > 280) return false;
  if (looksLikePlaceholder(value)) return false;
  if (looksLikeMetadata(value)) return false;
  if (looksLikeGeneratedHint(value)) return false;
  if (looksLikeMojibake(value) || looksLikeTableNoise(value)) return false;
  if (looksLikeExternalStatistic(value) || looksLikeAimOnly(value)) return false;
  if (looksLikeLoosePolicyAdvice(value)) return false;
  if (looksLikeSectionNoise(value) || looksLikeLiteratureReviewOnly(value)) return false;
  if (/[,，;；:：、]$/.test(value)) return false;
  if (/^[,.;:，。；、\s\dA-Za-z()%-]+$/.test(value)) return false;
  if (value.length > 200 && !/[。！？.!?]$/.test(value) && !/[。！？.!?]/.test(value.slice(-80))) return false;

  const signalScore = evidenceSignalScore(value);
  if (["researchGaps", "limitations", "futureDirections"].includes(field)) return signalScore >= 1;
  return signalScore >= 2;
}

function looksLikePlaceholder(value) {
  return /^(暂无|暂缺|未识别|待确认|没有找到|无建议|结论状态|尚未稳定定位|unknown|null|undefined)/i.test(value);
}

function looksLikeMetadata(value) {
  return /感谢|致谢|鸣谢|作者简介|通讯作者|基金项目|参考文献|References|DOI[:：]|中图分类号|文献标识码|收稿日期|责任编辑|CNKI|journal homepage/i.test(value);
}

function looksLikeGeneratedHint(value) {
  return /候选观点[:：]|系统从可读原文|这是一条候选证据|请核对原文|AI 建议|待复核|正式写作前/i.test(value);
}

function evidenceSignalScore(value) {
  const text = clean(value, 420);
  let score = 0;
  if (/研究(发现|表明|显示)|结果(表明|显示|发现)|实证(结果|研究)|回归结果|估计结果|检验结果/.test(text)) score += 3;
  if (/显著|正向|负向|促进|抑制|提高|降低|增加|减少|改善|制约|影响|驱动|作用|效应/.test(text)) score += 2;
  if (/机制|路径|渠道|中介|调节|异质性|传导|通过/.test(text)) score += 1;
  if (/不足|缺陷|局限|空白|尚显不足|有待|亟待/.test(text)) score += 1;
  if (/创新|边际贡献|贡献在于|拓展/.test(text)) score += 1;
  if (/\d+(\.\d+)?%|\d+(\.\d+)?\s*个标准差|DID|PSM|IV|固定效应|面板|准自然实验|空间/.test(text)) score += 1;
  if (/find|show|suggest|effect|impact|increase|decrease|improve|mechanism|result/i.test(text)) score += 2;
  return score;
}

function looksLikeMojibake(value) {
  const compact = clean(value, 500);
  const hits = compact.match(/(?:閿|闁|閼|闂|缂|婵|鑴|鑺|脙|脗|芒聙|茂录|茫聙)/g)?.length ?? 0;
  return hits >= 3 || /锟{2,}|\(cid:\d+\)/.test(compact);
}

function looksLikeTableNoise(value) {
  const compact = clean(value, 500);
  const digits = compact.match(/\d/g)?.length ?? 0;
  if (compact.length > 50 && digits / compact.length > 0.32) return true;
  if (/表\s*\d|Table\s*\d|Fig\.?\s*\d|模型\(?\d+\)?|标准误|变量名称/.test(compact) && !/(表明|显示|发现|说明)/.test(compact)) return true;
  return false;
}

function looksLikeExternalStatistic(value) {
  const text = clean(value, 420);
  if (/《[^》]{2,40}(报告|年鉴|公报)[^》]*》?(显示|指出)?/.test(text)) return true;
  if (/^(数据显示|报告显示|公报显示|年鉴显示|据统计|统计显示)/.test(text)) return true;
  if (/(20\d{2}\s*年).{0,50}(规模|比重|占\s*GDP|信息化率|普及率|增长了|百分点|万亿|亿元)/.test(text) && !/^研究(发现|表明)|^结果(显示|表明)|^实证/.test(text)) return true;
  return false;
}

function looksLikeAimOnly(value) {
  const text = clean(value, 420);
  if (/研究假说|提出.{0,12}假说|理论预期|H\d/.test(text)) return true;
  if (/^(本文|本研究)(以|从|基于|利用|采用|选取|构建|探讨|分析|旨在|试图|梳理|总结)/.test(text) && !/(研究发现|结果表明|结果显示|实证结果|边际贡献|创新在于)/.test(text)) return true;
  if (/^(文章|该文|作者)(以|从|基于|利用|采用|选取|构建|探讨|分析|旨在|试图|梳理|总结|测评)/.test(text) && !/(研究发现|结果表明|结果显示|实证结果|边际贡献|创新在于)/.test(text)) return true;
  if (/^(基于此|笔者对|本文对).{0,40}(调研|考察|访谈|案例分析)/.test(text) && !/(研究发现|结果表明|结果显示|显著|不足|制约)/.test(text)) return true;
  if (/未来开展.*关键要点|突破方向$/.test(text)) return true;
  return false;
}

function looksLikeLoosePolicyAdvice(value) {
  const text = clean(value, 420);
  return /政策建议|提出如下建议|应当|需要加快|加强|完善|推进/.test(text) && !/(研究发现|结果表明|结果显示|不足|制约|瓶颈|实证结果)/.test(text);
}

function looksLikeSectionNoise(value) {
  const text = clean(value, 420);
  return /^SPECIAL TOPIC|^专题|^栏目|^第\s*\d+\s*页|^--\s*\d+|^Page\s+\d+/i.test(text);
}

function looksLikeLiteratureReviewOnly(value) {
  const text = clean(value, 420);
  if (/^(本研究|本文|本论文|本文章|作者|研究)(发现|表明|结果|认为)/.test(text)) return false;
  if (/本研究将收集|对已有研究成果进行系统梳理|相关文献(探讨|研究|表明|指出)|一些实证研究表明|已有研究(表明|指出|发现)|国内专家学者|学者开始/.test(text)) return true;
  if (/[\u4e00-\u9fff]{1,6}\s*\[\d+[-,\d]*\].{0,80}(研究表明|指出|认为|发现)/.test(text)) return true;
  if (/[A-Z][A-Za-z-]+\s+et\s+al\.?.{0,80}(find|show|suggest|argue)/i.test(text)) return true;
  return false;
}

function pageNumberFor(paper, sentence) {
  const key = normalize(sentence).slice(0, 90);
  if (!key) return null;
  for (const page of paper.pageTexts || []) {
    if (normalize(page.content).includes(key)) return page.pageNumber;
  }
  return null;
}

function contextAround(paper, sentence) {
  const full = clean([paper.extractedText, paper.pdfText].filter(Boolean).join("\n"), 160_000);
  const idx = full.indexOf(sentence);
  if (idx < 0) return { before: "", after: "" };
  return {
    before: clean(full.slice(Math.max(0, idx - 180), idx), 180),
    after: clean(full.slice(idx + sentence.length, idx + sentence.length + 180), 180),
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      excerpts: true,
      evidences: true,
      evidenceLinks: true,
      keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1, select: { resultJson: true } },
      pageTexts: { orderBy: { pageNumber: "asc" }, take: 100 },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: maxPapers,
  });

  const changed = [];
  for (const paper of papers) {
    const existingTexts = new Set([
      ...(paper.excerpts || []).map((item) => normalize(item.content).slice(0, 140)),
      ...(paper.evidences || []).map((item) => normalize(item.originalText).slice(0, 140)),
      ...(paper.evidenceLinks || []).map((item) => normalize(item.originalText).slice(0, 140)),
    ]);
    const evidenceCount = paper.excerpts.length + paper.evidences.length + paper.evidenceLinks.length;
    const needed = Math.max(0, targetEvidenceCount - evidenceCount);
    if (!needed) continue;

    const picks = sourceCandidates(paper)
      .filter((item) => !existingTexts.has(normalize(item.content).slice(0, 140)))
      .slice(0, needed);
    if (!picks.length) continue;

    if (!dryRun) {
      for (const pick of picks) {
        const context = contextAround(paper, pick.content);
        await prisma.excerpt.create({
          data: {
            userId: paper.userId,
            workspaceId: paper.workspaceId,
            paperId: paper.id,
            content: pick.content,
            pageNumber: pageNumberFor(paper, pick.content),
            contextBefore: context.before,
            contextAfter: context.after,
            sourceSection: pick.section || pick.label,
            note: `系统从精读卡片的“${pick.label}”来源句中补入的候选摘录，置信度约 ${Math.round(pick.confidence * 100)}%。正式写作前请回到原文核对页码、语境和作者原意。`,
            tags: "精读来源,候选证据,需复核",
            tagText: "精读来源;候选证据;需复核",
            writingUse: pick.writingUse,
            isKeySentence: true,
          },
        });
      }
    }

    changed.push({
      id: paper.id,
      title: paper.title,
      before: evidenceCount,
      added: picks.length,
      samples: picks.map((item) => item.content.slice(0, 120)),
    });
  }

  console.log(
    JSON.stringify(
      {
        mode: dryRun ? "dry-run" : "fix",
        changedPaperCount: changed.length,
        addedExcerptCount: changed.reduce((sum, item) => sum + item.added, 0),
        changed: changed.slice(0, 20),
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
