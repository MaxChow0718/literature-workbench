import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");
const targetEvidenceCount = Number(process.argv.find((arg) => arg.startsWith("--target="))?.split("=")[1] || 3);
const maxPapers = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 120);

function clean(value, max = 1200) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function normalize(value) {
  return clean(value, 1000)
    .replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "")
    .toLowerCase();
}

function splitSentences(text) {
  const source = clean(text, 120_000)
    .replace(/([。！？；;])(?=\S)/g, "$1\n")
    .replace(/([.!?])\s+(?=[A-Z0-9])/g, "$1\n");

  return source
    .split(/\n+/)
    .flatMap((line) => {
      const trimmed = clean(line, 900);
      if (trimmed.length <= 320) return [trimmed];
      return trimmed.split(/(?<=[。！？；;.!?])\s*/);
    })
    .map((item) => normalizeEvidenceSentence(clean(item, 360)))
    .filter(Boolean);
}

function extractEvidenceZones(text) {
  const source = clean(text, 160_000);
  const zones = [];
  const headingPattern =
    /(?:^|[\n。！？；;])\s*(?:[一二三四五六七八九十]+[、.．）)]|\d+(?:\.\d+)*[、.．）)]\s*)?\s*(摘要|研究发现|主要发现|实证结果|结果分析|机制检验|稳健性检验|异质性分析|进一步分析|讨论|结论|研究结论|结论与建议|结语|Abstract|Discussion|Results?|Findings?|Conclusion)\b/gi;

  let match;
  while ((match = headingPattern.exec(source))) {
    zones.push(source.slice(Math.max(0, match.index), match.index + 5200));
  }

  const abstractMatch = source.match(/摘要[:：]?\s*([\s\S]{80,2000}?)(?:关键词|Key words|Keywords|中图分类号|文献标识码|一、|1[、.．])/i);
  if (abstractMatch?.[1] && !looksLikeMetadata(abstractMatch[1])) zones.unshift(`摘要：${abstractMatch[1]}`);

  if (!zones.length) {
    zones.push(source.slice(0, 12_000));
    if (source.length > 16_000) zones.push(source.slice(-10_000));
  }

  return [...new Set(zones.map((zone) => clean(zone, 5200)).filter(Boolean))];
}

function evidenceMarkerPattern() {
  return /(研究发现|研究表明|研究结果表明|研究结果显示|结果表明|结果显示|实证结果显示|实证结果表明|实证发现|回归结果显示|回归结果表明|分析结果显示|分析结果表明|机制检验表明|机制分析表明|异质性分析表明|稳健性检验表明|进一步研究发现|进一步分析表明|上述结果表明|结论表明|we find|we found|our results|the results show|this paper finds|this study finds|findings indicate|results suggest)/i;
}

function normalizeEvidenceSentence(sentence) {
  const value = clean(sentence, 420);
  const marker = value.match(evidenceMarkerPattern());
  if (marker && marker.index && marker.index > 0 && marker.index < 140) return clean(value.slice(marker.index), 360);
  return value;
}

function ownFindingSignal(value) {
  return /本文发现|本文认为|本文主张|本文结果|本研究发现|本研究认为|研究发现|结果表明|结果显示|结论表明|实证结果|回归结果|作者认为|we find|we found|our results|the results show|this paper finds|this study finds/i.test(value);
}

function evidenceSignalScore(value) {
  const text = clean(value, 420);
  let score = 0;
  if (evidenceMarkerPattern().test(text)) score += 5;
  if (/显著|正向|负向|促进|抑制|提高|降低|增加|减少|改善|制约|影响|驱动|作用|效应/.test(text)) score += 3;
  if (/机制|路径|渠道|中介|调节|异质性|传导|通过/.test(text)) score += 2;
  if (/不足|缺陷|局限|空白|尚显不足|有待|亟待|瓶颈/.test(text)) score += 2;
  if (/\d+(\.\d+)?%|\d+(\.\d+)?\s*个标准差|DID|PSM|IV|固定效应|面板|准自然实验|空间/.test(text)) score += 1;
  if (/\b(find|found|show|suggest|indicate|argue|conclude|result|effect|impact|increase|decrease|reduce|improve|significant|mechanism|framework|evidence)\b/i.test(text)) score += 3;
  if (text.length >= 50 && text.length <= 190) score += 2;
  if (/首先|其次|此外|最后|一是|二是|三是/.test(text)) score -= 1;
  if (/背景|现状|近年来|随着/.test(text) && !/(发现|结果|表明|影响|机制|不足|制约)/.test(text)) score -= 3;
  if (looksLikeAimOnly(text) || looksLikePolicyAdviceOnly(text) || looksLikeLiteratureReview(text) || looksLikeMetadata(text)) score -= 8;
  return score;
}

function looksLikeAimOnly(value) {
  const text = clean(value, 420);
  if (evidenceMarkerPattern().test(text)) return false;
  if (/^摘要[:：]?.{0,120}(本文|本研究|文章|该文).{0,80}(基于|通过|利用|采用|选取|运用|测度|揭示|分析|构建|检验)/.test(text)) return true;
  if (/^(本文|本研究|文章|该文)(以|从|基于|通过|利用|采用|选取|聚焦|旨在|试图|构建|剖析|归纳|分析|探讨|测度|检验|梳理|总结|在分析)/.test(text)) return true;
  if (/提出如下假设|提出.{0,20}研究假设|理论预期|H\d/.test(text)) return true;
  return false;
}

function looksLikePolicyAdviceOnly(value) {
  const text = clean(value, 420);
  return /政策建议|提出如下建议|应当|需要加快|需要进一步|加强|完善|推进/.test(text) && !/(研究发现|结果表明|结果显示|不足|制约|瓶颈|实证结果)/.test(text);
}

function looksLikeLiteratureReview(value) {
  const text = clean(value, 420);
  if (/^(针对|关于).{2,50}的研究发现/.test(text)) return true;
  if (ownFindingSignal(text)) return false;
  if (/([\u4e00-\u9fff]{2,4}(和[\u4e00-\u9fff]{2,4})?|[\u4e00-\u9fff]{2,4}等|[A-Z][A-Za-z-]+ et al\.?)\s*[（(]\s*\d{4}\s*[）)].{0,80}(研究发现|发现|结果表明|指出|认为)/i.test(text)) return true;
  if (/^(一些学者|不少学者|有学者|已有研究|相关研究|文献指出|文献认为|前人研究|国内外研究)/.test(text)) return true;
  return false;
}

function looksLikeMetadata(value) {
  const text = clean(value, 420);
  return /基金项目|作者简介|通讯作者|参考文献|References|Acknowledg(e)?ments?|Funding|Appendix|Email|E-mail|中图分类号|文献标识码|收稿日期|责任编辑|DOI[:：]|CNKI|中国知网|journal homepage/i.test(text);
}

function looksLikeTableNoise(value) {
  const text = clean(value, 420);
  const digits = text.match(/\d/g)?.length ?? 0;
  if (text.length > 60 && digits / text.length > 0.32) return true;
  if (/\d{4}\s*年第\s*\d+\s*期|总第\s*\d+\s*期/.test(text)) return true;
  if (/^(表|图)\s*\d|^Table\s+\d|^Fig\.?\s*\d/i.test(text)) return true;
  if (/(第?\(?\d+\)?列|表\d|图\d|模型\(?\d+\)?|标准误|变量名称|控制变量|固定效应)/.test(text) && !/(结果表明|结果显示|研究发现|说明|意味着|显著)/.test(text)) return true;
  return false;
}

function looksLikeMojibake(value) {
  const text = clean(value, 420);
  const hits = text.match(/(?:閿|闁|閼|闂|缂|婵|鑴|鑺|脙|脗|芒聙|茂录|茫聙)/g)?.length ?? 0;
  return hits >= 3 || /锟{2,}|\(cid:\d+\)|adoptio n|se rvice|in volves|coun tries|la rgely|produc tivity|就业机惠金融|增会[,，]?突破|岗收|普用数字设备|职能定$|现代植保服务$|为农导意见|具体施可以|消费扩容而言/i.test(text);
}

function isUsefulEvidenceSentence(sentence) {
  const value = clean(sentence, 420);
  if (value.length < 36 || value.length > 280) return false;
  if (/[0-9][.．]$/.test(value)) return false;
  if (value.length > 80 && /[的和与及在为对将把有]$/.test(value)) return false;
  if (value.length > 220 && !/[。！？.!?]$/.test(value) && !/[。！？.!?]/.test(value.slice(-80))) return false;
  if (/[，,、；;：:]$/.test(value)) return false;
  if (/^[,.;:，。；、\s\dA-Za-z()%-]+$/.test(value)) return false;
  if (looksLikeMojibake(value) || looksLikeTableNoise(value) || looksLikeMetadata(value)) return false;
  if (looksLikeAimOnly(value) || looksLikePolicyAdviceOnly(value) || looksLikeLiteratureReview(value)) return false;
  if (/研究表明.{20,180}(?:\[\d+[-,\d]*\]|\d+\])/.test(value) && !/(本文|本研究|结果|实证|回归|发现)/.test(value)) return false;
  if (!evidenceMarkerPattern().test(value) && evidenceSignalScore(value) < 8) return false;
  return evidenceSignalScore(value) >= 8;
}

function inferWritingUse(text) {
  if (/方法|模型|数据|样本|回归|DID|DEA|PSM|IV|RDD|method|model|data|sample|regression/i.test(text)) return "方法说明";
  if (/理论|机制|框架|假设|路径|theory|mechanism|framework/i.test(text)) return "理论机制";
  if (/不足|局限|未来|建议|空白|future|limitation|gap/i.test(text)) return "研究不足";
  if (/结果|发现|表明|显示|显著|effect|impact|result|find/i.test(text)) return "结果讨论";
  return "文献综述";
}

function contextAround(text, sentence) {
  const idx = text.indexOf(sentence);
  if (idx < 0) return { before: "", after: "" };
  return {
    before: clean(text.slice(Math.max(0, idx - 180), idx), 180),
    after: clean(text.slice(idx + sentence.length, idx + sentence.length + 180), 180),
  };
}

function pageNumberFor(paper, sentence) {
  const key = normalize(sentence).slice(0, 80);
  if (!key) return null;
  for (const page of paper.pageTexts || []) {
    if (normalize(page.content).includes(key)) return page.pageNumber;
  }
  return null;
}

function candidateSentences(paper) {
  const fullText = clean([paper.extractedText, paper.pdfText].filter(Boolean).join("\n"), 140_000);
  const existing = new Set([
    ...(paper.excerpts || []).map((item) => normalize(item.content).slice(0, 120)),
    ...(paper.evidences || []).map((item) => normalize(item.originalText).slice(0, 120)),
    ...(paper.evidenceLinks || []).map((item) => normalize(item.originalText).slice(0, 120)),
  ]);

  const seen = new Set();
  return extractEvidenceZones(fullText)
    .flatMap((zone) => splitSentences(zone))
    .map((sentence) => normalizeEvidenceSentence(sentence))
    .filter((sentence) => {
      const key = normalize(sentence).slice(0, 120);
      if (!key || seen.has(key) || existing.has(key) || !isUsefulEvidenceSentence(sentence)) return false;
      seen.add(key);
      return true;
    })
    .map((sentence) => ({ sentence, score: evidenceSignalScore(sentence) }))
    .sort((left, right) => right.score - left.score)
    .slice(0, 8);
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      excerpts: true,
      evidences: true,
      evidenceLinks: true,
      pageTexts: { orderBy: { pageNumber: "asc" }, take: 100 },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: maxPapers,
  });

  const changed = [];
  for (const paper of papers) {
    const evidenceCount = paper.excerpts.length + paper.evidences.length + paper.evidenceLinks.length;
    const needed = Math.max(0, targetEvidenceCount - evidenceCount);
    if (!needed) continue;

    const picks = candidateSentences(paper).slice(0, needed);
    if (!picks.length) continue;

    const fullText = clean([paper.extractedText, paper.pdfText].filter(Boolean).join("\n"), 140_000);
    if (!dryRun) {
      for (const pick of picks) {
        const context = contextAround(fullText, pick.sentence);
        await prisma.excerpt.create({
          data: {
            userId: paper.userId,
            workspaceId: paper.workspaceId,
            paperId: paper.id,
            content: pick.sentence,
            pageNumber: pageNumberFor(paper, pick.sentence),
            contextBefore: context.before,
            contextAfter: context.after,
            note: "系统从可读正文中抽取的候选证据句。正式写作前请回到原文核对页码、语境和作者原意。",
            tags: "自动候选,需复核,证据补强",
            tagText: "自动候选;需复核;证据补强",
            writingUse: inferWritingUse(pick.sentence),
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
      samples: picks.map((item) => item.sentence.slice(0, 120)),
    });
  }

  console.log(
    JSON.stringify(
      {
        mode: dryRun ? "dry-run" : "fix",
        changedPaperCount: changed.length,
        addedExcerptCount: changed.reduce((sum, item) => sum + item.added, 0),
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
