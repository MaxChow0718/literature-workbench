import { PrismaClient } from "@prisma/client";
import {
  applyEvidenceDecisionMarker,
  markEvidenceTagsConfirmed,
} from "../src/lib/evidence-confirmation.mjs";
import { splitTags } from "../src/lib/tag-state.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const reviewPlan = {
  cmqmz10070007udxok0xf1t1h: {
    outcome: "confirm",
    explanation: "该判断由一篇制度政策研究中的直接表述支持，可作为农业社会化服务连接小农户与现代农业的制度功能判断。另一篇关于服务主体竞争的材料只说明市场运行效率，不能证明小农户衔接功能，已明确排除。该判断目前仍属于单篇文献证据，正式综述应继续寻找独立文献交叉验证。",
    decisions: {
      cmq0axbwt0lesudaw5qftdosg: "support",
      cmq0aucb00jh2udawlskte4cu: "exclude",
    },
  },
  cmqmz101y000nudxok4rjwn8n: {
    outcome: "confirm",
    explanation: "原文直接列出数字经济促进农村共同富裕的多条作用路径，因此可确认这是一条概念性机制判断。当前证据来自单篇文献，尚不能据此声称这些路径均已获得严格因果识别；写作时应把它表述为文献提出的作用机制，并继续补充实证研究。",
    decisions: { cmq0blw620v36udawizsjkjnl: "support" },
  },
  cmrqialby003tudpwm3ubl9ll: {
    outcome: "confirm",
    title: "交易成本是农业社会化服务组织运行与模式选择的重要机制",
    statement: "农业社会化服务的组织运行与模式选择受到交易成本约束。现有文献分别表明，外包交易成本会参与服务市场供需结构调整，制度冲突会抬高服务成本，而垂直协作和服务生态系统可作为降低交易成本的组织路径。",
    explanation: "三篇文献形成了可核验的互补证据：第一篇说明外包交易成本与补贴、市场竞争共同推动服务供需结构调整；第二篇说明多主体制度冲突是高交易成本的重要来源，并提出服务生态系统的制度改进路径；第三篇以合作社案例说明垂直协作可降低外包交易成本。三者共同支持“交易成本是组织运行与模式选择的重要机制”，但研究设计以理论分析、宏观演进和单案例为主，不能据此推断统一的平均因果效应或效应大小。",
    decisions: {
      cmq08j5lu01c2udawvo6ztxki: "boundary",
      cmq09ite307caudawfmo5c91q: "support",
      cmq09kka008mzudawt70vfbwb: "support",
    },
    clearFalseUnusable: ["cmq08j5lu01c2udawvo6ztxki", "cmq09kka008mzudawt70vfbwb"],
  },
  cmrqzr1cw0l5audnkfc6zs9sx: {
    outcome: "reject",
    explanation: "辅助人工审核未通过：现有两条材料中，一条只证明数字乡村政策促进农民增收，不能推出城乡收入差距变化；另一条只说明研究设计，没有报告城乡收入差距的结果方向。当前材料只能形成“需要继续查找结果段”的阅读任务，不能形成跨文献结论或研究共识。",
    decisions: {
      cmq0amwiv0emrudawknfpyv3f: "exclude",
      cmq0anjz30eyeudawdgs1vo0w: "boundary",
    },
  },
};

function cleanTagList(value) {
  return splitTags(value).filter((tag) => !["待用户确认", "AI建议", "AI 建议", "待复核"].includes(tag));
}

function rejectedClaimTags(value) {
  return Array.from(new Set([...cleanTagList(value), "不可采用", "AI复核未通过", "辅助人工审核"])).join(",");
}

function confirmedClaimTags(value) {
  return markEvidenceTagsConfirmed(cleanTagList(value).join(","));
}

function clearFalseUnusableTags(value) {
  return splitTags(value)
    .filter((tag) => !["观点与原文语义不支持", "不可采用", "证据无法定位", "原文无法定位"].includes(tag))
    .join(",");
}

function evidenceNote(claimTitle, decision) {
  const descriptions = {
    support: `辅助人工审核：该原文直接支持“${claimTitle}”中的核心判断。正式引用前仍需核对完整语境和页码。`,
    boundary: `辅助人工审核：该原文只支持“${claimTitle}”的一部分或提供适用边界，不能单独证明完整判断。`,
    counter: `辅助人工审核：该原文提供与“${claimTitle}”不同方向的结果，应作为异质性或反向证据保留。`,
    exclude: `辅助人工审核：该原文不能支持“${claimTitle}”，已从正式支撑证据中排除。`,
  };
  return descriptions[decision] || "辅助人工审核：尚未判断证据作用。";
}

async function main() {
  const report = { mode: shouldFix ? "fixed" : "audit_only", confirmed: [], rejected: [], missing: [] };

  for (const [claimId, plan] of Object.entries(reviewPlan)) {
    const claim = await prisma.claim.findUnique({
      where: { id: claimId },
      include: { evidences: true, evidenceLinks: true },
    });
    if (!claim) {
      report.missing.push(claimId);
      continue;
    }

    const title = plan.title || claim.title;
    const claimData = plan.outcome === "confirm"
      ? {
          title,
          statement: plan.statement || claim.statement,
          explanation: plan.explanation,
          tags: confirmedClaimTags(claim.tags),
        }
      : { explanation: plan.explanation, tags: rejectedClaimTags(claim.tags) };

    if (shouldFix) {
      await prisma.$transaction(async (tx) => {
        await tx.claim.update({ where: { id: claim.id }, data: claimData });

        for (const evidence of claim.evidences) {
          const decision = plan.decisions[evidence.paperId] || "exclude";
          const clearFalseUnusable = plan.clearFalseUnusable?.includes(evidence.paperId);
          const baseTags = clearFalseUnusable ? clearFalseUnusableTags(evidence.tags) : evidence.tags;
          const tags = plan.outcome === "confirm" && decision !== "exclude"
            ? markEvidenceTagsConfirmed(baseTags)
            : baseTags;
          await tx.evidence.update({
            where: { id: evidence.id },
            data: {
              tags: applyEvidenceDecisionMarker(tags, decision) || null,
              credibilityNote: evidenceNote(title, decision),
            },
          });
        }

        for (const link of claim.evidenceLinks) {
          const decision = plan.decisions[link.paperId] || "exclude";
          const clearFalseUnusable = plan.clearFalseUnusable?.includes(link.paperId);
          const base = clearFalseUnusable ? "" : link.relevanceNote;
          await tx.evidenceLink.update({
            where: { id: link.id },
            data: { relevanceNote: applyEvidenceDecisionMarker(`${base || ""} ${evidenceNote(title, decision)}`, decision) },
          });
        }
      });
    }

    (plan.outcome === "confirm" ? report.confirmed : report.rejected).push({
      id: claim.id,
      title,
      evidenceCount: claim.evidences.length,
      linkCount: claim.evidenceLinks.length,
      decisions: plan.decisions,
    });
  }

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
