import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

function clean(value, max = 1000) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function compact(value) {
  return clean(value).replace(/\s+/g, "");
}

function splitAuthors(value) {
  return clean(value)
    .replace(/[，,、；;]+/g, ";")
    .split(";")
    .map((item) => item.trim())
    .filter((item) => /^[\u4e00-\u9fff]{2,4}$/.test(item));
}

function looksBadTitle(title) {
  const value = clean(title);
  if (/^(sr proof|proof|download|paper|article|untitled|unknown)/i.test(value)) return true;
  if (/电子商务发展不仅可能|The develo ment|卷第|Vol\.\d+|China\s*Economic\s*Quarterl/i.test(value)) return true;
  if (value.length > 54 && /(不仅|可能|能够|表明|发现|基于|本文|本研究|研究发现)/.test(value)) return true;
  return false;
}

function looksBadJournal(journal) {
  const value = clean(journal);
  return !value || /China\s*Economic\s*Quarterl|Vol\.|No\.|摘要|关键词|作者/i.test(value);
}

function looksBadAuthors(authors) {
  if (!authors.length) return true;
  return authors.some((name) => /^(卷第|作者|摘要|关键词|unknown)$/i.test(clean(name)) || /\d/.test(clean(name)));
}

const inlineAuthorStopWords = new Set(["来自", "基于", "关于", "研究", "分析", "影响", "机制", "路径", "证据", "农村", "农业", "数字", "经济", "如何", "促进", "中国"]);
const commonChineseSurnameChars = "赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴宋庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣邓郁单杭洪包诸左石崔吉龚程邢裴陆荣翁荀羊於惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘斜厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲台从鄂索咸籍赖卓蔺屠蒙池乔阴胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍璩桑桂濮牛寿通边扈燕冀浦尚农温庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓公";

function splitInlineTitleBeforeAuthor(value) {
  const source = clean(value, 700);
  const cuePattern = /^(本文|本研究|文章|电子商务|农村|农业|基于|随着|在|从|通过|能够|可以|对|为|是|,|，|。)/;
  const maxStart = Math.min(source.length - 4, 180);
  for (let start = 8; start <= maxStart; start += 1) {
    for (let length = 2; length <= 4; length += 1) {
      const name = source.slice(start, start + length);
      const rest = source.slice(start + length, start + length + 14);
      if (!/^[\u4e00-\u9fff]{2,4}$/.test(name) || inlineAuthorStopWords.has(name) || !commonChineseSurnameChars.includes(name[0] || "")) continue;
      if (!cuePattern.test(rest)) continue;
      const candidate = source.slice(0, start).trim();
      if (/[—–-]+$/.test(candidate)) continue;
      if (candidate.length >= 8 && /[?？：:—]|研究|分析|影响|机制|路径|证据|效应|评价|测度|探讨/.test(candidate)) return candidate;
    }
  }
  return "";
}

function extractFootnoteAuthors(text) {
  const source = clean(text, 5000);
  const names = new Set();
  for (const match of source.matchAll(/(?:^|[*＊;；])\s*([\u4e00-\u9fff]{2,4}(?:[、，,]\s*[\u4e00-\u9fff]{2,4}){0,6})\s*[，,]\s*[^。；;]{0,80}(大学|学院|研究中心|研究院)/g)) {
    for (const name of splitAuthors(match[1])) names.add(name);
  }
  return [...names];
}

function inferInlineHeaderMetadata(paper) {
  const text = clean([paper.extractedText, paper.pdfText, paper.abstract].filter(Boolean).join(" "), 8000);
  const normalized = text.replace(/\s+/g, " ");
  const compactText = compact(normalized);
  const result = {};

  if (/经济学\(季刊\)|ChinaEconomicQuarterly|China\s*Economic\s*Quarterly/i.test(compactText)) {
    result.journal = "经济学(季刊)";
    const year = normalized.match(/(?:^|[^0-9])((?:19|20)\d{2})\s*年\s*\d+\s*月/)?.[1] || normalized.match(/(?:March|April|May|June|July|August|September|October|November|December),?\s*((?:19|20)\d{2})/i)?.[1];
    if (year) result.year = Number(year);
  }

  const titleTail =
    normalized.match(/China\s*Economic\s*Quarterly\s*(?:March|April|May|June|July|August|September|October|November|December)?[,]?\s*(?:19|20)\d{2}\s*(.+)$/i)?.[1] ||
    normalized.match(/经济学\s*[（(]\s*季刊\s*[）)].{0,120}?(?:19|20)\d{2}\s*年\s*\d+\s*月\s*(.+)$/)?.[1] ||
    "";
  const titleCandidate = splitInlineTitleBeforeAuthor(titleTail);
  if (titleCandidate) {
    const title = clean(titleCandidate, 180)
      .replace(/—{2,}/g, "——")
      .replace(/\s+/g, "");
    if (title.length >= 8 && !/(摘要|关键词|参考文献|作者简介|基金项目)/.test(title)) result.title = title;
  }

  const authors = extractFootnoteAuthors(normalized);
  if (authors.length) result.authors = authors;
  return result;
}

async function replaceAuthors(paperId, names) {
  await prisma.paperAuthor.deleteMany({ where: { paperId } });
  for (const [index, name] of names.entries()) {
    const author = await prisma.author.upsert({
      where: { name },
      create: { name },
      update: {},
    });
    await prisma.paperAuthor.create({
      data: {
        paperId,
        authorId: author.id,
        order: index + 1,
      },
    });
  }
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      authors: { include: { author: true } },
    },
  });
  const changes = [];
  for (const paper of papers) {
    const inferred = inferInlineHeaderMetadata(paper);
    const currentAuthors = paper.authors.map((item) => item.author.name);
    const data = {};
    const authorUpdate = inferred.authors?.length && looksBadAuthors(currentAuthors) ? inferred.authors : null;

    if (inferred.title && looksBadTitle(paper.title)) data.title = inferred.title;
    if (inferred.journal && looksBadJournal(paper.journal)) data.journal = inferred.journal;
    if (inferred.year && !paper.year) data.year = inferred.year;

    if (Object.keys(data).length || authorUpdate) {
      changes.push({
        id: paper.id,
        before: {
          title: paper.title,
          journal: paper.journal,
          year: paper.year,
          authors: currentAuthors,
        },
        after: {
          ...data,
          authors: authorUpdate || currentAuthors,
        },
      });
      if (shouldFix) {
        await prisma.$transaction(async (tx) => {
          if (Object.keys(data).length) await tx.paper.update({ where: { id: paper.id }, data });
        });
        if (authorUpdate) await replaceAuthors(paper.id, authorUpdate);
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        changeCount: changes.length,
        changes: changes.slice(0, 20),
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
