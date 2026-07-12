import { PrismaClient } from "@prisma/client";
import { replaceOpenKeyInfoDraft } from "../src/lib/key-info-lifecycle.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const paperFieldToPayloadField = {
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

const criticalCardFields = new Set([
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
]);

function clean(value, max = 3000) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function normalize(value) {
  return clean(value)
    .replace(/[()[\]{}.,;:，。；：、'"“”‘’!?？！\s/_-]/g, "")
    .toLowerCase();
}

function fieldReason(field) {
  if (field === "innovations" || field === "academicContribution") return "创新/贡献必须是作者相对已有研究新增了什么，不能使用致谢、作者说明或普通背景句。";
  if (field === "limitations" || field === "researchGaps") return "局限/空白必须指向未解决问题或研究不足，不能使用参考文献、页脚或残缺句。";
  if (field === "mainFindings") return "研究结果必须来自摘要、结果、结论或讨论段的完整判断句。";
  if (field === "researchHypotheses") return "研究假设必须来自明确假设、理论推导或模型设定；理论文章没有假设时应说明原因而非硬凑。";
  return "该字段需要完整、可解释、可回到原文核对的学术判断。";
}

function badCardText(value, field = "") {
  const text = clean(value);
  if (!text) return false;
  if (/^(未识别|待确认|待补充|暂缺|暂无|未知|null|undefined|unknown)$/i.test(text)) return false;
  if (/锟|�|\(cid:\d+\)|闁|閼|濠|缂|鈥|俙/.test(text)) return true;
  if (/^(DOI|CNKI|中图分类号|文献标识码|收稿日期|作者简介|基金项目|责任编辑|参考文献|References|Keywords?|Abstract)[:：\s]/i.test(text)) return true;
  if (/中国知网|cnki\.net|https?:\/\/|ISSN|E-mail|通信作者|作者简介|基金项目|收稿日期|中图分类号|文献标识码/.test(text)) return true;
  if (/^(致谢|感谢|鸣谢|Acknowledg(e)?ments?\b)/i.test(text)) return true;
  if (/感谢.{0,120}(贡献|支持|帮助|问卷|数据收集)|问卷设计及数据收集方面所做出的重要贡献/.test(text)) return true;
  if (/Section\s+["']?\s*Literature review|concludes the paper|outlines potential directions|Finally,\s*Section/i.test(text)) return true;
  if (/^(?:电子政务|E-GOVERNMENT|Main Abstracts|责任编辑)\b/i.test(text)) return true;
  if (/^[,，.。;；:：)\]）】\s]+/.test(text)) return true;
  if (/[(（][^）)]*$/.test(text) && text.length > 40) return true;
  if (text.length > 70 && /[，,、和与及在为对以将把的]$/.test(text)) return true;
  const digitRatio = (text.match(/\d/g) || []).length / Math.max(text.length, 1);
  if (text.length > 80 && digitRatio > 0.36) return true;
  if (/^(?:表|图|Table|Figure)\s*\d+|变量定义|平均值|标准差|样本量|OLS|Probit|DID|SEM|SDM/.test(text) && digitRatio > 0.08) return true;
  if ((field === "innovations" || field === "academicContribution") && /感谢|致谢|鸣谢|问卷设计|数据收集|作者简介|通讯作者|基金项目|项目来源|收稿日期/.test(text)) return true;
  if ((field === "limitations" || field === "researchGaps") && /参考文献|作者简介|基金项目|收稿日期|研究还非常缺乏|研究还很少[。；;]?$/.test(text)) return true;
  return false;
}

function copiedRawAsJudgment(value, sourceText) {
  const left = normalize(value);
  const right = normalize(sourceText);
  if (left.length < 46 || right.length < 46) return false;
  return right.includes(left.slice(0, Math.min(left.length, 120)));
}

function sourceTextForField(payload, field) {
  const source = payload?.sources?.[field] || {};
  return clean([source.sourceText, source.evidence, source.originalText, source.context].filter(Boolean).join(" "));
}

function markNoSafeSuggestion(source, field, existingValue = "") {
  const reason = badCardText(existingValue, field)
    ? `旧内容疑似页脚、致谢、残句或原文粘贴，已移出正式字段。${fieldReason(field)}`
    : `暂时没有找到足够稳定的原文依据。${fieldReason(field)}`;
  return {
    ...(source || {}),
    suggestion: "",
    provisionalSuggestion: "",
    plainExplanation: "",
    reason,
    provisionalReason: reason,
    provisionalAction: "请先到阅读页核对摘要、结果、讨论或结论段；选中能支撑该判断的原文句并保存为证据后，再生成或采用建议。",
    nextAction: "去阅读页保存原文证据，或手动填写并点击保存检查。",
    suggestionType: "no_safe_suggestion",
    reviewStatus: "needs_evidence",
    confidence: Math.min(Number(source?.confidence ?? 0.32), 0.38),
    evidenceConfidence: Math.min(Number(source?.evidenceConfidence ?? source?.confidence ?? 0.32), 0.38),
    quality: "需补证据",
    evidenceQuality: "没有稳定来源，不进入正式矩阵",
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      keyInfoExtractions: { where: { status: { in: ["confirmed", "pending", "needs_review"] } }, orderBy: { createdAt: "desc" }, take: 2 },
    },
  });
  const changes = [];

  for (const paper of papers) {
    const paperUpdates = {};
    const extraction = paper.keyInfoExtractions.find((item) => item.status === "pending" || item.status === "needs_review") ?? paper.keyInfoExtractions.find((item) => item.status === "confirmed");
    const payload = parseJson(extraction?.resultJson);
    const sources = payload.sources || {};
    let payloadChanged = false;
    const fieldChanges = [];

    for (const [paperField, payloadField] of Object.entries(paperFieldToPayloadField)) {
      const officialValue = clean(paper[paperField]);
      const source = sources[payloadField] || {};
      const sourceText = sourceTextForField(payload, payloadField);
      const sourceSuggestion = clean(source.suggestion || source.provisionalSuggestion || payload[payloadField]);
      const officialBad = officialValue && badCardText(officialValue, payloadField);
      const suggestionBad = sourceSuggestion && (badCardText(sourceSuggestion, payloadField) || (criticalCardFields.has(payloadField) && copiedRawAsJudgment(sourceSuggestion, sourceText)));

      if (officialBad) {
        paperUpdates[paperField] = null;
        fieldChanges.push({ field: paperField, action: "clear_official", value: officialValue.slice(0, 160) });
      }

      if (suggestionBad || officialBad) {
        payload[payloadField] = "";
        payload.sources = payload.sources || {};
        payload.sources[payloadField] = markNoSafeSuggestion(source, payloadField, sourceSuggestion || officialValue);
        payloadChanged = true;
        if (suggestionBad && !officialBad) fieldChanges.push({ field: paperField, action: "mark_suggestion_needs_evidence", value: sourceSuggestion.slice(0, 160) });
      }
    }

    if (Object.keys(paperUpdates).length || payloadChanged) {
      changes.push({ id: paper.id, title: paper.title, updates: Object.keys(paperUpdates), fields: fieldChanges });
      if (shouldFix) {
        if (payloadChanged) {
          await replaceOpenKeyInfoDraft(prisma, {
            userId: paper.userId,
            workspaceId: paper.workspaceId,
            paperId: paper.id,
            resultJson: JSON.stringify(payload),
            status: "needs_review",
            supersedeConfirmed: Object.keys(paperUpdates).length > 0 || extraction?.status === "confirmed",
            mutate: Object.keys(paperUpdates).length
              ? (tx) => tx.paper.update({ where: { id: paper.id }, data: paperUpdates })
              : undefined,
          });
        } else if (Object.keys(paperUpdates).length) {
          await prisma.paper.update({ where: { id: paper.id }, data: paperUpdates });
        }
      }
    }
  }

  console.log(JSON.stringify({ mode: shouldFix ? "fix" : "check", changeCount: changes.length, changes: changes.slice(0, 120) }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
