const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "output", "demo-video");
const videoDir = path.join(outDir, "raw-v4");
const baseUrl = process.env.WORKBENCH_URL || "http://127.0.0.1:3000";

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function scenes() {
  return [
    {
      path: "/",
      title: "首页：从上传整理开始",
      steps: [
        {
          selector: "text=上传并整理",
          label: "点击“上传并整理”",
          subtitle: "操作：点击上传并整理。作用：把 PDF 交给系统识别，而不是先让用户建文件夹。",
          detail: "上传后会自动保存文件、提取正文、识别题名作者年份期刊。",
        },
        {
          selector: "text=处理待确认项",
          label: "再看待确认项",
          subtitle: "操作：进入待确认项。作用：只处理系统没把握的字段，避免低质量信息进入正式库。",
          detail: "缺期刊、年份、摘要时，先看系统建议，再确认或修改。",
        },
      ],
    },
    {
      path: "/library",
      title: "文献库：像处理队列一样使用",
      before: async (page) => page.evaluate(() => window.scrollTo({ top: 220, behavior: "instant" })),
      steps: [
        {
          selector: "text=上传 PDF",
          label: "批量上传入口",
          subtitle: "操作：这里可以上传多个 PDF 或 ZIP。作用：批量导入后统一进入识别和复核流程。",
          detail: "选中文件后页面应该显示文件名、大小和处理进度。",
        },
        {
          selector: "text=最近文献",
          label: "看最近识别结果",
          subtitle: "操作：上传后先看最近识别结果。作用：快速判断标题、作者和期刊是否靠谱。",
          detail: "文献库不是文件堆，而是可读、待复核、需 OCR 的处理队列。",
        },
      ],
    },
    {
      path: "paper",
      title: "详情页：只按三步整理",
      before: async (page) => scrollToText(page, "当前任务"),
      steps: [
        {
          selector: "text=当前任务",
          label: "先看当前任务",
          subtitle: "操作：先看系统给出的当前任务。作用：用户知道现在该确认信息、补证据还是去阅读。",
          detail: "这比把所有功能同时摊开更容易上手。",
        },
        {
          selector: "text=去审核判断",
          label: "进入审核判断",
          subtitle: "操作：点击审核判断。作用：把 AI 候选分成可采用、需补证据和不适用。",
          detail: "确认前不会进入正式矩阵，减少垃圾信息污染。",
        },
      ],
    },
    {
      path: "paper#key-info-review",
      title: "AI 精读：不要贴原文，要给判断",
      before: async (page) => page.evaluate(() => window.scrollTo({ top: 760, behavior: "instant" })),
      steps: [
        {
          selector: "text=AI 简洁判断",
          label: "先看 AI 判断",
          subtitle: "操作：先看 AI 简洁判断。作用：快速知道这篇文献在研究问题、方法、结论上说了什么。",
          detail: "这里应该是学术判断，不是原文复制。",
        },
        {
          selector: "text=打开原文核对",
          label: "再回原文核对",
          subtitle: "操作：点打开原文核对。作用：任何可写入综述的判断都要能回到原文证据。",
          detail: "正式写作前核对语境、页码和引用格式。",
        },
      ],
    },
    {
      path: "reader",
      title: "阅读页：选一句，沉淀一条材料",
      steps: [
        {
          selector: "text=PDF 原文",
          label: "PDF 核对页码",
          subtitle: "操作：左侧看 PDF 原文。作用：保留页码、版式和上下文，避免引用时找不到来源。",
          detail: "PDF 用于核对正式出处，可读文本用于选句和检索。",
        },
        {
          selector: "text=可摘录",
          label: "选一句作为证据",
          subtitle: "操作：在可读文本里选一句关键句。作用：把可证明观点的话保存为摘录或候选证据。",
          detail: "摘录、翻译、改写和本地搜索都围绕这句话展开。",
        },
      ],
    },
    {
      path: "/evidence",
      title: "证据链：观点必须有来源",
      steps: [
        {
          selector: "text=这个页面做什么",
          label: "先理解证据链用途",
          subtitle: "操作：先看页面说明。作用：它把观点、原文句、来源文献和适用位置放在一起。",
          detail: "证据链不是收藏夹，而是论文综述的证据底座。",
        },
        {
          selector: "text=生成推荐证据",
          label: "生成候选证据",
          subtitle: "操作：生成推荐证据。作用：AI 从已解析文本和摘录中找候选，但确认权在用户。",
          detail: "候选证据不能自动变成正式观点，必须复核。",
        },
      ],
    },
    {
      path: "/knowledge",
      title: "知识网络：从标签升级成结构",
      steps: [
        {
          selector: "text=用户路径",
          label: "按路径建设知识网络",
          subtitle: "操作：按用户路径走。作用：先确认节点，再补文献和证据，最后生成综述素材。",
          detail: "不要直接堆节点；没有证据的节点只能作为线索。",
        },
        {
          selector: "text=看网络关系",
          label: "查看节点关系",
          subtitle: "操作：看网络关系。作用：把主题、理论、方法、变量和空白之间的关系显示出来。",
          detail: "节点背后应该能看到支撑文献、证据句和可写段落。",
        },
      ],
    },
    {
      path: "/review",
      title: "综述素材：生成可复核材料",
      steps: [
        {
          selector: "text=按这 3 步用",
          label: "先看使用步骤",
          subtitle: "操作：按三步使用综述素材。作用：先确认信息，再保存证据，最后进入知识网络。",
          detail: "没有原文证据的结论只算候选，不应该直接写进论文。",
        },
        {
          selector: "text=开始生成矩阵",
          label: "生成文献矩阵",
          subtitle: "操作：开始生成矩阵。作用：把每篇文献变成研究主题、方法、理论、结论和不足的对比卡。",
          detail: "这里输出的是可修改材料，不是不可核查的整篇论文。",
        },
      ],
    },
    {
      path: "/settings",
      title: "设置与导出：把成果带走",
      before: async (page) => page.evaluate(() => window.scrollTo({ top: 520, behavior: "instant" })),
      steps: [
        {
          selector: "text=OCR 运行状态",
          label: "检查 OCR 能力",
          subtitle: "操作：查看 OCR 运行状态。作用：扫描版 PDF 能否识别，取决于这里的工具状态。",
          detail: "如果 OCR 不可用，扫描版文献只能先预览，不能稳定提取全文。",
        },
        {
          selector: "text=数据导出",
          label: "导出成果",
          subtitle: "操作：从数据导出带走成果。作用：把矩阵、证据链、摘录和参考文献带到 Word 或 Zotero。",
          detail: "GB/T 7714、APA、BibTeX、RIS 和 Word 兼容文本集中管理。",
        },
      ],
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
  page.setDefaultTimeout(6000);

  const script = scenes();
  writeSrt(script);

  for (let index = 0; index < script.length; index += 1) {
    const scene = script[index];
    await page.goto(resolvePath(scene.path, paperId), { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(900);
    if (scene.before) await scene.before(page).catch(() => undefined);
    await setSceneHeader(page, scene, index + 1, script.length);
    for (const step of scene.steps) {
      await focusAndZoom(page, step);
      await page.waitForTimeout(5200);
    }
  }

  await page.waitForTimeout(800);
  await context.close();
  await browser.close();

  const videos = fs
    .readdirSync(videoDir)
    .filter((file) => file.endsWith(".webm"))
    .map((file) => path.join(videoDir, file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!videos.length) throw new Error("No Playwright video was generated.");
  const stable = path.join(outDir, "literature-workbench-demo-v4-raw.webm");
  fs.copyFileSync(videos[0], stable);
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

function writeSrt(script) {
  let cursor = 0;
  const blocks = [];
  let count = 1;
  for (const scene of script) {
    for (const step of scene.steps) {
      const start = srtTime(cursor);
      cursor += 5.2;
      const end = srtTime(cursor);
      blocks.push(`${count}\n${start} --> ${end}\n${step.subtitle}\n`);
      count += 1;
    }
  }
  fs.writeFileSync(path.join(outDir, "literature-workbench-demo-v4.srt"), blocks.join("\n"), "utf8");
}

function srtTime(seconds) {
  const total = Math.floor(seconds);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},000`;
}

async function setSceneHeader(page, scene, index, total) {
  await page.evaluate(
    ({ title, index, total }) => {
      removeV4();
      const style = document.createElement("style");
      style.id = "lw-v4-style";
      style.textContent = `
        .lw-v4-header,.lw-v4-subtitle,.lw-v4-box,.lw-v4-label,.lw-v4-zoom {
          font-family: "Microsoft YaHei", "PingFang SC", Arial, sans-serif;
        }
        .lw-v4-header {
          position: fixed;
          top: 18px;
          right: 24px;
          z-index: 2147483600;
          width: 430px;
          padding: 15px 18px;
          border: 2px solid #dc2626;
          border-radius: 12px;
          background: rgba(255,255,255,.97);
          box-shadow: 0 18px 42px rgba(15,23,42,.18);
          color: #111827;
        }
        .lw-v4-kicker {
          display:inline-flex;
          padding:3px 10px;
          border-radius:999px;
          background:#fee2e2;
          color:#b91c1c;
          font-size:13px;
          font-weight:900;
          margin-bottom:8px;
        }
        .lw-v4-title {
          font-size:24px;
          line-height:1.25;
          font-weight:900;
        }
        .lw-v4-subtitle {
          position: fixed;
          left: 50%;
          bottom: 22px;
          transform: translateX(-50%);
          z-index: 2147483602;
          width: min(1200px, calc(100vw - 70px));
          padding: 13px 22px;
          border-radius: 12px;
          background: rgba(15,23,42,.94);
          color: white;
          font-size: 23px;
          line-height: 1.45;
          font-weight: 900;
          text-align: center;
          box-shadow: 0 18px 40px rgba(0,0,0,.24);
        }
        .lw-v4-box {
          position: fixed;
          z-index: 2147483597;
          border: 5px solid #dc2626;
          border-radius: 10px;
          box-shadow: 0 0 0 9999px rgba(15,23,42,.15), 0 0 0 9px rgba(220,38,38,.18);
          pointer-events: none;
        }
        .lw-v4-label {
          position: fixed;
          z-index: 2147483598;
          max-width: 430px;
          padding: 10px 14px;
          border-radius: 10px;
          background: #dc2626;
          color: white;
          box-shadow: 0 14px 30px rgba(220,38,38,.30);
          pointer-events: none;
        }
        .lw-v4-label strong {
          display:block;
          font-size:20px;
          line-height:1.22;
          margin-bottom:4px;
        }
        .lw-v4-label span {
          display:block;
          font-size:15px;
          line-height:1.45;
        }
        .lw-v4-zoom {
          position: fixed;
          left: 50%;
          top: 50%;
          transform: translate(-50%, -50%) scale(.94);
          z-index: 2147483601;
          max-width: 760px;
          max-height: 390px;
          padding: 12px;
          border-radius: 14px;
          border: 4px solid #dc2626;
          background: white;
          box-shadow: 0 24px 70px rgba(0,0,0,.35);
          animation: lwZoomIn .35s ease-out forwards;
        }
        .lw-v4-zoom-title {
          color:#b91c1c;
          font-size:18px;
          font-weight:900;
          margin-bottom:8px;
        }
        .lw-v4-zoom img {
          display:block;
          max-width: 720px;
          max-height: 320px;
          width: auto;
          height: auto;
          object-fit: contain;
          image-rendering: auto;
        }
        @keyframes lwZoomIn {
          from { opacity: .2; transform: translate(-50%, -50%) scale(.82); }
          to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
        }
      `;
      document.body.appendChild(style);

      const header = document.createElement("div");
      header.className = "lw-v4-header";
      header.innerHTML = `<div class="lw-v4-kicker">镜头 ${index}/${total}</div><div class="lw-v4-title">${escapeHtml(title)}</div>`;
      document.body.appendChild(header);

      const subtitle = document.createElement("div");
      subtitle.className = "lw-v4-subtitle";
      subtitle.textContent = "准备展示本步骤。";
      document.body.appendChild(subtitle);

      function removeV4() {
        document.querySelectorAll("#lw-v4-style,.lw-v4-header,.lw-v4-subtitle,.lw-v4-box,.lw-v4-label,.lw-v4-zoom").forEach((node) => node.remove());
      }
      function escapeHtml(value) {
        return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      }
    },
    { title: scene.title, index, total },
  );
}

async function focusAndZoom(page, step) {
  const locator = page.locator(step.selector).first();
  await locator.scrollIntoViewIfNeeded().catch(() => undefined);
  await page.waitForTimeout(300);
  const rect = await locator.boundingBox().catch(() => null);
  if (!rect || rect.width < 3 || rect.height < 3) {
    await setSubtitleOnly(page, step);
    await page.waitForTimeout(1400);
    return;
  }

  await drawFocus(page, rect, step);
  await page.waitForTimeout(1300);

  const clip = inflateClip(rect, 24, { width: 1600, height: 950 });
  const buffer = await page.screenshot({ clip }).catch(() => null);
  if (buffer) {
    await injectZoom(page, buffer.toString("base64"), step.label);
  }
}

function inflateClip(rect, pad, viewport) {
  const x = Math.max(0, Math.floor(rect.x - pad));
  const y = Math.max(0, Math.floor(rect.y - pad));
  const width = Math.min(viewport.width - x, Math.ceil(rect.width + pad * 2));
  const height = Math.min(viewport.height - y, Math.ceil(rect.height + pad * 2));
  return { x, y, width, height };
}

async function setSubtitleOnly(page, step) {
  await page.evaluate((step) => {
    const subtitle = document.querySelector(".lw-v4-subtitle");
    if (subtitle) subtitle.textContent = step.subtitle;
  }, step);
}

async function drawFocus(page, rect, step) {
  await page.evaluate(
    ({ rect, step }) => {
      document.querySelectorAll(".lw-v4-box,.lw-v4-label,.lw-v4-zoom").forEach((node) => node.remove());
      const subtitle = document.querySelector(".lw-v4-subtitle");
      if (subtitle) subtitle.textContent = step.subtitle;

      const pad = 9;
      const x = Math.max(8, rect.x - pad);
      const y = Math.max(8, rect.y - pad);
      const w = Math.min(window.innerWidth - x - 12, rect.width + pad * 2);
      const h = Math.min(window.innerHeight - y - 12, rect.height + pad * 2);

      const box = document.createElement("div");
      box.className = "lw-v4-box";
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
      document.body.appendChild(box);

      const label = document.createElement("div");
      label.className = "lw-v4-label";
      label.innerHTML = `<strong>${escapeHtml(step.label)}</strong><span>${escapeHtml(step.detail)}</span>`;
      const preferRight = x + w < window.innerWidth * 0.56;
      const lx = preferRight ? Math.min(window.innerWidth - 470, x + w + 18) : Math.max(24, x - 448);
      const ly = Math.min(window.innerHeight - 190, Math.max(92, y + h / 2 - 58));
      label.style.left = `${lx}px`;
      label.style.top = `${ly}px`;
      document.body.appendChild(label);

      function escapeHtml(value) {
        return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      }
    },
    { rect, step },
  );
}

async function injectZoom(page, base64, title) {
  await page.evaluate(
    ({ base64, title }) => {
      document.querySelectorAll(".lw-v4-zoom").forEach((node) => node.remove());
      const zoom = document.createElement("div");
      zoom.className = "lw-v4-zoom";
      zoom.innerHTML = `<div class="lw-v4-zoom-title">放大查看：${escapeHtml(title)}</div><img alt="zoom" src="data:image/png;base64,${base64}" />`;
      document.body.appendChild(zoom);
      function escapeHtml(value) {
        return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      }
    },
    { base64, title },
  );
}

async function scrollToText(page, text) {
  await page.evaluate((value) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.textContent && node.textContent.includes(value)) {
        node.parentElement?.scrollIntoView({ block: "center", behavior: "instant" });
        break;
      }
    }
  }, text);
  await page.waitForTimeout(500);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
