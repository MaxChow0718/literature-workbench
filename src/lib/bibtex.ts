export type BibTexEntry = {
  type: string;
  key: string;
  fields: Record<string, string>;
};

export function parseBibTex(input: string): BibTexEntry[] {
  const entries: BibTexEntry[] = [];
  let index = 0;

  while (index < input.length) {
    const at = input.indexOf("@", index);
    if (at === -1) break;

    const open = input.indexOf("{", at);
    if (open === -1) break;

    const type = input.slice(at + 1, open).trim().toLowerCase();
    let depth = 1;
    let cursor = open + 1;
    let inQuote = false;

    while (cursor < input.length && depth > 0) {
      const char = input[cursor];
      if (char === '"' && input[cursor - 1] !== "\\") inQuote = !inQuote;
      if (!inQuote && char === "{") depth += 1;
      if (!inQuote && char === "}") depth -= 1;
      cursor += 1;
    }

    const body = input.slice(open + 1, cursor - 1);
    const firstComma = body.indexOf(",");
    if (firstComma > 0) {
      const key = body.slice(0, firstComma).trim();
      const fieldBody = body.slice(firstComma + 1);
      entries.push({ type, key, fields: parseFields(fieldBody) });
    }
    index = cursor;
  }

  return entries;
}

function parseFields(body: string) {
  const fields: Record<string, string> = {};
  let index = 0;

  while (index < body.length) {
    while (/[\s,]/.test(body[index] ?? "")) index += 1;
    const keyStart = index;
    while (/[A-Za-z0-9_\-]/.test(body[index] ?? "")) index += 1;
    const key = body.slice(keyStart, index).trim().toLowerCase();
    if (!key) break;

    while (/\s/.test(body[index] ?? "")) index += 1;
    if (body[index] !== "=") break;
    index += 1;
    while (/\s/.test(body[index] ?? "")) index += 1;

    const { value, nextIndex } = readValue(body, index);
    fields[key] = cleanupBibTexValue(value);
    index = nextIndex;
  }

  return fields;
}

function readValue(body: string, index: number) {
  const opener = body[index];
  if (opener === "{") {
    let depth = 1;
    let cursor = index + 1;
    while (cursor < body.length && depth > 0) {
      if (body[cursor] === "{") depth += 1;
      if (body[cursor] === "}") depth -= 1;
      cursor += 1;
    }
    return { value: body.slice(index + 1, cursor - 1), nextIndex: cursor + 1 };
  }

  if (opener === '"') {
    let cursor = index + 1;
    while (cursor < body.length) {
      if (body[cursor] === '"' && body[cursor - 1] !== "\\") break;
      cursor += 1;
    }
    return { value: body.slice(index + 1, cursor), nextIndex: cursor + 1 };
  }

  let cursor = index;
  while (cursor < body.length && body[cursor] !== ",") cursor += 1;
  return { value: body.slice(index, cursor), nextIndex: cursor + 1 };
}

function cleanupBibTexValue(value: string) {
  return value
    .replace(/[{}]/g, "")
    .replace(/\\&/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function bibTexEntryToPaper(entry: BibTexEntry) {
  const fields = entry.fields;
  const authors = (fields.author ?? "")
    .split(/\s+and\s+/i)
    .map((name) => name.trim())
    .filter(Boolean);

  return {
    title: fields.title || entry.key,
    authors,
    abstract: fields.abstract,
    journal: fields.journal || fields.booktitle,
    year: fields.year ? Number.parseInt(fields.year, 10) : undefined,
    doi: fields.doi,
    volume: fields.volume,
    issue: fields.number,
    pages: fields.pages,
    publisher: fields.publisher,
    url: fields.url,
    keywords: fields.keywords,
  };
}
