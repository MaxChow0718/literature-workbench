export type ReaderAssistBlock = {
  id: string;
  text: string;
  pageNumber?: number | null;
};

export function normalizeReaderAssistBlocks(input: unknown, limit = 4, totalLimit = 4800): ReaderAssistBlock[] {
  if (!Array.isArray(input)) return [];
  const blocks: ReaderAssistBlock[] = [];
  const seen = new Set<string>();
  let total = 0;

  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as { id?: unknown; text?: unknown; pageNumber?: unknown };
    const id = String(item.id || "").trim().slice(0, 100);
    const text = normalizeReaderAssistText(item.text);
    if (!id || !isEnglishReaderAssistCandidate(text) || seen.has(text)) continue;
    if (total + text.length > totalLimit) break;
    seen.add(text);
    blocks.push({
      id,
      text,
      pageNumber: Number.isInteger(Number(item.pageNumber)) && Number(item.pageNumber) > 0 ? Number(item.pageNumber) : null,
    });
    total += text.length;
    if (blocks.length >= limit) break;
  }
  return blocks;
}

export function isUsableReaderAssist(value: unknown) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const chinese = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  return chinese >= 8 && text.length >= 16 && !/真实 AI 未返回|不是正式翻译|mock|翻译失败/i.test(text);
}

export function normalizeReaderAssistText(value: unknown) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 1600);
}

export function normalizeReaderAssistSourceKey(value: unknown) {
  return normalizeReaderAssistText(value)
    .normalize("NFKC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s*([,.;:!?])\s*/g, "$1 ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en-US");
}

function isEnglishReaderAssistCandidate(text: string) {
  if (text.length < 70 || text.length > 1600) return false;
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  const chinese = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  return letters >= 55 && letters > chinese * 3;
}
