import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const baseUrl = process.env.WORKBENCH_URL || "http://127.0.0.1:3000";

function clean(value, max = 1200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function normalize(value) {
  return clean(value, 220)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "");
}

function usefulYear(value) {
  const year = Number(value);
  return Number.isFinite(year) && year >= 1900 && year <= new Date().getFullYear() + 1;
}

function usefulDoi(value) {
  return /^10\.\d{4,9}\//i.test(clean(value, 180));
}

function usefulAbstract(value) {
  const text = clean(value, 1800);
  return text.length >= 80 && !/^(参考文献|References|基金|作者简介)/i.test(text);
}

function usefulJournal(value, title, doi) {
  const text = clean(value, 180);
  if (!text || text.length > 90) return false;

  const compactText = normalize(text);
  const compactTitle = normalize(title);
  if (compactTitle && compactText && (compactTitle === compactText || compactTitle.includes(compactText) || compactText.includes(compactTitle))) {
    return false;
  }

  if (/表\s*\d|图\s*\d|第\s*\d+\s*卷|^\d+\s*社会科学|^\d+\s*年|政策|主要内容|变量|指标|样本|模型|参考文献|References|Bibliography|\[J\]|DOI|http|www\.|基金|项目|作者简介|通讯作者|研究方向|收稿|修回|Identifying the Partners|New Review of Academic|Journal of Economic Literature/i.test(text)) {
    return false;
  }

  const compact = text.replace(/\s+/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  if (digits / Math.max(compact.length, 1) > 0.18) return false;
  if (/[。；;：:]/.test(text)) return false;
  if (/cnki|j\.cnki/i.test(String(doi || "")) && /^[A-Z][A-Za-z ]+$/.test(text) && !/Scientia Agricultura Sinica|Systems Engineering|World Bank Research Observer|China Economic Review/i.test(text)) {
    return false;
  }

  if (/^(改革|学习与探索|中国农垦|中国农机装备|管理世界|光明日报|农民日报|世界农业)$/i.test(text)) return true;
  const chineseSignal = /学报|经济|管理|研究|观察|论坛|探索|改革|农垦|装备|科学|评论|资源|环境|政务|农业|农村|农林|世界农业|日报|报$/i.test(text);
  const englishSignal = /\b(Journal|Review|Observer|Economics|Economic|Policy|Development|Management|Research|Science|Agricultural|Sinica|Food Policy|World Development|Land Use Policy|Systems Engineering)\b/i.test(text);
  return chineseSignal || englishSignal;
}

async function fetchHealthTargets() {
  const response = await fetch(`${baseUrl}/api/research/health`);
  const health = await response.json();
  return (health.items || [])
    .filter((item) => (item.failedChecks || []).some((check) => ["journal", "year", "abstract"].includes(check.id)))
    .map((item) => item.paper.id);
}

async function fetchSuggestions(id) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 40_000);
  try {
    const response = await fetch(`${baseUrl}/api/papers/${id}/metadata-suggestions`, {
      method: "POST",
      signal: controller.signal,
    });
    return await response.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const ids = await fetchHealthTargets();
  const changes = [];

  for (const id of ids) {
    const paper = await prisma.paper.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        journal: true,
        year: true,
        abstract: true,
        keywords: true,
        doi: true,
      },
    });
    if (!paper) continue;

    const payload = await fetchSuggestions(id);
    const suggestions = payload?.suggestions || {};
    const data = {};
    const fixed = [];

    const currentJournalOk = usefulJournal(paper.journal, paper.title, paper.doi);
    const suggestedJournalOk = usefulJournal(suggestions.journal, paper.title, suggestions.doi || paper.doi);
    if ((!paper.journal || !currentJournalOk) && suggestedJournalOk) {
      data.journal = clean(suggestions.journal, 160);
      fixed.push("journal");
    } else if (paper.journal && !currentJournalOk) {
      data.journal = null;
      fixed.push("clearBadJournal");
    }

    if (!usefulYear(paper.year) && usefulYear(suggestions.year)) {
      data.year = Number(suggestions.year);
      fixed.push("year");
    }

    if (!usefulDoi(paper.doi) && usefulDoi(suggestions.doi)) {
      data.doi = clean(suggestions.doi, 180);
      fixed.push("doi");
    }

    if (!clean(paper.keywords, 360) && clean(suggestions.keywords, 360).length >= 4 && !/参考文献|References/i.test(clean(suggestions.keywords, 360))) {
      data.keywords = clean(suggestions.keywords, 360);
      fixed.push("keywords");
    }

    if (!usefulAbstract(paper.abstract) && usefulAbstract(suggestions.abstract)) {
      data.abstract = clean(suggestions.abstract, 1800);
      fixed.push("abstract");
    }

    if (fixed.length) {
      await prisma.paper.update({ where: { id }, data });
      changes.push({ id, title: paper.title, fixed, data });
      console.log(`updated ${id} ${fixed.join(",")} ${paper.title.slice(0, 48)}`);
    }
  }

  console.log(JSON.stringify({ updated: changes.length, changes }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
