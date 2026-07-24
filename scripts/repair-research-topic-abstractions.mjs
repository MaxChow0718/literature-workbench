import { PrismaClient } from "@prisma/client";
import {
  abstractResearchTopicFromTitle,
  isTitleDerivedTopicPaste,
  normalizeResearchObjectCandidate,
} from "../src/lib/academic-topic.mjs";

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--fix");

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function isPending(value) {
  return /^(?:待人工确认|未识别|未稳定识别|暂无|不适用)/.test(clean(value));
}

function normalizeLoose(value) {
  return clean(value).normalize("NFKC").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}

function sameAsTitle(value, title) {
  return Boolean(value && title && normalizeLoose(value) === normalizeLoose(title));
}

function repairPayload(payload, title, topic) {
  let changed = false;
  let rejectedObject = "";
  const next = structuredClone(payload || {});
  if (sameAsTitle(next.researchTopic, title)) {
    next.researchTopic = topic;
    changed = true;
  }

  const topicSource = next.sources?.researchTopic;
  if (topicSource) {
    for (const key of ["suggestion", "provisionalSuggestion"]) {
      if (sameAsTitle(topicSource[key], title)) {
        topicSource[key] = topic;
        changed = true;
      }
    }
    if (changed) {
      topicSource.diagnostic = "根据论文题名提炼研究主题，已去除研究体例、视角、困境与路径等修饰；未引入题名之外的新概念。";
    }
  }

  const objectSource = next.sources?.researchObject;
  const objectCandidate = clean(objectSource?.suggestion || objectSource?.provisionalSuggestion || next.researchObject);
  if (objectCandidate && !isPending(objectCandidate) && !normalizeResearchObjectCandidate(objectCandidate)) {
    rejectedObject = objectCandidate;
    if (sameAsTitle(next.researchObject, objectCandidate)) next.researchObject = "";
    if (objectSource) {
      objectSource.suggestion = "";
      objectSource.provisionalSuggestion = "";
      objectSource.reviewStatus = "blocked";
      objectSource.fieldStatus = "no_safe_suggestion";
      objectSource.suggestionType = "no_safe_suggestion";
      objectSource.diagnostic = "原候选是研究目的句，不是研究对象。研究对象必须是实体、群体、区域样本或现象的名词短语。";
      objectSource.nextAction = "请核对摘要或方法中的“研究对象、样本、以……为对象”等表述；无法确定时可保留待确认。";
    }
    changed = true;
  }
  return { next, changed, rejectedObject };
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      title: true,
      researchTopic: true,
      keyInfoExtractions: { select: { id: true, resultJson: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });

  const repairs = [];
  for (const paper of papers) {
    const topic = abstractResearchTopicFromTitle(paper.title);
    const paperNeedsRepair = isTitleDerivedTopicPaste(paper.researchTopic, paper.title);
    const extractionUpdates = [];
    for (const extraction of paper.keyInfoExtractions) {
      try {
        const payload = JSON.parse(extraction.resultJson);
        const repaired = repairPayload(payload, paper.title, topic);
        if (repaired.changed) extractionUpdates.push({ id: extraction.id, resultJson: JSON.stringify(repaired.next), rejectedObject: repaired.rejectedObject });
      } catch {
        // A malformed historical payload is handled by the integrity audit.
      }
    }
    if (!paperNeedsRepair && !extractionUpdates.length) continue;
    repairs.push({
      id: paper.id,
      title: paper.title,
      before: paper.researchTopic,
      after: paperNeedsRepair ? topic : paper.researchTopic,
      extractionUpdates,
    });
  }

  if (APPLY) {
    for (const repair of repairs) {
      await prisma.$transaction([
        ...(repair.before !== repair.after ? [prisma.paper.update({ where: { id: repair.id }, data: { researchTopic: repair.after } })] : []),
        ...repair.extractionUpdates.map((item) => prisma.keyInfoExtraction.update({ where: { id: item.id }, data: { resultJson: item.resultJson } })),
      ]);
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: APPLY ? "fixed" : "preview",
        papers: repairs.length,
        extractions: repairs.reduce((sum, item) => sum + item.extractionUpdates.length, 0),
        repairs: repairs.map((item) => ({
          id: item.id,
          title: item.title,
          before: item.before,
          after: item.after,
          extractions: item.extractionUpdates.length,
          rejectedObjects: item.extractionUpdates.map((entry) => entry.rejectedObject).filter(Boolean),
        })),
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
