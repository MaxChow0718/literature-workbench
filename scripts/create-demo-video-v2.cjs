const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "output", "demo-video");
const videoDir = path.join(outDir, "raw-v2");
const baseUrl = process.env.WORKBENCH_URL || "http://127.0.0.1:3000";

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function scenes() {
  return [
    {
      path: "/",
      seconds: 20,
      title: "先看价值：PDF 变成可写作材料",
      subtitle: "不是普通文献库，而是上传、精读、留证据、搭知识网络、生成综述素材。",
      task: "解决痛点：文献太多、证据太散、综述写不动。",
      next: "从“上传并整理”开始。",
      focus: [{ selector: "text=上传并整理", label: "第一步点这里", shape: "rect" }],
      action: async (page) => {
        await waitAndFocus(page, "text=上传并整理", "上传 PDF 或 ZIP，系统自动开始整理");
      },
    },
    {
      path: "/",
      seconds: 22,
      title: "上传后先自动识别，再让用户确认",
      subtitle: "系统先提取题名、作者、年份、期刊和摘要；低置信度字段进入待确认。",
      task: "解决痛点：文件名乱码、期刊缺失、批量上传后不知道先处理谁。",
      next: "去处理待确认项。",
      focus: [
        { selector: "text=处理待确认项", label: "缺字段从这里处理", shape: "rect" },
        { selector: "text=总体进度", label: "看整体进度", shape: "circle" },
      ],
      action: async (page) => {
        await waitAndFocus(page, "text=处理待确认项", "确认后再进入阅读、矩阵和知识网络");
        await page.waitForTimeout(1400);
        await scrollBy(page, 500);
      },
    },
    {
      path: "/library",
      seconds: 24,
      title: "文献库不是文件堆，而是处理队列",
      subtitle: "每篇文献显示解析状态、OCR 风险、待复核字段、阅读入口和删除入口。",
      task: "解决痛点：上传几十篇后不知道哪篇能读、哪篇要补信息。",
      next: "选择一篇进入详情或阅读。",
      focus: [
        { selector: "text=文献列表", label: "全部文献集中在这里", shape: "rect" },
        { selector: "text=阅读", label: "直接进入阅读", shape: "rect" },
        { selector: "text=删除", label: "识别错可删除", shape: "rect" },
      ],
      action: async (page) => {
        await page.waitForTimeout(900);
        await scrollBy(page, 620);
        await waitAndFocus(page, "text=阅读", "能读的文献直接打开；有问题的先复核");
        await page.waitForTimeout(900);
        await scrollBy(page, -360);
      },
    },
    {
      path: "paper",
      seconds: 28,
      title: "详情页只做三件事",
      subtitle: "确认基础信息，保存原文证据，写入知识网络和综述矩阵。",
      task: "解决痛点：卡片太多、用户不知道该先做什么。",
      next: "先生成建议，再采用或修改。",
      focus: [
        { selector: "text=三步整理", label: "按这个流程走", shape: "rect" },
        { selector: "text=生成建议", label: "缺字段先让 AI/元数据建议", shape: "rect" },
        { selector: "text=保存确认", label: "确认后才写入正式信息", shape: "rect" },
      ],
      action: async (page) => {
        await page.waitForTimeout(900);
        await scrollToText(page, "三步整理");
        await waitAndFocus(page, "text=三步整理", "用户永远知道现在是哪一步");
        await page.waitForTimeout(1200);
      },
    },
    {
      path: "paper#key-info-review",
      seconds: 34,
      title: "AI 精读要像导师精读，而不是贴原文",
      subtitle: "学术判断、中文解释、原文证据、可写入位置分开展示。",
      task: "解决痛点：AI 只摘句子，用户看不出结论是否可靠。",
      next: "采用、修改、需补证据，或者跳回原文核对。",
      focus: [
        { selector: "text=AI 概括出的学术判断", label: "这是 AI 总结", shape: "rect" },
        { selector: "text=中文解释", label: "给中文读者看懂", shape: "rect" },
        { selector: "text=原文证据", label: "可回到原文核对", shape: "rect" },
        { selector: "text=可写入位置", label: "告诉你论文哪里能用", shape: "rect" },
      ],
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 700);
        await waitAndFocus(page, "text=AI 概括出的学术判断", "不是把原文当答案，而是先给判断");
        await page.waitForTimeout(1200);
        await scrollBy(page, 640);
      },
    },
    {
      path: "reader",
      seconds: 32,
      title: "阅读页：选一句，沉淀一条材料",
      subtitle: "PDF 原文、可读文本和选句工作台并排；选中后可摘录、翻译、改写、本地搜。",
      task: "解决痛点：读完忘了证据在哪，翻译改写和出处断开。",
      next: "把关键句转成摘录或候选证据。",
      focus: [
        { selector: "text=PDF 原文", label: "看版式和页码", shape: "rect" },
        { selector: "text=可读文本", label: "用于选择和检索", shape: "rect" },
        { selector: "text=选句工作台", label: "选中句子后在这里处理", shape: "rect" },
        { selector: "text=摘录", label: "保存原文证据", shape: "rect" },
      ],
      action: async (page) => {
        await page.waitForTimeout(1200);
        await waitAndFocus(page, "text=选句工作台", "选句后的所有操作都放在右侧");
        await page.waitForTimeout(1200);
        await scrollBy(page, 520);
      },
    },
    {
      path: "/evidence",
      seconds: 30,
      title: "证据链：回答“我为什么能这样写”",
      subtitle: "观点、原文句子、中文解释、来源、页码、适用位置和可信度放在一起。",
      task: "解决痛点：综述观点没有来源，写作时回不到原文。",
      next: "整理相似观点，但必须人工确认。",
      focus: [
        { selector: "text=观点", label: "先看观点", shape: "rect" },
        { selector: "text=原文证据", label: "再看来源句", shape: "rect" },
        { selector: "text=整理这一组", label: "相似观点可整理", shape: "rect" },
      ],
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 620);
        await waitAndFocus(page, "text=整理这一组", "AI 只建议合并，不自动替你删改");
      },
    },
    {
      path: "/knowledge",
      seconds: 34,
      title: "知识网络：从标签升级成研究结构",
      subtitle: "主题、理论、方法、变量、观点、空白和代表文献形成网络。",
      task: "解决痛点：标签只能分类，不能解释研究脉络。",
      next: "点进节点看支撑文献、证据句和可写段落。",
      focus: [
        { selector: "text=知识网络", label: "这里看全局结构", shape: "rect" },
        { selector: "text=支撑文献", label: "节点背后必须有文献", shape: "rect" },
        { selector: "text=证据句", label: "节点背后必须有证据", shape: "rect" },
      ],
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 650);
        await waitAndFocus(page, "text=支撑文献", "节点不是空标签，而是证据支撑的结构");
        await page.waitForTimeout(900);
        await scrollBy(page, 540);
      },
    },
    {
      path: "/review",
      seconds: 34,
      title: "综述素材：生成可核查、可修改的材料",
      subtitle: "可靠结论、候选观点、研究空白、未来方向和引用来源分开。",
      task: "解决痛点：直接生成整篇论文容易空泛、不可核查。",
      next: "复制段落前先回原文验证证据和页码。",
      focus: [
        { selector: "text=可以怎么用", label: "先看用途", shape: "rect" },
        { selector: "text=可编辑综述段落", label: "这是草稿，不是最终论文", shape: "rect" },
        { selector: "text=复制", label: "可复制到 Word 再打磨", shape: "rect" },
      ],
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 720);
        await waitAndFocus(page, "text=可编辑综述段落", "只把有证据的内容放进可写材料");
        await page.waitForTimeout(900);
        await scrollBy(page, 680);
      },
    },
    {
      path: "/settings",
      seconds: 24,
      title: "设置与导出：把成果带到论文写作里",
      subtitle: "AI、OCR、术语表、GB/T 7714、APA、BibTeX、RIS、Word 兼容文本集中管理。",
      task: "解决痛点：读完文献后，引用和导出还要重新整理。",
      next: "把材料导出到 Word、Zotero 或参考文献管理工具。",
      focus: [
        { selector: "text=OCR 运行状态", label: "扫描件处理能力", shape: "rect" },
        { selector: "text=数据导出", label: "成果从这里带走", shape: "rect" },
        { selector: "text=GB/T 7714", label: "中文论文引用格式", shape: "rect" },
      ],
      action: async (page) => {
        await page.waitForTimeout(1000);
        await scrollBy(page, 620);
        await waitAndFocus(page, "text=数据导出", "导出综述材料、矩阵和参考文献");
      },
    },
    {
      path: "/",
      seconds: 20,
      title: "最后记住这条主线",
      subtitle: "上传整理 → 阅读留证据 → AI 精读 → 知识网络 → 综述素材 → 引用导出。",
      task: "它不替代学术判断，而是让证据更稳、结构更清楚、写作更快开始。",
      next: "给导师或同门试用时，就从首页这一条主线讲起。",
      focus: [{ selector: "text=开始处理", label: "从这里进入完整流程", shape: "rect" }],
      action: async (page) => {
        await waitAndFocus(page, "text=开始处理", "一条主线比堆功能更容易上手");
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

  const script = scenes();
  writeSrt(script);

  for (let index = 0; index < script.length; index += 1) {
    const scene = script[index];
    const target = resolvePath(scene.path, paperId);
    await page.goto(target, { waitUntil: "networkidle" }).catch(() => page.goto(target, { waitUntil: "domcontentloaded" }));
    await injectSceneOverlay(
      page,
      { title: scene.title, subtitle: scene.subtitle, task: scene.task, next: scene.next },
      index + 1,
      script.length,
    );
    await drawSceneFocus(page, scene.focus || []);
    await scene.action(page).catch(() => undefined);
    await page.waitForTimeout(Math.max(0, scene.seconds * 1000 - 4500));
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
  const stable = path.join(outDir, "literature-workbench-demo-v2-raw.webm");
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
  fs.writeFileSync(path.join(outDir, "literature-workbench-demo-v2.srt"), blocks.join("\n"), "utf8");
}

function srtTime(seconds) {
  const ms = Math.floor((seconds % 1) * 1000);
  const total = Math.floor(seconds);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

async function injectSceneOverlay(page, scene, index, total) {
  await page.evaluate(
    ({ scene, index, total }) => {
      removeDemoNodes();
      const style = document.createElement("style");
      style.id = "lw-demo-style";
      style.textContent = `
        .lw-demo-card, .lw-demo-subtitle, .lw-demo-focus, .lw-demo-arrow, .lw-demo-step, .lw-demo-mask {
          font-family: "Microsoft YaHei", "PingFang SC", Arial, sans-serif;
        }
        .lw-demo-card {
          position: fixed;
          right: 26px;
          top: 82px;
          z-index: 2147483600;
          width: 450px;
          padding: 18px 20px;
          border-radius: 12px;
          border: 2px solid #ef4444;
          background: rgba(255,255,255,.96);
          box-shadow: 0 18px 48px rgba(15,23,42,.20);
          color: #111827;
        }
        .lw-demo-pill {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 4px 10px;
          border-radius: 999px;
          background: #fee2e2;
          color: #b91c1c;
          font-size: 14px;
          font-weight: 800;
          margin-bottom: 10px;
        }
        .lw-demo-title {
          font-size: 28px;
          line-height: 1.25;
          font-weight: 900;
          letter-spacing: 0;
        }
        .lw-demo-meta {
          margin-top: 10px;
          padding: 12px;
          border-radius: 10px;
          background: #fff7ed;
          color: #9a3412;
          font-size: 17px;
          line-height: 1.55;
        }
        .lw-demo-next {
          margin-top: 10px;
          padding: 12px;
          border-radius: 10px;
          background: #ecfdf5;
          color: #047857;
          font-size: 17px;
          line-height: 1.55;
          font-weight: 700;
        }
        .lw-demo-subtitle {
          position: fixed;
          left: 50%;
          bottom: 24px;
          transform: translateX(-50%);
          z-index: 2147483601;
          width: min(1180px, calc(100vw - 64px));
          padding: 14px 22px;
          border-radius: 12px;
          background: rgba(17,24,39,.92);
          color: white;
          text-align: center;
          font-size: 25px;
          line-height: 1.45;
          font-weight: 800;
          box-shadow: 0 16px 44px rgba(0,0,0,.24);
        }
        .lw-demo-focus {
          position: fixed;
          z-index: 2147483590;
          border: 5px solid #ef4444;
          box-shadow: 0 0 0 9999px rgba(15, 23, 42, .10), 0 0 0 10px rgba(239, 68, 68, .18);
          pointer-events: none;
          animation: lwPulse 1.2s infinite;
        }
        .lw-demo-focus.circle { border-radius: 999px; }
        .lw-demo-focus.rect { border-radius: 12px; }
        .lw-demo-step {
          position: fixed;
          z-index: 2147483592;
          max-width: 330px;
          padding: 10px 14px;
          border-radius: 999px;
          background: #ef4444;
          color: white;
          font-size: 18px;
          font-weight: 900;
          box-shadow: 0 12px 34px rgba(239,68,68,.34);
          pointer-events: none;
        }
        .lw-demo-arrow {
          position: fixed;
          z-index: 2147483591;
          width: 140px;
          height: 4px;
          background: #ef4444;
          transform-origin: left center;
          pointer-events: none;
        }
        .lw-demo-arrow::after {
          content: "";
          position: absolute;
          right: -2px;
          top: -7px;
          width: 0;
          height: 0;
          border-top: 9px solid transparent;
          border-bottom: 9px solid transparent;
          border-left: 16px solid #ef4444;
        }
        @keyframes lwPulse {
          0%, 100% { transform: scale(1); opacity: .95; }
          50% { transform: scale(1.025); opacity: 1; }
        }
      `;
      document.body.appendChild(style);

      const card = document.createElement("section");
      card.className = "lw-demo-card";
      card.innerHTML = `
        <div class="lw-demo-pill">重点 ${index}/${total}</div>
        <div class="lw-demo-title">${escapeHtml(scene.title)}</div>
        <div class="lw-demo-meta"><b>解决什么：</b>${escapeHtml(scene.task)}</div>
        <div class="lw-demo-next"><b>下一步：</b>${escapeHtml(scene.next)}</div>
      `;
      document.body.appendChild(card);

      const subtitle = document.createElement("div");
      subtitle.className = "lw-demo-subtitle";
      subtitle.textContent = scene.subtitle;
      document.body.appendChild(subtitle);

      function removeDemoNodes() {
        document.querySelectorAll("#lw-demo-style,.lw-demo-card,.lw-demo-subtitle,.lw-demo-focus,.lw-demo-arrow,.lw-demo-step").forEach((node) => node.remove());
      }
      function escapeHtml(value) {
        return String(value || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }
    },
    { scene, index, total },
  );
}

async function drawSceneFocus(page, focusList) {
  for (const focus of focusList.slice(0, 3)) {
    await highlightLocator(page, focus.selector, focus.label, focus.shape || "rect");
    await page.waitForTimeout(450);
  }
}

async function waitAndFocus(page, selector, label) {
  await highlightLocator(page, selector, label, "rect");
  await page.waitForTimeout(1400);
}

async function highlightLocator(page, selector, label, shape) {
  const locator = page.locator(selector).first();
  const rect = await locator
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    })
    .catch(() => null);
  await page.evaluate(
    ({ rect, label, shape }) => {
      const target = rect && rect.width > 0 && rect.height > 0 ? rect : { x: 560, y: 300, width: 360, height: 96 };
      const pad = 10;
      const focus = document.createElement("div");
      focus.className = `lw-demo-focus ${shape === "circle" ? "circle" : "rect"}`;
      focus.style.left = `${Math.max(8, target.x - pad)}px`;
      focus.style.top = `${Math.max(8, target.y - pad)}px`;
      focus.style.width = `${Math.min(window.innerWidth - target.x - 16, target.width + pad * 2)}px`;
      focus.style.height = `${Math.min(window.innerHeight - target.y - 16, target.height + pad * 2)}px`;
      document.body.appendChild(focus);

      const step = document.createElement("div");
      step.className = "lw-demo-step";
      step.textContent = label || "看这里";
      const stepX = Math.min(window.innerWidth - 360, Math.max(24, target.x + target.width + 22));
      const stepY = Math.min(window.innerHeight - 140, Math.max(82, target.y + target.height / 2 - 28));
      step.style.left = `${stepX}px`;
      step.style.top = `${stepY}px`;
      document.body.appendChild(step);

      const arrow = document.createElement("div");
      arrow.className = "lw-demo-arrow";
      const startX = stepX - 150;
      const startY = stepY + 24;
      arrow.style.left = `${Math.max(20, startX)}px`;
      arrow.style.top = `${startY}px`;
      arrow.style.transform = `rotate(180deg)`;
      document.body.appendChild(arrow);
    },
    { rect, label, shape },
  );
}

async function scrollBy(page, amount) {
  await page.evaluate((value) => window.scrollBy({ top: value, behavior: "smooth" }), amount);
  await page.waitForTimeout(1100);
}

async function scrollToText(page, text) {
  await page.evaluate((value) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.textContent && node.textContent.includes(value)) {
        node.parentElement?.scrollIntoView({ behavior: "smooth", block: "center" });
        break;
      }
    }
  }, text);
  await page.waitForTimeout(1000);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
