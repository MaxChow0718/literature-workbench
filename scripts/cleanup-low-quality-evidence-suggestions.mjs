import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function parsePayload(content) {
  try {
    return JSON.parse(content);
  } catch {
    return {};
  }
}

function clean(value = "") {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function looksLowQuality(payload) {
  const text = clean(payload.originalText);
  const explanation = clean(payload.explanationZh);
  const title = clean(payload.title);
  if (!text || text.length < 24 || text.length > 260) return true;
  if (/系统从可读原文中提取|这是一条候选证据|请确认页码|请核对原文位置|上传解析后识别/.test(explanation)) return true;
  if (/待确认观点|候选观点/.test(title) && title.length > 58) return true;
  if (/^和政策含义如下|^中国社会科学院|^中国现代农业经|^提出更高要求|通过对短视频创/.test(text)) return true;
  if (/革虽然|推”比例|农业大的闭环|部成为|各领与/.test(text.replace(/\s+/g, ""))) return true;
  if (/作者简介|基金项目|参考文献|DOI|Study\s*&\s*Exploration|E-GOVERNMENT|北京工商大学/i.test(text)) return true;
  if (/[,，;；:]$/.test(text)) return true;
  return false;
}

async function main() {
  const suggestions = await prisma.aiSuggestion.findMany({
    where: { type: "evidence_claim", status: "pending" },
  });
  const lowQualityIds = suggestions.filter((item) => looksLowQuality(parsePayload(item.content))).map((item) => item.id);
  if (lowQualityIds.length) {
    await prisma.aiSuggestion.updateMany({
      where: { id: { in: lowQualityIds } },
      data: { status: "dismissed" },
    });
  }
  console.log(JSON.stringify({ checked: suggestions.length, dismissed: lowQualityIds.length }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
