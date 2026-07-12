import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const extractionFields = [
  "researchTopic",
  "researchObject",
  "researchRegion",
  "dataSources",
  "researchMethods",
  "theoreticalBases",
  "coreVariables",
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "quotableStatements",
  "relevanceToUser",
];

const paperFieldMap = {
  researchTopic: "researchTopic",
  researchObject: "researchObject",
  researchRegion: "researchRegion",
  dataSources: "dataSources",
  researchMethods: "researchMethod",
  theoreticalBases: "theoreticalBases",
  coreVariables: "coreVariables",
  researchHypotheses: "researchHypotheses",
  mainArguments: "mainArguments",
  secondaryArguments: "secondaryArguments",
  mainFindings: "mainFindings",
  academicContribution: "academicContribution",
  researchGaps: "researchGaps",
  futureDirections: "futureDirections",
  innovations: "innovations",
  limitations: "limitations",
  quotableStatements: "quotableStatements",
  relevanceToUser: "relevanceToUser",
};

const interpretiveFields = new Set([
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "relevanceToUser",
]);

function clean(value, max = 1200) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseJson(value) {
  try {
    return JSON.parse(value || "{}");
  } catch {
    return {};
  }
}

function isPlaceholder(value) {
  const text = clean(value);
  return !text || /^(未识别|待识别|待确认|待人工确认|需要人工|文本质量不足|未知|unknown|null|undefined|暂无|不适用)([:：]|$)/i.test(text);
}

function isBad(value) {
  const text = clean(value);
  if (!text) return false;
  if (/感谢|致谢|鸣谢|作者简介|通讯作者|基金项目|参考文献|References|DOI[:：]|中国知网|CNKI/i.test(text)) return true;
  if (/^[（(]?\d{4}[）)]?[,，、;；)]/.test(text)) return true;
  if (/^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}/.test(text)) return true;
  if (text.length > 260 && !/[。！？；.!?;]/.test(text.slice(0, 220))) return true;
  if (/^[A-Za-z][A-Za-z\s,;:.()/-]{100,}$/.test(text) && !/[\u4e00-\u9fff]/.test(text)) return true;
  return false;
}

function fieldSpecificOk(field, value) {
  const text = clean(value);
  if (!text || isPlaceholder(text) || isBad(text)) return false;
  if ((field === "academicContribution" || field === "innovations") && !/(创新|贡献|边际|拓展|弥补|首次|新视角|新框架|新方法|contribution|novel|first to|extend)/i.test(text)) return false;
  if (field === "researchGaps" && !/(研究空白|研究不足|不足|缺乏|缺少|尚未|有待|较少|局限|gap|underexplored|lack|shortage|limitation)/i.test(text)) return false;
  if (field === "futureDirections" && !/(未来|后续|进一步|继续|展望|建议|应当|需要|future|further|next|recommend|should)/i.test(text)) return false;
  if (field === "limitations" && !/(本文|本研究|该研究|样本|数据|方法|变量|测度|识别|局限|不足|限制|未能|future|limitation|limited)/i.test(text)) return false;
  if (field === "coreVariables" && !/(变量|指标|解释变量|被解释变量|核心变量|效应|影响|机制变量|调节|中介|收入|增收|生产率|全要素|韧性|效率|配置|风险|素养|成本|需求|供给|水平|强度|GTFP|productivity|efficiency|variable|indicator|effect|impact)/i.test(text)) return false;
  if (field === "dataSources" && !/(数据|样本|问卷|调查|访谈|案例|统计|年鉴|数据库|资料|面板|data|sample|survey|interview|case|dataset|panel)/i.test(text)) return false;
  if (field === "researchMethods" && !/(方法|模型|分析|回归|识别|估计|测度|检验|文献|综述|规范|案例|访谈|DID|PSM|DEA|SEM|IV|RDD|method|model|regression|analysis|case|survey|interview)/i.test(text)) return false;
  if (field === "mainFindings" && !/(结论|发现|结果|表明|显示|证明|影响|促进|抑制|提高|降低|conclud|find|found|result|show|suggest|indicate|effect|impact)/i.test(text)) return false;
  if (field === "mainArguments" && !/(观点|认为|主张|提出|说明|解释|强调|argue|propose|suggest|contend|framework)/i.test(text)) return false;
  return true;
}

function textTooClose(left, right) {
  const a = clean(left).replace(/\s/g, "");
  const b = clean(right).replace(/\s/g, "");
  if (a.length < 40 || b.length < 40) return false;
  if (b.includes(a) || a.includes(b.slice(0, Math.min(80, b.length)))) return true;
  const tokensA = new Set(a.match(/[\u4e00-\u9fff]{2,}|[A-Za-z]{4,}/g) || []);
  const tokensB = new Set(b.match(/[\u4e00-\u9fff]{2,}|[A-Za-z]{4,}/g) || []);
  if (tokensA.size < 6 || tokensB.size < 6) return false;
  let hits = 0;
  for (const token of tokensA) if (tokensB.has(token)) hits += 1;
  return hits / tokensA.size > 0.78;
}

function trustedSuggestion(field, parsed) {
  const source = parsed?.sources?.[field] || {};
  const direct = clean(parsed?.[field]);
  const suggestion = clean(source.suggestion || direct);
  if (!fieldSpecificOk(field, suggestion)) return "";

  const suggestionConfidence = Number(source.suggestionConfidence || 0);
  const evidenceConfidence = Number(source.evidenceConfidence ?? source.confidence ?? 0);
  const hasSource = clean(source.sourceText).length >= 12;
  const strict = interpretiveFields.has(field);
  if (strict && !hasSource) return "";
  if (strict && textTooClose(suggestion, source.sourceText)) return "";
  if (strict && evidenceConfidence < 0.5 && suggestionConfidence < 0.66) return "";
  if (!strict && evidenceConfidence < 0.42 && suggestionConfidence < 0.52 && direct.length < 3) return "";
  return suggestion;
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      keyInfoExtractions: {
        where: { status: { notIn: ["superseded", "rejected"] } },
        orderBy: { createdAt: "desc" },
        take: 3,
      },
    },
  });

  const changed = [];
  for (const paper of papers) {
    const extraction = paper.keyInfoExtractions[0];
    if (!extraction) continue;
    const parsed = parseJson(extraction.resultJson);
    const data = {};
    const fields = [];

    for (const field of extractionFields) {
      const paperField = paperFieldMap[field];
      const current = clean(paper[paperField]);
      if (!isPlaceholder(current) && !isBad(current)) continue;
      const value = trustedSuggestion(field, parsed);
      if (!value) continue;
      data[paperField] = value;
      fields.push(field);
    }

    if (fields.length) {
      if (shouldFix) {
        await prisma.paper.update({
          where: { id: paper.id },
          data,
        });
      }
      changed.push({ id: paper.id, title: paper.title, fields });
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "audit",
        changedPaperCount: changed.length,
        changed: changed.slice(0, 40),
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
  .finally(async () => {
    await prisma.$disconnect();
  });
