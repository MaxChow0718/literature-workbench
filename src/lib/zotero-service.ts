import { safeCleanValue } from "@/lib/text-quality";
import { normalizeTitle } from "@/lib/citation-discovery";

type ZoteroPaperLike = {
  id: string;
  title?: string | null;
  abstract?: string | null;
  journal?: string | null;
  year?: number | string | null;
  doi?: string | null;
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  publisher?: string | null;
  url?: string | null;
  openAccessUrl?: string | null;
  keywords?: string | null;
  authors?: Array<{ author?: { name?: string | null } | null }> | string[];
};

export type ZoteroStatus = {
  local: {
    configured: boolean;
    ok: boolean;
    url: string;
    message: string;
  };
  web: {
    configured: boolean;
    ok: boolean;
    libraryType: "users" | "groups";
    libraryId?: string;
    message: string;
  };
  nextAction: string;
};

export type ZoteroItemData = {
  key?: string;
  version?: number;
  itemType?: string;
  title?: string;
  creators?: Array<{
    creatorType?: string;
    name?: string;
    firstName?: string;
    lastName?: string;
  }>;
  abstractNote?: string;
  publicationTitle?: string;
  date?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  publisher?: string;
  DOI?: string;
  url?: string;
  tags?: Array<{ tag?: string }>;
  extra?: string;
};

export type ZoteroLibraryItem = {
  key: string;
  version: number;
  data: ZoteroItemData;
};

export type ZoteroPullResult = {
  ok: boolean;
  configured: boolean;
  source: "web" | "local" | "none";
  items: ZoteroLibraryItem[];
  message: string;
};

export function buildZoteroItem(paper: ZoteroPaperLike) {
  const authors = normalizePaperAuthors(paper.authors);
  const tags = splitTags(paper.keywords).map((tag) => ({ tag }));
  const url = safeCleanValue(paper.openAccessUrl || paper.url, "", 500);
  return {
    itemType: "journalArticle",
    title: safeCleanValue(paper.title, "Untitled", 500),
    creators: authors.map((name) => ({ creatorType: "author", name })),
    abstractNote: safeCleanValue(paper.abstract, "", 5000),
    publicationTitle: safeCleanValue(paper.journal, "", 500),
    date: paper.year ? String(paper.year) : "",
    volume: safeCleanValue(paper.volume, "", 80),
    issue: safeCleanValue(paper.issue, "", 80),
    pages: safeCleanValue(paper.pages, "", 80),
    publisher: safeCleanValue(paper.publisher, "", 300),
    DOI: normalizeDoi(paper.doi),
    url,
    tags,
    extra: [
      paper.openAccessUrl ? `Open Access URL: ${paper.openAccessUrl}` : "",
      "Source: Literature Workbench",
      `Workbench Paper ID: ${paper.id}`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

export async function getZoteroStatus(): Promise<ZoteroStatus> {
  const localUrl = zoteroLocalApiUrl();
  const [local, web] = await Promise.all([checkZoteroLocal(localUrl), checkZoteroWeb()]);
  return {
    local,
    web,
    nextAction: web.configured
      ? "可以在设置页读取 Zotero 最近题录，也可以从文献详情查重后回写。同步前仍建议补齐作者、年份、期刊和 DOI。"
      : local.ok
        ? "已检测到 Zotero Desktop，本地题录读取可用；若要云端回写，请配置 ZOTERO_API_KEY 和 ZOTERO_USER_ID。"
        : "还没有检测到 Zotero。你仍可导出 BibTeX/RIS；需要同步时再打开 Zotero Desktop 或配置 Web API。",
  };
}

export async function pushZoteroItem(item: Record<string, unknown>) {
  return upsertZoteroItem(item as ZoteroItemData);
}

export async function upsertZoteroItem(item: ZoteroItemData) {
  const config = zoteroWebConfig();
  if (!config.configured) {
    return {
      ok: false,
      configured: false,
      item,
      message: "未配置 Zotero Web API。已生成 Zotero 题录预览；配置 ZOTERO_API_KEY 和 ZOTERO_USER_ID 后可直接写入。",
    };
  }
  const existing = await findMatchingZoteroItem(item);
  const endpoint = existing
    ? `${config.baseUrl}/${config.libraryType}/${config.libraryId}/items/${existing.key}`
    : `${config.baseUrl}/${config.libraryType}/${config.libraryId}/items`;
  const response = await fetchWithTimeout(endpoint, {
    method: existing ? "PUT" : "POST",
    headers: zoteroHeaders(config.apiKey, true),
    body: JSON.stringify(
      existing
        ? { ...existing.data, ...item, key: existing.key, version: existing.version }
        : [item],
    ),
  });
  const text = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      configured: true,
      status: response.status,
      item,
      message: `Zotero ${existing ? "更新" : "写入"}失败：${text.slice(0, 300) || response.statusText}`,
    };
  }
  return {
    ok: true,
    configured: true,
    status: response.status,
    response: parseMaybeJson(text),
    item,
    action: existing ? "updated" : "created",
    zoteroItemKey: existing?.key || extractCreatedItemKey(text),
    message: existing
      ? "已找到同一工作台文献、DOI 或题名对应的 Zotero 条目，并更新题录，没有重复新建。"
      : "题录已写入 Zotero。请在 Zotero 中核对 collection 与标签是否符合你的整理习惯。",
  };
}

export async function listZoteroItems(limit = 12): Promise<ZoteroPullResult> {
  const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
  const config = zoteroWebConfig();
  if (config.configured) {
    try {
      const response = await fetchWithTimeout(
        `${config.baseUrl}/${config.libraryType}/${config.libraryId}/items/top?limit=${safeLimit}&sort=dateModified&direction=desc&format=json`,
        { headers: zoteroHeaders(config.apiKey) },
      );
      if (response.ok) {
        return {
          ok: true,
          configured: true,
          source: "web",
          items: filterBibliographicItems((await response.json()) as ZoteroLibraryItem[]),
          message: "已读取 Zotero 云端最近题录。只有你确认的条目才会加入本地文献库。",
        };
      }
      return {
        ok: false,
        configured: true,
        source: "web",
        items: [],
        message: `Zotero 云端读取失败：${response.status}。请检查 API Key 是否具有读取权限。`,
      };
    } catch (error) {
      return {
        ok: false,
        configured: true,
        source: "web",
        items: [],
        message: error instanceof Error ? `Zotero 云端读取失败：${error.message}` : "Zotero 云端读取失败。",
      };
    }
  }

  const localUrl = zoteroLocalApiUrl();
  for (const endpoint of [
    `${localUrl}/users/0/items/top?limit=${safeLimit}&sort=dateModified&direction=desc&format=json`,
    `${localUrl}/items/top?limit=${safeLimit}&sort=dateModified&direction=desc&format=json`,
  ]) {
    try {
      const response = await fetchWithTimeout(endpoint, { headers: zoteroHeaders("", false, true) });
      if (response.ok) {
        return {
          ok: true,
          configured: true,
          source: "local",
          items: filterBibliographicItems((await response.json()) as ZoteroLibraryItem[]),
          message: "已从本机 Zotero 读取最近题录。写回 Zotero 仍需要配置 Web API Key。",
        };
      }
    } catch {
      // Try the next local endpoint.
    }
  }
  return {
    ok: false,
    configured: false,
    source: "none",
    items: [],
    message: "未连接 Zotero。请打开 Zotero Desktop，或配置 ZOTERO_API_KEY 与 ZOTERO_USER_ID。",
  };
}

export async function getZoteroItemByKey(key: string) {
  const itemKey = safeCleanValue(key, "", 20).toUpperCase();
  if (!/^[23456789ABCDEFGHIJKLMNPQRSTUVWXYZ]{8}$/.test(itemKey)) return null;
  const config = zoteroWebConfig();
  if (config.configured) {
    const response = await fetchWithTimeout(
      `${config.baseUrl}/${config.libraryType}/${config.libraryId}/items/${itemKey}?format=json`,
      { headers: zoteroHeaders(config.apiKey) },
    );
    if (response.ok) return (await response.json()) as ZoteroLibraryItem;
  }
  const localUrl = zoteroLocalApiUrl();
  for (const endpoint of [
    `${localUrl}/users/0/items/${itemKey}?format=json`,
    `${localUrl}/items/${itemKey}?format=json`,
  ]) {
    try {
      const response = await fetchWithTimeout(endpoint, { headers: zoteroHeaders("", false, true) });
      if (response.ok) return (await response.json()) as ZoteroLibraryItem;
    } catch {
      // Try the next local endpoint.
    }
  }
  return null;
}

export function mapZoteroItemToPaper(item: ZoteroLibraryItem) {
  const data = item.data || {};
  const dateMatch = safeCleanValue(data.date, "", 80).match(/(?:19|20)\d{2}/);
  return {
    zoteroKey: item.key,
    title: safeCleanValue(data.title, "", 500),
    authors: (data.creators ?? [])
      .filter((creator) => !creator.creatorType || creator.creatorType === "author")
      .map((creator) =>
        safeCleanValue(
          creator.name || [creator.firstName, creator.lastName].filter(Boolean).join(" "),
          "",
          180,
        ),
      )
      .filter(Boolean),
    abstract: safeCleanValue(data.abstractNote, "", 5000),
    journal: safeCleanValue(data.publicationTitle, "", 500),
    year: dateMatch ? Number(dateMatch[0]) : undefined,
    doi: normalizeDoi(data.DOI),
    volume: safeCleanValue(data.volume, "", 80),
    issue: safeCleanValue(data.issue, "", 80),
    pages: safeCleanValue(data.pages, "", 120),
    publisher: safeCleanValue(data.publisher, "", 300),
    url: safeCleanValue(data.url, "", 600),
    keywords: (data.tags ?? []).map((tag) => safeCleanValue(tag.tag, "", 120)).filter(Boolean).join("; "),
  };
}

async function findMatchingZoteroItem(item: ZoteroItemData) {
  const config = zoteroWebConfig();
  if (!config.configured) return null;
  const workbenchId = safeCleanValue(item.extra, "", 2000).match(/Workbench Paper ID:\s*([^\s]+)/i)?.[1];
  const queries = [workbenchId, normalizeDoi(item.DOI), safeCleanValue(item.title, "", 240)].filter(
    (value): value is string => Boolean(value),
  );
  for (const query of queries) {
    const params = new URLSearchParams({ q: query, qmode: "everything", limit: "10", format: "json" });
    const response = await fetchWithTimeout(
      `${config.baseUrl}/${config.libraryType}/${config.libraryId}/items/top?${params.toString()}`,
      { headers: zoteroHeaders(config.apiKey) },
    );
    if (!response.ok) continue;
    const items = filterBibliographicItems((await response.json()) as ZoteroLibraryItem[]);
    const match = items.find((candidate) => {
      const candidateWorkbenchId = safeCleanValue(candidate.data.extra, "", 2000).match(/Workbench Paper ID:\s*([^\s]+)/i)?.[1];
      if (workbenchId && candidateWorkbenchId === workbenchId) return true;
      const leftDoi = normalizeDoi(item.DOI).toLowerCase();
      const rightDoi = normalizeDoi(candidate.data.DOI).toLowerCase();
      if (leftDoi && rightDoi && leftDoi === rightDoi) return true;
      return normalizeTitle(item.title) === normalizeTitle(candidate.data.title);
    });
    if (match) return match;
  }
  return null;
}

async function checkZoteroLocal(localUrl: string): Promise<ZoteroStatus["local"]> {
  const endpoints = [`${localUrl}/users/0/items?limit=1`, `${localUrl}/items?limit=1`];
  for (const endpoint of endpoints) {
    try {
      const response = await fetchWithTimeout(endpoint, {
        headers: zoteroHeaders("", false, true),
      });
      if (response.ok) {
        return {
          configured: true,
          ok: true,
          url: localUrl,
          message: "Zotero Desktop 本地 API 可用，可用于读取题录状态。",
        };
      }
    } catch {
      // Try the next endpoint.
    }
  }
  return {
    configured: true,
    ok: false,
    url: localUrl,
    message: "未检测到 Zotero Desktop 本地 API。请打开 Zotero，并允许本机应用通信。",
  };
}

async function checkZoteroWeb(): Promise<ZoteroStatus["web"]> {
  const config = zoteroWebConfig();
  if (!config.configured) {
    return {
      configured: false,
      ok: false,
      libraryType: config.libraryType,
      libraryId: config.libraryId,
      message: "未配置 Zotero Web API Key。当前只支持导出 BibTeX/RIS 或生成同步预览。",
    };
  }
  try {
    const response = await fetchWithTimeout(`${config.baseUrl}/${config.libraryType}/${config.libraryId}/items?limit=1`, {
      headers: { "Zotero-API-Key": config.apiKey },
    });
    return {
      configured: true,
      ok: response.ok,
      libraryType: config.libraryType,
      libraryId: config.libraryId,
      message: response.ok ? "Zotero Web API 可用，可以读取并回写题录。" : `Zotero Web API 检测失败：${response.status}`,
    };
  } catch (error) {
    return {
      configured: true,
      ok: false,
      libraryType: config.libraryType,
      libraryId: config.libraryId,
      message: error instanceof Error ? `Zotero Web API 检测失败：${error.message}` : "Zotero Web API 检测失败。",
    };
  }
}

function zoteroLocalApiUrl() {
  return safeCleanValue(process.env.ZOTERO_LOCAL_API_URL, "http://127.0.0.1:23119/api", 200).replace(/\/$/, "");
}

function zoteroWebConfig() {
  const libraryType = (safeCleanValue(process.env.ZOTERO_LIBRARY_TYPE, "users", 20) === "groups" ? "groups" : "users") as "users" | "groups";
  const libraryId = safeCleanValue(process.env.ZOTERO_LIBRARY_ID || process.env.ZOTERO_USER_ID, "", 80);
  const apiKey = safeCleanValue(process.env.ZOTERO_API_KEY, "", 200);
  return {
    baseUrl: safeCleanValue(process.env.ZOTERO_WEB_API_URL, "https://api.zotero.org", 200).replace(/\/$/, ""),
    libraryType,
    libraryId,
    apiKey,
    configured: Boolean(libraryId && apiKey),
  };
}

function normalizePaperAuthors(authors?: ZoteroPaperLike["authors"]) {
  if (!authors) return [];
  if (Array.isArray(authors) && typeof authors[0] === "string") {
    return (authors as string[]).map((name) => safeCleanValue(name, "", 160)).filter(Boolean);
  }
  return (authors as Array<{ author?: { name?: string | null } | null }>)
    .map((item) => safeCleanValue(item.author?.name, "", 160))
    .filter(Boolean);
}

function splitTags(value?: string | null) {
  return safeCleanValue(value, "", 500)
    .split(/[;；,，、\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 12);
}

export function normalizeZoteroDoi(value?: string | null) {
  return normalizeDoi(value);
}

function normalizeDoi(value?: string | null) {
  return safeCleanValue(value, "", 180)
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi\s*[:：]\s*/i, "")
    .trim();
}

async function fetchWithTimeout(url: string, init?: RequestInit) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

function zoteroHeaders(apiKey = "", json = false, local = false) {
  return {
    ...(json ? { "content-type": "application/json" } : {}),
    "Zotero-API-Version": "3",
    ...(apiKey ? { "Zotero-API-Key": apiKey } : {}),
    ...(local ? { "Zotero-Allowed-Request": "true" } : {}),
  };
}

function filterBibliographicItems(items: ZoteroLibraryItem[]) {
  return (Array.isArray(items) ? items : []).filter((item) => {
    const type = safeCleanValue(item?.data?.itemType, "", 80);
    const title = safeCleanValue(item?.data?.title, "", 500);
    return Boolean(item?.key && title && !/^(attachment|note|annotation)$/i.test(type));
  });
}

function extractCreatedItemKey(text: string) {
  const payload = parseMaybeJson(text) as { success?: Record<string, string> } | string;
  return typeof payload === "object" && payload?.success ? Object.values(payload.success)[0] : undefined;
}

function parseMaybeJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
