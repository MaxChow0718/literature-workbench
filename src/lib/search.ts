import { prisma } from "@/lib/prisma";
import { cleanExtractedText } from "@/lib/text-quality";

function tokenize(text: string) {
  return text
    .toLowerCase()
    .split(/[\s,.;:!?()[\]{}"'，。；：！？（）【】]+/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2);
}

function scoreText(queryTokens: string[], text?: string | null) {
  if (!text) return 0;
  const haystack = cleanExtractedText(text).toLowerCase();
  return queryTokens.reduce((score, token) => score + (haystack.includes(token) ? 1 : 0), 0);
}

function snippet(text?: string | null, queryTokens: string[] = []) {
  if (!text) return "";
  const compact = cleanExtractedText(text).replace(/\s+/g, " ").trim();
  const firstHit = queryTokens
    .map((token) => compact.toLowerCase().indexOf(token))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, firstHit - 60);
  return compact.slice(start, start + 220);
}

export async function searchLocalLibrary(userId: string, query: string) {
  const queryTokens = tokenize(query);
  if (!queryTokens.length) {
    return { query, papers: [], excerpts: [], notes: [], knowledgeNodes: [], claims: [] };
  }

  const [papers, excerpts, notes, knowledgeNodes, claims] = await Promise.all([
    prisma.paper.findMany({
      where: { userId },
      include: { authors: { include: { author: true }, orderBy: { order: "asc" } }, tags: { include: { tag: true } } },
      take: 120,
    }),
    prisma.excerpt.findMany({ where: { userId }, include: { paper: true }, take: 120 }),
    prisma.note.findMany({ where: { userId }, include: { paper: true }, take: 120 }),
    prisma.knowledgeNode.findMany({ where: { userId }, take: 120 }),
    prisma.claim.findMany({ where: { userId }, include: { evidenceLinks: { include: { paper: true } }, evidences: { include: { paper: true } } }, take: 120 }),
  ]);

  return {
    query,
    strategy: "关键词匹配 + 简单文本相似度",
    papers: papers
      .map((paper) => {
        const authorText = paper.authors.map((item) => item.author.name).join(" ");
        const score =
          scoreText(queryTokens, paper.title) * 4 +
          scoreText(queryTokens, authorText) * 3 +
          scoreText(queryTokens, paper.abstract) * 2 +
          scoreText(queryTokens, paper.keywords) * 2 +
          scoreText(queryTokens, paper.extractedText || paper.pdfText);
        return {
          id: paper.id,
          title: paper.title,
          year: paper.year,
          journal: paper.journal,
          score,
          reason: "标题、作者、摘要、关键词或提取文本匹配",
          context: snippet(paper.extractedText || paper.pdfText || paper.abstract, queryTokens),
        };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score),
    excerpts: excerpts
      .map((excerpt) => ({
        id: excerpt.id,
        paperId: excerpt.paperId,
        paperTitle: excerpt.paper.title,
        pageNumber: excerpt.pageNumber,
        score: scoreText(queryTokens, excerpt.content) * 3 + scoreText(queryTokens, excerpt.comment),
        reason: "摘录原文或备注匹配",
        context: snippet(excerpt.content, queryTokens),
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score),
    notes: notes
      .map((note) => ({
        id: note.id,
        paperId: note.paperId,
        paperTitle: note.paper.title,
        score: scoreText(queryTokens, note.title) * 2 + scoreText(queryTokens, note.content),
        reason: "笔记标题或内容匹配",
        context: snippet(note.content, queryTokens),
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score),
    knowledgeNodes: knowledgeNodes
      .map((node) => ({
        id: node.id,
        title: node.title,
        type: node.type,
        status: node.status,
        score: scoreText(queryTokens, node.title) * 4 + scoreText(queryTokens, node.description) * 2 + scoreText(queryTokens, node.userNote),
        reason: "知识网络节点标题、描述或用户理解匹配",
        context: snippet(`${node.description || ""} ${node.userNote || ""}`, queryTokens),
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score),
    claims: claims
      .map((claim) => ({
        id: claim.id,
        title: claim.title || claim.statement,
        topic: claim.topic,
        score: scoreText(queryTokens, claim.title) * 3 + scoreText(queryTokens, claim.statement) * 3 + scoreText(queryTokens, claim.explanation),
        reason: "观点或解释匹配",
        context: snippet(`${claim.statement} ${claim.explanation || ""}`, queryTokens),
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score),
  };
}
