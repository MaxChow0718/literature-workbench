const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "output", "demo-video");
const videoDir = path.join(outDir, "raw");
const baseUrl = process.env.WORKBENCH_URL || "http://127.0.0.1:3000";

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readNarrationSegments() {
  return [
    {
      title: "文献工作台：从 PDF 到综述素材",
      caption: "核心路径：上传整理 → 阅读证据 → AI 精读 → 知识网络 → 综述输出",
      path: "/",
      seconds: 18,
      action: async (page) => {
        await safeClick(page, "text=上传文献");
        await page.waitForTimeout(1200);
      },
    },
    {
      title: "第一步：上传后自动整理",
      caption: "系统先保存 PDF、提取文本、识别题名作者期刊，再把不确定字段留给用户确认。",
      path: "/",
      seconds: 22,
      action: async (page) => {
        await safeClick(page, "text=上传与确认");
        await page.waitForTimeout(800);
        await scrollBy(page, 520);
      },
    },
    {
      title: "文献库：不是文件堆，而是处理队列",
      caption: "每篇文献显示解析状态、OCR 风险、待复核字段、阅读入口和删除入口。",
      path: "/library",
      seconds: 24,
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 760);
        await page.waitForTimeout(800);
        await scrollBy(page, -420);
      },
    },
    {
      title: "详情页：三步整理一篇文章",
      caption: "先确认基础信息，再保存原文证据，最后把可靠判断写入知识网络和矩阵。",
      path: "paper",
      seconds: 28,
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollToText(page, "三步整理");
        await page.waitForTimeout(1200);
      },
    },
    {
      title: "AI 精读卡片：判断与证据分开",
      caption: "AI 给中文学术判断；原文证据只用于核对，不再把原文句子当答案。",
      path: "paper#key-info-review",
      seconds: 34,
      action: async (page) => {
        await page.waitForTimeout(1200);
        await scrollBy(page, 720);
        await page.waitForTimeout(1200);
        await scrollBy(page, 680);
      },
    },
    {
      title: "阅读页：PDF 与可读文本并排",
      caption: "读原文，选关键句，保存摘录、翻译、改写或在本地文献库中搜索。",
      path: "reader",
      seconds: 30,
      action: async (page) => {
        await page.waitForTimeout(1200);
        await safeClick(page, "text=显示工具栏");
        await page.waitForTimeout(1000);
        await scrollBy(page, 620);
      },
    },
    {
      title: "证据链：观点必须回到原文",
      caption: "把摘录转成观点—原文语句—解释—来源文献—适用位置，后续写作可追溯。",
      path: "/evidence",
      seconds: 25,
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 680);
      },
    },
    {
      title: "知识网络：从标签升级为研究结构",
      caption: "节点按主题、理论、方法、变量、观点、空白区分，并显示支撑文献和证据强度。",
      path: "/knowledge",
      seconds: 32,
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 760);
        await page.waitForTimeout(1000);
        await scrollBy(page, 720);
      },
    },
    {
      title: "综述素材：只生成可复核材料",
      caption: "可写段落、单篇证据卡、候选方向、知识节点和研究空白被分开管理。",
      path: "/review",
      seconds: 34,
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 780);
        await page.waitForTimeout(1000);
        await scrollBy(page, 760);
      },
    },
    {
      title: "设置：AI、OCR、引用和导出",
      caption: "可配置模型、OCR、术语表、GB/T 7714、APA、BibTeX、RIS 和 Word 兼容导出。",
      path: "/settings",
      seconds: 24,
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 620);
      },
    },
    {
      title: "适合开题、综述、论文引言和研究设计",
      caption: "它不替代学术判断，而是让阅读更快、证据更稳、知识网络更清楚。",
      path: "/",
      seconds: 18,
      action: async (page) => {
        await page.waitForTimeout(1000);
      },
    },
  ];
}

async function main() {
  ensureDir(outDir);
  ensureDir(videoDir);

  const paperId = await discoverPaperId();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1600, height: 950 },
    recordVideo: { dir: videoDir, size: { width: 1600, height: 950 } },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);

  const segments = readNarrationSegments();
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const target = resolvePath(segment.path, paperId);
    await page.goto(target, { waitUntil: "networkidle" }).catch(() => page.goto(target, { waitUntil: "domcontentloaded" }));
    await injectOverlay(page, { title: segment.title, caption: segment.caption }, index + 1, segments.length);
    await segment.action(page).catch(() => undefined);
    await page.waitForTimeout(Math.max(0, segment.seconds * 1000 - 3000));
  }

  await page.waitForTimeout(1200);
  await context.close();
  await browser.close();

  const videos = fs
    .readdirSync(videoDir)
    .filter((file) => file.endsWith(".webm"))
    .map((file) => path.join(videoDir, file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!videos.length) throw new Error("No Playwright video was generated.");
  const latest = videos[0];
  const stable = path.join(outDir, "literature-workbench-demo-raw.webm");
  fs.copyFileSync(latest, stable);
  console.log(stable);
}

async function discoverPaperId() {
  try {
    const response = await fetch(`${baseUrl}/api/papers`);
    const data = await response.json();
    const papers = Array.isArray(data.papers) ? data.papers : Array.isArray(data) ? data : [];
    return papers[0]?.id || "";
  } catch {
    return "";
  }
}

function resolvePath(route, paperId) {
  if (route === "paper") return paperId ? `${baseUrl}/papers/${paperId}` : `${baseUrl}/library`;
  if (route === "paper#key-info-review") return paperId ? `${baseUrl}/papers/${paperId}#key-info-review` : `${baseUrl}/library`;
  if (route === "reader") return paperId ? `${baseUrl}/reader?paperId=${paperId}` : `${baseUrl}/reader`;
  return `${baseUrl}${route}`;
}

async function injectOverlay(page, segment, index, total) {
  await page.evaluate(
    ({ segment, index, total }) => {
      const existing = document.getElementById("lw-demo-overlay");
      if (existing) existing.remove();
      const root = document.createElement("div");
      root.id = "lw-demo-overlay";
      root.innerHTML = `
        <div class="lw-demo-badge">演示 ${index}/${total}</div>
        <div class="lw-demo-title">${escapeHtml(segment.title)}</div>
        <div class="lw-demo-caption">${escapeHtml(segment.caption)}</div>
      `;
      const style = document.createElement("style");
      style.textContent = `
        #lw-demo-overlay {
          position: fixed;
          right: 28px;
          bottom: 28px;
          z-index: 2147483647;
          width: min(560px, calc(100vw - 56px));
          padding: 20px 22px;
          border-radius: 12px;
          border: 1px solid rgba(15, 118, 110, 0.28);
          background: rgba(255, 255, 255, 0.94);
          box-shadow: 0 18px 50px rgba(15, 23, 42, 0.18);
          color: #18212f;
          font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
          backdrop-filter: blur(8px);
        }
        #lw-demo-overlay .lw-demo-badge {
          display: inline-flex;
          padding: 4px 10px;
          border-radius: 999px;
          background: #e6f6f1;
          color: #0f766e;
          font-size: 14px;
          font-weight: 700;
          margin-bottom: 10px;
        }
        #lw-demo-overlay .lw-demo-title {
          font-size: 28px;
          line-height: 1.28;
          font-weight: 800;
          letter-spacing: 0;
        }
        #lw-demo-overlay .lw-demo-caption {
          margin-top: 8px;
          font-size: 18px;
          line-height: 1.65;
          color: #475467;
        }
      `;
      root.appendChild(style);
      document.body.appendChild(root);

      function escapeHtml(value) {
        return String(value || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }
    },
    { segment, index, total },
  );
}

async function safeClick(page, selector) {
  const locator = page.locator(selector).first();
  if ((await locator.count()) > 0) await locator.click().catch(() => undefined);
}

async function scrollBy(page, y) {
  await page.evaluate((amount) => window.scrollBy({ top: amount, behavior: "smooth" }), y);
  await page.waitForTimeout(1200);
}

async function scrollToText(page, text) {
  await page.evaluate((needle) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.textContent && node.textContent.includes(needle)) {
        node.parentElement?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
  }, text);
  await page.waitForTimeout(1200);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
