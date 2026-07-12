const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "output", "demo-video");
const videoDir = path.join(outDir, "raw-v3");
const baseUrl = process.env.WORKBENCH_URL || "http://127.0.0.1:3000";

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function scenes() {
  return [
    {
      path: "/",
      title: "1. 首页只做一件事：开始整理",
      subtitle: "操作：点击“上传并整理”。作用：把 PDF 交给系统识别，而不是先让用户建文件夹。",
      seconds: 18,
      steps: [{ selector: "text=上传并整理", label: "点击这里开始", detail: "上传 PDF/ZIP 后，后台会自动保存、提取文本、识别元数据。" }],
    },
    {
      path: "/",
      title: "2. 待确认项：别让用户从零填写",
      subtitle: "操作：进入“处理待确认项”。作用：AI/联网元数据先给建议，用户只负责确认或修改。",
      seconds: 22,
      steps: [
        { selector: "text=处理待确认项", label: "缺信息先从这里处理", detail: "期刊、年份、摘要缺失时，先看系统建议；确认后再进入矩阵。" },
        { selector: "text=总体进度", label: "这里看全库处理进度", detail: "让用户知道还有多少文献需要补信息、补证据或 OCR。" },
      ],
    },
    {
      path: "/library",
      title: "3. 文献库是处理队列",
      subtitle: "操作：先看状态标签，再点阅读或删除。作用：批量上传后知道哪篇能读、哪篇要修。",
      seconds: 24,
      steps: [
        { selector: "text=文献列表", label: "所有文献在这里排队", detail: "不是文件堆，而是按识别状态、OCR 风险和待复核项组织。" },
        { selector: "text=阅读", label: "能读就直接打开", detail: "阅读入口应该明显，用户不用进详情页才能开始。" },
        { selector: "text=删除", label: "识别错就删除", detail: "乱码或错误上传的文献要能立刻清理。" },
      ],
      before: async (page) => {
        await page.waitForTimeout(600);
        await page.evaluate(() => window.scrollTo({ top: 360, behavior: "instant" }));
      },
    },
    {
      path: "paper",
      title: "4. 详情页按三步整理",
      subtitle: "操作：先确认基础信息，再补证据，再入知识网络。作用：用户永远知道下一步。",
      seconds: 26,
      steps: [
        { selector: "text=三步整理", label: "按这三步走", detail: "题名、作者、期刊、年份先确认，否则引用和矩阵都会错。" },
        { selector: "text=生成建议", label: "缺字段先生成建议", detail: "AI 或元数据先给候选答案，不让用户凭空填写。" },
        { selector: "text=保存确认", label: "确认后才写入正式库", detail: "低置信度内容不能直接进入正式矩阵。" },
      ],
      before: async (page) => {
        await scrollToText(page, "三步整理");
      },
    },
    {
      path: "paper#key-info-review",
      title: "5. AI 精读：判断、解释、证据分开",
      subtitle: "操作：看 AI 判断，再打开原文核对。作用：避免 AI 只贴一句原文就当总结。",
      seconds: 32,
      steps: [
        { selector: "text=AI 简洁判断", label: "先看 AI 概括", detail: "这里应该是学术判断，不是原文截图。" },
        { selector: "text=查看详细解释", label: "需要时再展开细节", detail: "先给简洁判断，避免页面被长文淹没。" },
        { selector: "text=打开原文核对", label: "任何结论都能回原文", detail: "正式写作前必须核对语境、页码和证据强度。" },
      ],
      before: async (page) => {
        await page.waitForTimeout(700);
        await page.evaluate(() => window.scrollTo({ top: 760, behavior: "instant" }));
      },
    },
    {
      path: "reader",
      title: "6. 阅读页：选一句，沉淀一条材料",
      subtitle: "操作：看 PDF 页码，在可读文本里选句。作用：摘录、翻译、改写和来源不断开。",
      seconds: 30,
      steps: [
        { selector: "text=PDF 原文", label: "这里核对版式和页码", detail: "PDF 保留正式引用所需的页码和上下文。" },
        { selector: "text=可读文本", label: "这里用于选择和搜索", detail: "可读文本负责检索、复制、摘录和本地相似句搜索。" },
        { selector: "text=选句工作台", label: "选句后看右侧", detail: "保存摘录、翻译、改写、本地搜都在这里。" },
      ],
    },
    {
      path: "/evidence",
      title: "7. 证据链：观点必须有来源",
      subtitle: "操作：把摘录转成候选证据。作用：以后写综述时知道每句话从哪来。",
      seconds: 28,
      steps: [
        { selector: "text=观点", label: "先看要表达的观点", detail: "观点不是随便写，必须有文献支撑。" },
        { selector: "text=原文证据", label: "再看原文句子", detail: "证据链保留原文、解释、来源和适用位置。" },
        { selector: "text=整理这一组", label: "相似观点可整理", detail: "AI 只建议合并，最终由用户确认。" },
      ],
      before: async (page) => {
        await page.waitForTimeout(700);
        await page.evaluate(() => window.scrollTo({ top: 520, behavior: "instant" }));
      },
    },
    {
      path: "/knowledge",
      title: "8. 知识网络：不是标签，是研究结构",
      subtitle: "操作：点节点看支撑文献和证据句。作用：把主题、理论、方法、变量和空白连起来。",
      seconds: 30,
      steps: [
        { selector: "text=知识网络", label: "这里看全局结构", detail: "节点按主题、理论、方法、变量、观点和空白区分。" },
        { selector: "text=支撑文献", label: "节点必须有支撑文献", detail: "没有文献支撑的节点不能当作稳定知识。" },
        { selector: "text=证据句", label: "继续看原文证据", detail: "节点越重要，越要能回到证据句。" },
      ],
      before: async (page) => {
        await page.waitForTimeout(700);
        await page.evaluate(() => window.scrollTo({ top: 480, behavior: "instant" }));
      },
    },
    {
      path: "/review",
      title: "9. 综述素材：输出可复核材料",
      subtitle: "操作：复制前看证据和候选观点。作用：给写作起步，而不是生成不可核查的整篇论文。",
      seconds: 30,
      steps: [
        { selector: "text=可以怎么用", label: "先看材料用途", detail: "系统说明这段材料能放在综述、理论还是方法部分。" },
        { selector: "text=可编辑综述段落", label: "这里是可改草稿", detail: "它不替你生成最终论文，正式写作前要回原文核对。" },
        { selector: "text=复制", label: "复制到 Word 再打磨", detail: "可靠结论、候选观点和研究空白要分开用。" },
      ],
      before: async (page) => {
        await page.waitForTimeout(700);
        await page.evaluate(() => window.scrollTo({ top: 650, behavior: "instant" }));
      },
    },
    {
      path: "/settings",
      title: "10. 设置与导出：成果要能带走",
      subtitle: "操作：在设置里管理 AI、OCR、引用和导出。作用：把阅读成果带进 Word、Zotero 或参考文献工具。",
      seconds: 24,
      steps: [
        { selector: "text=OCR 运行状态", label: "扫描件看这里", detail: "OCR 状态决定扫描版 PDF 是否可被提取。" },
        { selector: "text=GB/T 7714", label: "中文论文引用格式", detail: "GB/T 7714、APA、BibTeX、RIS 都应集中管理。" },
        { selector: "text=数据导出", label: "成果从这里带走", detail: "综述素材、文献矩阵、证据链和参考文献都要能导出。" },
      ],
      before: async (page) => {
        await page.waitForTimeout(700);
        await page.evaluate(() => window.scrollTo({ top: 520, behavior: "instant" }));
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
  page.setDefaultTimeout(5000);

  const script = scenes();
  writeSrt(script);

  for (let index = 0; index < script.length; index += 1) {
    const scene = script[index];
    await page.goto(resolvePath(scene.path, paperId), { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    if (scene.before) await scene.before(page).catch(() => undefined);
    await setSceneChrome(page, scene, index + 1, script.length);
    const stepSeconds = Math.max(4.5, scene.seconds / Math.max(1, scene.steps.length));
    for (const step of scene.steps) {
      await focusStep(page, step);
      await page.waitForTimeout(stepSeconds * 1000);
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
  const stable = path.join(outDir, "literature-workbench-demo-v3-raw.webm");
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
  const blocks = script.map((scene, index) => {
    const start = srtTime(cursor);
    cursor += scene.seconds;
    const end = srtTime(cursor);
    return `${index + 1}\n${start} --> ${end}\n${scene.title}\n${scene.subtitle}\n`;
  });
  fs.writeFileSync(path.join(outDir, "literature-workbench-demo-v3.srt"), blocks.join("\n"), "utf8");
}

function srtTime(seconds) {
  const total = Math.floor(seconds);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},000`;
}

async function setSceneChrome(page, scene, index, total) {
  await page.evaluate(
    ({ scene, index, total }) => {
      removeV3();
      const style = document.createElement("style");
      style.id = "lw-v3-style";
      style.textContent = `
        .lw-v3-panel, .lw-v3-subtitle, .lw-v3-box, .lw-v3-label {
          font-family: "Microsoft YaHei", "PingFang SC", Arial, sans-serif;
        }
        .lw-v3-panel {
          position: fixed;
          top: 18px;
          right: 24px;
          z-index: 2147483600;
          width: 430px;
          padding: 16px 18px;
          border-radius: 12px;
          background: rgba(255,255,255,.97);
          border: 2px solid #dc2626;
          box-shadow: 0 20px 48px rgba(15,23,42,.20);
        }
        .lw-v3-kicker {
          display: inline-flex;
          padding: 3px 10px;
          border-radius: 999px;
          background: #fee2e2;
          color: #b91c1c;
          font-size: 13px;
          font-weight: 900;
          margin-bottom: 8px;
        }
        .lw-v3-title {
          color: #111827;
          font-size: 25px;
          line-height: 1.25;
          font-weight: 900;
        }
        .lw-v3-subtitle {
          position: fixed;
          left: 50%;
          bottom: 22px;
          transform: translateX(-50%);
          z-index: 2147483601;
          width: min(1180px, calc(100vw - 70px));
          padding: 13px 22px;
          border-radius: 12px;
          background: rgba(15,23,42,.93);
          color: #fff;
          font-size: 24px;
          line-height: 1.42;
          font-weight: 900;
          text-align: center;
          box-shadow: 0 18px 40px rgba(0,0,0,.22);
        }
        .lw-v3-box {
          position: fixed;
          z-index: 2147483596;
          border: 5px solid #dc2626;
          border-radius: 10px;
          box-shadow: 0 0 0 9999px rgba(15,23,42,.16), 0 0 0 9px rgba(220,38,38,.18);
          pointer-events: none;
        }
        .lw-v3-label {
          position: fixed;
          z-index: 2147483597;
          max-width: 430px;
          padding: 10px 14px;
          border-radius: 10px;
          background: #dc2626;
          color: white;
          box-shadow: 0 14px 30px rgba(220,38,38,.28);
          pointer-events: none;
        }
        .lw-v3-label-title {
          font-size: 20px;
          font-weight: 900;
          line-height: 1.25;
        }
        .lw-v3-label-detail {
          margin-top: 4px;
          font-size: 15px;
          line-height: 1.45;
          opacity: .98;
        }
      `;
      document.body.appendChild(style);

      const panel = document.createElement("div");
      panel.className = "lw-v3-panel";
      panel.innerHTML = `
        <div class="lw-v3-kicker">教程 ${index}/${total}</div>
        <div class="lw-v3-title">${escapeHtml(scene.title)}</div>
      `;
      document.body.appendChild(panel);

      const subtitle = document.createElement("div");
      subtitle.className = "lw-v3-subtitle";
      subtitle.textContent = scene.subtitle;
      document.body.appendChild(subtitle);

      function removeV3() {
        document.querySelectorAll("#lw-v3-style,.lw-v3-panel,.lw-v3-subtitle,.lw-v3-box,.lw-v3-label").forEach((node) => node.remove());
      }
      function escapeHtml(value) {
        return String(value || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }
    },
    { scene: { title: scene.title, subtitle: scene.subtitle }, index, total },
  );
}

async function focusStep(page, step) {
  const locator = page.locator(step.selector).first();
  await locator.scrollIntoViewIfNeeded().catch(() => undefined);
  await page.waitForTimeout(250);
  const rect = await locator.boundingBox().catch(() => null);
  await page.evaluate(
    ({ rect, step }) => {
      document.querySelectorAll(".lw-v3-box,.lw-v3-label").forEach((node) => node.remove());
      const fallback = { x: 520, y: 320, width: 360, height: 90 };
      const target = rect && rect.width > 2 && rect.height > 2 ? rect : fallback;
      const pad = 9;
      const x = Math.max(8, target.x - pad);
      const y = Math.max(8, target.y - pad);
      const w = Math.min(window.innerWidth - x - 12, target.width + pad * 2);
      const h = Math.min(window.innerHeight - y - 12, target.height + pad * 2);

      const box = document.createElement("div");
      box.className = "lw-v3-box";
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
      document.body.appendChild(box);

      const label = document.createElement("div");
      label.className = "lw-v3-label";
      label.innerHTML = `<div class="lw-v3-label-title">${escapeHtml(step.label)}</div><div class="lw-v3-label-detail">${escapeHtml(step.detail)}</div>`;
      const preferRight = x + w < window.innerWidth * 0.58;
      const lx = preferRight ? Math.min(window.innerWidth - 470, x + w + 18) : Math.max(24, x - 448);
      const ly = Math.min(window.innerHeight - 170, Math.max(88, y + h / 2 - 45));
      label.style.left = `${lx}px`;
      label.style.top = `${ly}px`;
      document.body.appendChild(label);

      function escapeHtml(value) {
        return String(value || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }
    },
    { rect, step: { label: step.label, detail: step.detail } },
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
