import { PrismaClient } from "@prisma/client";
import { replaceOpenKeyInfoDraft } from "../src/lib/key-info-lifecycle.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const methodFields = new Set(["researchMethods", "researchMethod"]);
const dataFields = new Set(["dataSources"]);
const variableFields = new Set(["coreVariables"]);
const theoryFields = new Set(["theoreticalBases"]);

function clean(value, max = 12000) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function splitTerms(value) {
  return clean(value, 1200)
    .split(/[;；、，,\/|]+/)
    .map((item) => clean(item, 120))
    .filter(Boolean);
}

function unique(values) {
  const seen = new Set();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function contextFor(paper) {
  const leadText = clean(paper.extractedText || paper.pdfText || "", 5000);
  return clean([paper.title, paper.abstract, paper.keywords, leadText].filter(Boolean).join("\n"), 9000);
}

function hasStrictRiskGameEvidence(context) {
  return /(风险游戏|共担游戏|模拟游戏|黄球|白球|抽球|风险共担实验|risk game|risk-sharing experiment|risk experiment)/i.test(context);
}

function hasRiskPreferenceEvidence(context) {
  return /(风险偏好|风险厌恶|共担风险|风险共担|risk preference|risk aversion|risk sharing)/i.test(context);
}

function isRiskGameTerm(term) {
  return /(风险游戏|共担游戏|模拟游戏|实验经济|risk game|risk experiment|risk-sharing experiment|risk sharing experiment)/i.test(term);
}

function isRiskPreferenceTerm(term) {
  return /(风险偏好|风险厌恶|共担风险|风险共担|risk preference|risk aversion|risk sharing)/i.test(term);
}

function canonicalMethods(terms, context) {
  const source = clean([...terms, context].join(" "), 12000);
  const methods = [];
  if (/(问卷|调查|农户调研|survey|sample)/i.test(source)) methods.push("问卷/调查研究");
  if (/(访谈|interview)/i.test(source)) methods.push("访谈研究");
  if (/(案例|个案|case)/i.test(source)) methods.push("案例研究");
  if (/(面板|panel|固定效应|fixed effect)/i.test(source)) methods.push("面板数据分析");
  if (/(did|双重差分|准自然实验|自然实验|政策试点)/i.test(source)) methods.push("双重差分 DID");
  if (/(工具变量|iv|instrumental variable|内生性)/i.test(source)) methods.push("工具变量法");
  if (/(psm|倾向得分匹配)/i.test(source)) methods.push("倾向得分匹配 PSM");
  if (/(dea|malmquist|sbm)/i.test(source)) methods.push("DEA/Malmquist 效率分析");
  if (/(空间计量|空间杜宾|空间溢出|sdm|sar|sem|spatial)/i.test(source)) methods.push("空间计量模型");
  if (/(结构方程|sem|中介效应|调节效应)/i.test(source)) methods.push("结构方程/机制分析");
  if (/(规范|政策|体系|制度|路径|理论|机制|构建|演进|综述|文献研究|概念框架)/i.test(source)) methods.push("规范分析/政策分析");
  return unique(methods);
}

function inferDataSources(context) {
  const data = [];
  if (/(cfps|中国家庭追踪调查|家庭追踪)/i.test(context)) data.push("中国家庭追踪调查 CFPS");
  if (/(chfs|中国家庭金融调查|家庭金融调查)/i.test(context)) data.push("中国家庭金融调查 CHFS");
  if (/(问卷|调查|农户调研|survey|sample)/i.test(context)) data.push("问卷/调查数据");
  if (/(访谈|interview)/i.test(context)) data.push("访谈材料");
  if (/(案例|个案|case)/i.test(context)) data.push("案例材料");
  if (/(面板|panel|统计年鉴|年鉴|县域|省级|地级市|年度数据)/i.test(context)) data.push("面板/统计数据");
  if (/(规范|政策|体系|制度|路径|理论|机制|构建|演进|综述|文献研究)/i.test(context)) data.push("政策文本/文献资料");
  return unique(data);
}

function canonicalDataSources(terms, context) {
  const source = clean([...terms, context].join(" "), 12000);
  return inferDataSources(source);
}

function repairField(field, value, context) {
  const original = clean(value, 1200);
  if (!original) return { value: original, changed: false, reason: "" };
  const strictRisk = hasStrictRiskGameEvidence(context);
  const riskPreference = hasRiskPreferenceEvidence(context);

  let terms = splitTerms(original);
  let changed = false;

  if (methodFields.has(field) || dataFields.has(field)) {
    const before = terms.length;
    terms = terms.filter((term) => {
      if (isRiskGameTerm(term) && !strictRisk) return false;
      if (/风险游戏实验与实地调查数据/i.test(term) && !strictRisk) return false;
      return true;
    });
    changed ||= before !== terms.length || (/风险游戏实验与实地调查数据/i.test(original) && !strictRisk);
  }

  if (variableFields.has(field) || theoryFields.has(field)) {
    const before = terms.length;
    terms = terms.filter((term) => {
      if (isRiskPreferenceTerm(term) && !riskPreference) return false;
      return true;
    });
    changed ||= before !== terms.length;
  }

  if (!changed) {
    return { value: original, changed: false, reason: "" };
  }

  if (methodFields.has(field) && changed) {
    terms = canonicalMethods(terms, context);
  }

  if (dataFields.has(field) && changed) {
    terms = canonicalDataSources(terms, context);
  }

  const next = unique(terms).join(";");
  return {
    value: next,
    changed: changed || next !== original,
    reason: changed ? "removed domain-incompatible risk-game/risk-preference terms" : "",
  };
}

function safeParseJson(value) {
  try {
    return JSON.parse(value || "{}");
  } catch {
    return {};
  }
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      userId: true,
      workspaceId: true,
      title: true,
      abstract: true,
      keywords: true,
      extractedText: true,
      pdfText: true,
      researchMethod: true,
      dataSources: true,
      coreVariables: true,
      theoreticalBases: true,
      keyInfoExtractions: {
        select: { id: true, resultJson: true, status: true },
        where: { status: { in: ["confirmed", "pending", "needs_review"] } },
        orderBy: { createdAt: "desc" },
        take: 2,
      },
    },
  });

  const changes = [];
  for (const paper of papers) {
    const context = contextFor(paper);
    const updates = {};

    for (const field of ["researchMethod", "dataSources", "coreVariables", "theoreticalBases"]) {
      const repaired = repairField(field, paper[field], context);
      if (repaired.changed) {
        updates[field] = repaired.value || null;
        changes.push({ paperId: paper.id, title: paper.title, field, before: clean(paper[field], 180), after: repaired.value, reason: repaired.reason });
      }
    }

    const extraction = paper.keyInfoExtractions.find((item) => item.status === "pending" || item.status === "needs_review") ?? paper.keyInfoExtractions.find((item) => item.status === "confirmed");
    let payloadChanged = false;
    let payload = {};
    if (extraction) {
      payload = safeParseJson(extraction.resultJson);
      for (const field of ["researchMethods", "dataSources", "coreVariables", "theoreticalBases"]) {
        const before = clean(payload[field], 180);
        const repaired = repairField(field, payload[field], context);
        if (repaired.changed) {
          payload[field] = repaired.value;
          payloadChanged = true;
          changes.push({ paperId: paper.id, title: paper.title, field: `keyInfo.${field}`, before, after: repaired.value, reason: repaired.reason });
        }
      }
    }

    if (shouldFix && payloadChanged) {
      await replaceOpenKeyInfoDraft(prisma, {
        userId: paper.userId,
        workspaceId: paper.workspaceId,
        paperId: paper.id,
        resultJson: JSON.stringify(payload),
        status: "needs_review",
        supersedeConfirmed: Object.keys(updates).length > 0 || extraction?.status === "confirmed",
        mutate: Object.keys(updates).length ? (tx) => tx.paper.update({ where: { id: paper.id }, data: updates }) : undefined,
      });
    } else if (shouldFix && Object.keys(updates).length) {
      await prisma.paper.update({ where: { id: paper.id }, data: updates });
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        changeCount: changes.length,
        paperCount: new Set(changes.map((item) => item.paperId)).size,
        examples: changes.slice(0, 40),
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
