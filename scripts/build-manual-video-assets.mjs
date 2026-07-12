import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const outDir = path.join(root, "docs", "manual-video");
const rawDir = path.join(outDir, "raw");
const slideDir = path.join(outDir, "slides");
mkdirSync(rawDir, { recursive: true });
mkdirSync(slideDir, { recursive: true });

const browserCandidates = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];
const browser = browserCandidates.find((item) => existsSync(item));
if (!browser) throw new Error("未找到 Chrome/Edge，无法生成视频截图。");

const paperId = "cmpqwkng203ygud6o7h3a42jj";
const pageSlides = [
  { id: "01", url: "http://localhost:3000/", title: "01 工作台", caption: "先看下一步任务：上传、确认、阅读、综述都从这里进入。" },
  { id: "02", url: "http://localhost:3000/library", title: "02 上传与确认", caption: "支持 PDF/ZIP 批量上传。上传后系统会自动保存、解析，并列出需要你确认的字段。" },
  { id: "03", url: `http://localhost:3000/papers/${paperId}`, title: "03 文献详情", caption: "在详情页按三步整理：确认信息、保存证据、加入知识树。" },
  { id: "04", url: `http://localhost:3000/reader?paperId=${paperId}`, title: "04 阅读与摘录", caption: "切到可读文本，选中一句话，就能存证据、加入证据链、点亮知识树。" },
  { id: "05", url: "http://localhost:3000/evidence", title: "05 观点证据链", caption: "证据链把观点、原文句、来源文献和适用位置连在一起，并生成可编辑综述段落。" },
  { id: "06", url: "http://localhost:3000/knowledge", title: "06 知识树", caption: "知识树把主题、理论、方法和证据组成网络，可按关联优先、高频证据、全部节点切换。" },
  { id: "07", url: "http://localhost:3000/review", title: "07 综述工作台", caption: "生成矩阵后，会自动组装综述草稿，把矩阵、证据链和知识树合在一起。" },
  { id: "08", url: "http://localhost:3000/settings", title: "08 设置与导出", caption: "在设置里管理 AI、术语表、引用格式、OCR 预留和导出入口。" },
];

const allSlides = [
  {
    id: "00",
    title: "文献工作台：从上传到综述草稿",
    caption: "这段视频会演示上传确认、阅读摘录、证据链、知识树、文献矩阵、综述草稿和设置导出。",
    kind: "cover",
  },
  ...pageSlides.map((item) => ({ ...item, kind: "page" })),
  {
    id: "09",
    title: "检查时建议这样走一遍",
    caption: "上传一篇 PDF，进入阅读页保存证据，在证据链查看可编辑段落，最后到综述工作台生成矩阵和草稿。",
    kind: "ending",
  },
];

function screenshot(url, out, width = 1280, height = 720) {
  execFileSync(browser, [
    "--headless",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    "--virtual-time-budget=2200",
    `--window-size=${width},${height}`,
    `--screenshot=${out}`,
    url,
  ], { stdio: "pipe" });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderSlideHtml(slide, rawPath) {
  if (slide.kind === "cover") {
    return `<!doctype html><html><head><meta charset="utf-8">${baseStyle()}</head><body><main class="cover"><div class="eyebrow">AI 语音操作手册</div><h1>${escapeHtml(slide.title)}</h1><p>${escapeHtml(slide.caption)}</p><div class="steps"><span>上传</span><span>阅读</span><span>证据链</span><span>知识树</span><span>综述</span></div></main></body></html>`;
  }
  if (slide.kind === "ending") {
    return `<!doctype html><html><head><meta charset="utf-8">${baseStyle()}</head><body><main class="ending"><h1>${escapeHtml(slide.title)}</h1><div class="grid"><div><b>1.</b> 上传 PDF，检查题名、作者、期刊和摘要。</div><div><b>2.</b> 阅读页选中一句话，保存为证据。</div><div><b>3.</b> 证据链生成可编辑综述段落。</div><div><b>4.</b> 综述工作台生成矩阵和草稿。</div></div><p>${escapeHtml(slide.caption)}</p></main></body></html>`;
  }
  const image = readFileSync(rawPath).toString("base64");
  return `<!doctype html><html><head><meta charset="utf-8">${baseStyle()}</head><body><main class="frame"><div class="top"><div><div class="brand">Literature Workbench 文献工作台</div><h1>${escapeHtml(slide.title)}</h1></div><div class="tag">操作手册</div></div><img class="shot" src="data:image/png;base64,${image}" alt=""><div class="caption">${escapeHtml(slide.caption)}</div></main></body></html>`;
}

function baseStyle() {
  return `<style>
*{box-sizing:border-box}body{margin:0;width:1280px;height:720px;background:#f7f7f4;font-family:"Microsoft YaHei","Segoe UI",Arial,sans-serif;color:#18212f;overflow:hidden}
.frame{position:relative;width:1280px;height:720px;padding:30px;background:linear-gradient(180deg,#f7f7f4,#eef4ef)}
.top{position:absolute;left:34px;right:34px;top:24px;height:56px;display:flex;align-items:center;justify-content:space-between;gap:24px}.top h1{margin:0;font-size:30px;font-weight:800}.brand{font-size:16px;font-weight:700;color:#0f766e}.tag{border-radius:999px;background:#0f766e;color:white;font-weight:700;font-size:14px;padding:8px 12px}
.shot{position:absolute;left:34px;top:94px;width:1212px;height:568px;border:1px solid #d9ded7;border-radius:12px;object-fit:cover;object-position:top left;box-shadow:0 24px 70px rgba(24,33,47,.16)}
.caption{position:absolute;left:58px;right:58px;bottom:28px;border:1px solid #bfe8d8;background:rgba(240,251,246,.94);border-radius:10px;padding:14px 18px;font-size:22px;line-height:1.55;color:#243447;box-shadow:0 12px 34px rgba(15,118,110,.13)}
.cover{height:720px;display:flex;flex-direction:column;justify-content:center;padding:70px 90px;background:linear-gradient(135deg,#f7f7f4,#e4f5ef)}.cover .eyebrow{font-size:20px;color:#0f766e;font-weight:800}.cover h1{font-size:58px;line-height:1.18;font-weight:900;margin:16px 0 0;max-width:920px}.cover p{font-size:25px;line-height:1.6;color:#475467;margin:28px 0 0;max-width:900px}.steps{display:flex;gap:14px;margin-top:40px}.steps span{border:1px solid #bfe8d8;background:white;border-radius:12px;padding:16px 18px;font-size:20px;font-weight:700;color:#0f766e}
.ending{height:720px;padding:70px 90px;background:linear-gradient(135deg,#f7f7f4,#e9f7f2)}.ending h1{font-size:52px;margin:0 0 26px}.ending .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:18px}.ending .grid div{border:1px solid #bfe8d8;background:white;border-radius:12px;padding:22px;font-size:24px;line-height:1.5}.ending b{color:#0f766e}.ending p{margin-top:34px;font-size:24px;color:#475467;line-height:1.6}
</style>`;
}

const rendered = [];
for (const slide of allSlides) {
  let rawPath = "";
  if (slide.kind === "page") {
    rawPath = path.join(rawDir, `raw_${slide.id}.png`);
    screenshot(slide.url, rawPath, 1280, 720);
  }
  const htmlPath = path.join(slideDir, `slide_${slide.id}.html`);
  const pngPath = path.join(slideDir, `slide_${slide.id}.png`);
  writeFileSync(htmlPath, renderSlideHtml(slide, rawPath), "utf8");
  screenshot(pathToFileURL(htmlPath).href, pngPath, 1280, 720);
  rendered.push({ ...slide, htmlPath, pngPath });
}

writeFileSync(path.join(outDir, "slides.json"), JSON.stringify(rendered, null, 2), "utf8");
console.log(JSON.stringify({ outDir, slides: rendered.length }, null, 2));
