import { safeCleanValue } from "@/lib/text-quality";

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
      ? "可以从文献详情或设置页把题录写入 Zotero。写入前仍建议先补齐作者、年份、期刊和 DOI。"
      : local.ok
        ? "已检测到 Zotero Desktop。本地读取可用；若要写入 Zotero，请配置 ZOTERO_API_KEY 和 ZOTERO_USER_ID。"
        : "还没有检测到 Zotero。你仍可导出 BibTeX/RIS；需要同步时再打开 Zotero Desktop 或配置 Web API。",
  };
}

export async function pushZoteroItem(item: Record<string, unknown>) {
  const config = zoteroWebConfig();
  if (!config.configured) {
    return {
      ok: false,
      configured: false,
      item,
      message: "未配置 Zotero Web API。已生成 Zotero 题录预览；配置 ZOTERO_API_KEY 和 ZOTERO_USER_ID 后可直接写入。",
    };
  }
  const response = await fetch(`${config.baseUrl}/${config.libraryType}/${config.libraryId}/items`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "Zotero-API-Key": config.apiKey,
    },
    body: JSON.stringify([item]),
  });
  const text = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      configured: true,
      status: response.status,
      item,
      message: `Zotero 写入失败：${text.slice(0, 300) || response.statusText}`,
    };
  }
  return {
    ok: true,
    configured: true,
    status: response.status,
    response: parseMaybeJson(text),
    item,
    message: "题录已提交到 Zotero Web API。请在 Zotero 中核对是否需要合并重复项或移动到指定 collection。",
  };
}

async function checkZoteroLocal(localUrl: string): Promise<ZoteroStatus["local"]> {
  const endpoints = [`${localUrl}/users/0/items?limit=1`, `${localUrl}/items?limit=1`];
  for (const endpoint of endpoints) {
    try {
      const response = await fetchWithTimeout(endpoint, {
        headers: { "Zotero-Allowed-Request": "true" },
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
      message: response.ok ? "Zotero Web API 可用，可以写入题录。" : `Zotero Web API 检测失败：${response.status}`,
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

function parseMaybeJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
