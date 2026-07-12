const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "output", "demo-video");
const videoDir = path.join(outDir, "raw-v7-real-paper");
const baseUrl = process.env.WORKBENCH_URL || "http://127.0.0.1:3000";
const demoPaperId = "cmqba49w901mrudgwy79o2kn5";
const samplePdf = path.join(
  outDir,
  "sample-papers",
  "Song et al - 2022 - The impact of climate change on Chinas agricultural green total factor productivity.pdf",
);

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function steps() {
  return [
    {
      path: "/library",
      selector: "input[type='file']",
      label: "1. 选择一篇真实 PDF",
      caption: "进入上传与确认页。真实操作从这里开始：把 PDF 拖进来，或点击这里选择文件。",
      detail: "用户先做一件事：把论文交给系统，不需要先想文件夹和标签。",
      hold: 4200,
    },
    {
      selector: "text=已选择 1 个文件",
      label: "2. 确认自己选的是哪篇",
      caption: "文件选中后，页面会显示文件名、类型和大小，用户能确认自己没有选错文献。",
      detail: "这一步专门解决“我到底选了哪一篇”的问题。",
      before: async (page) => {
        await page.locator('input[type="file"]').setInputFiles(samplePdf);
        await page.waitForTimeout(900);
      },
      hold: 5200,
    },
    {
      selector: "text=开始上传",
      label: "3. 点击开始上传",
      caption: "点击开始上传后，系统才会写入文献库，并启动保存 PDF、提取正文和 AI 快读。",
      detail: "上传不是结束，而是整理流程的第一步。",
      after: async (page) => {
        await clickMainControl(page, "开始上传");
        await page.waitForTimeout(2200);
        await page.goto(`${baseUrl}/papers/${demoPaperId}`, { waitUntil: "domcontentloaded" });
        await installOverlay(page);
        await page.waitForTimeout(900);
      },
      hold: 4300,
    },
    {
      selector: "text=The impact of climate change",
      label: "4. 处理完成后看详情",
      caption: "处理完成后，系统会进入这篇文献的详情页：题名、作者、期刊、年份和 DOI 都集中展示。",
      detail: "这一步让用户先判断识别结果是否可靠，再决定确认、修改或直接阅读。",
      hold: 5200,
    },
    {
      selector: "text=处理步骤",
      label: "5. 看系统已经做了什么",
      caption: "这里展示系统处理链路：保存 PDF、读取正文、识别题名作者期刊、生成 AI 候选。",
      detail: "每一步都有完成或需确认状态，避免用户不知道后台到底做了什么。",
      hold: 5800,
    },
    {
      selector: "text=题名",
      label: "6. 先核对元数据",
      caption: "先看题名、作者、年份、DOI。缺期刊会明确标出来，不会假装已经识别成功。",
      detail: "这一步影响引用、筛选、矩阵和知识网络质量。",
      hold: 5600,
    },
    {
      selector: "text=学术解读清单",
      label: "7. 看 AI 精读卡片",
      caption: "AI 会把论文拆成研究方向、理论、方法、结果、观点和研究空白，先给用户一个可复核的阅读框架。",
      detail: "这不是替你写论文，而是让你知道这篇文献该从哪些角度读。",
      after: async (page) => page.waitForTimeout(1800),
      hold: 4800,
    },
    {
      selector: "text=研究结果",
      label: "8. 区分已采用和待补",
      caption: "绿色卡片表示已经采用，黄色卡片表示还要补证据。用户能一眼知道哪些内容可以进矩阵，哪些还需要核对原文。",
      detail: "这个设计是为了防止 AI 把没有证据的判断直接写进正式材料。",
      hold: 5600,
    },
    {
      selector: "text=确认信息",
      label: "9. 下一步很明确",
      caption: "这一篇文献可以先确认信息，也可以直接进入阅读。系统不会把用户卡在补信息上。",
      detail: "确认适合做引用和矩阵；阅读适合马上看原文、摘录和做证据。",
      hold: 5200,
    },
    {
      selector: "text=阅读",
      label: "10. 进入真实阅读页",
      caption: "点击阅读后，进入 PDF 与可读文本并排页面，开始真正读这篇文献。",
      detail: "后面的摘录、翻译、证据链和知识网络，都从这里的原文证据出发。",
      after: async (page) => {
        await page.goto(`${baseUrl}/reader?paperId=${demoPaperId}`, { waitUntil: "domcontentloaded" });
        await installOverlay(page);
        await page.waitForLoadState("domcontentloaded").catch(() => undefined);
        await page.getByText("The impact of climate change", { exact: false }).first().waitFor({ timeout: 10000 }).catch(() => undefined);
        await page.waitForTimeout(1000);
      },
      hold: 4200,
    },
    {
      selector: "text=原文定位",
      label: "11. PDF 用来核对出处",
      caption: "左侧 PDF 保留版式、页码和上下文。正式写作前，必须回到这里核对原文和页码。",
      detail: "这保证用户写综述时不是凭 AI 记忆，而是有可追溯证据。",
      hold: 5600,
    },
    {
      selector: "text=第 1 页可读文本",
      label: "12. 可读文本用来选句",
      caption: "可读文本适合选中关键句，再保存为摘录、候选证据，或送去翻译和学术改写。",
      detail: "真实工作流是：读原文，选证据，再进入观点证据链和知识网络。",
      hold: 6200,
    },
  ];
}

async function main() {
  if (!fs.existsSync(samplePdf)) {
    throw new Error(`Sample PDF is missing: ${samplePdf}`);
  }
  ensureDir(outDir);
  fs.rmSync(videoDir, { recursive: true, force: true });
  ensureDir(videoDir);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1600, height: 950 },
    deviceScaleFactor: 1,
    recordVideo: { dir: videoDir, size: { width: 1600, height: 950 } },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(3000);
  page.setDefaultNavigationTimeout(12000);

  await installOverlay(page);
  const srtEntries = [];
  let cursorMs = 0;

  try {
    for (let index = 0; index < steps().length; index += 1) {
      const step = steps()[index];
      console.log(`step ${index + 1}/${steps().length}: ${step.label}`);
      const stepStart = Date.now();
      if (step.path) {
        await page.goto(`${baseUrl}${step.path}`, { waitUntil: "domcontentloaded" });
        await installOverlay(page);
        await page.waitForTimeout(800);
      }
      if (step.before) await step.before(page);
      await focusThenCameraZoom(page, step, index + 1, steps().length);
      if (step.after) await step.after(page);

      const actualDuration = Math.max(step.hold || 5200, Date.now() - stepStart);
      srtEntries.push({
        start: cursorMs,
        end: cursorMs + actualDuration,
        text: step.caption,
      });
      cursorMs += actualDuration;
    }
  } finally {
    await page.waitForTimeout(900).catch(() => undefined);
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }

  writeSrt(path.join(outDir, "literature-workbench-demo-v7-real-paper.srt"), srtEntries);
  const raw = newestWebm(videoDir);
  const dest = path.join(outDir, "literature-workbench-demo-v7-real-paper-raw.webm");
  fs.copyFileSync(raw, dest);
  process.stdout.write(dest);
}

async function installOverlay(page) {
  await page.evaluate(() => {
    document.querySelectorAll("#lw-v6-style,.lw-v6-title,.lw-v6-caption,.lw-v6-label").forEach((node) => node.remove());
    document.querySelectorAll(".lw-v6-target").forEach((node) => node.classList.remove("lw-v6-target"));

    const style = document.createElement("style");
    style.id = "lw-v6-style";
    style.textContent = `
      body { background: #f7faf8 !important; }
      .lw-v6-camera-root {
        transform-origin: 0 0 !important;
        transition: transform 900ms cubic-bezier(.2,.9,.2,1), filter 900ms ease !important;
        will-change: transform;
      }
      .lw-v6-title {
        position: fixed;
        right: 24px;
        top: 20px;
        width: 460px;
        z-index: 2147483646;
        border: 2px solid #e11d48;
        border-radius: 10px;
        background: rgba(255,255,255,.96);
        box-shadow: 0 20px 48px rgba(15,23,42,.18);
        padding: 18px 22px;
        font-family: "Microsoft YaHei", "PingFang SC", sans-serif;
        color: #111827;
      }
      .lw-v6-title small {
        display: inline-block;
        margin-bottom: 8px;
        padding: 3px 8px;
        border-radius: 999px;
        background: #fee2e2;
        color: #be123c;
        font-weight: 800;
      }
      .lw-v6-title strong { display: block; font-size: 25px; line-height: 1.25; }
      .lw-v6-caption {
        position: fixed;
        left: 50%;
        bottom: 22px;
        transform: translateX(-50%);
        z-index: 2147483646;
        width: min(1180px, calc(100vw - 240px));
        background: rgba(15,23,42,.94);
        color: #fff;
        border-radius: 10px;
        padding: 16px 24px;
        text-align: center;
        font: 800 22px/1.45 "Microsoft YaHei", "PingFang SC", sans-serif;
        box-shadow: 0 18px 42px rgba(15,23,42,.28);
      }
      .lw-v6-label {
        position: fixed;
        z-index: 2147483647;
        max-width: 420px;
        background: #dc2626;
        color: #fff;
        border-radius: 10px;
        padding: 13px 16px;
        box-shadow: 0 14px 38px rgba(220,38,38,.34);
        font-family: "Microsoft YaHei", "PingFang SC", sans-serif;
      }
      .lw-v6-label strong { display:block; font-size: 19px; margin-bottom: 5px; }
      .lw-v6-label span { display:block; font-size: 14px; line-height: 1.45; }
      .lw-v6-target {
        outline: 6px solid #dc2626 !important;
        outline-offset: 5px !important;
        border-radius: 10px !important;
        box-shadow: 0 0 0 9px rgba(220,38,38,.17), 0 20px 42px rgba(220,38,38,.28) !important;
      }
    `;
    document.head.appendChild(style);

    const appRoot =
      Array.from(document.body.children).find((el) => String(el.className || "").includes("min-h-screen")) ||
      document.body.firstElementChild;
    if (appRoot) appRoot.classList.add("lw-v6-camera-root");

    const title = document.createElement("div");
    title.className = "lw-v6-title";
    title.innerHTML = `<small>真实文献实操</small><strong>把一篇 PDF 放进工作台</strong>`;
    document.body.appendChild(title);

    const caption = document.createElement("div");
    caption.className = "lw-v6-caption";
    caption.textContent = "真实文献从上传开始，系统先整理，再由用户确认。";
    document.body.appendChild(caption);
  });
}

async function focusThenCameraZoom(page, step, index, total) {
  await resetCamera(page);
  const locator = await getLocator(page, step.selector);
  const viewStep = {
    label: step.label,
    caption: step.caption,
    detail: step.detail,
  };
  await locator.scrollIntoViewIfNeeded().catch(() => undefined);
  await page.waitForTimeout(260);

  await page.evaluate(() => {
    document.querySelectorAll(".lw-v6-target").forEach((node) => node.classList.remove("lw-v6-target"));
    document.querySelectorAll(".lw-v6-label").forEach((node) => node.remove());
  });
  await locator.evaluate((node) => node.classList.add("lw-v6-target")).catch(() => undefined);

  const rect = await locator.boundingBox().catch(() => null);
  await page.evaluate(
    ({ step, index, total }) => {
      const title = document.querySelector(".lw-v6-title");
      if (title) title.innerHTML = `<small>镜头 ${index}/${total}</small><strong>${escapeHtml(step.label)}</strong>`;
      const caption = document.querySelector(".lw-v6-caption");
      if (caption) caption.textContent = step.caption;
      const label = document.createElement("div");
      label.className = "lw-v6-label";
      label.innerHTML = `<strong>${escapeHtml(step.label)}</strong><span>${escapeHtml(step.detail)}</span>`;
      label.style.left = "730px";
      label.style.top = "118px";
      document.body.appendChild(label);

      function escapeHtml(value) {
        return String(value || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }
    },
    { step: viewStep, index, total },
  );

  await page.waitForTimeout(700);
  if (rect && rect.width > 4 && rect.height > 4) {
    await page.evaluate(({ rect }) => {
      const appRoot = document.querySelector(".lw-v6-camera-root");
      if (!appRoot) return;
      const scale = rect.width > 560 || rect.height > 240 ? 1.45 : 1.9;
      const focusX = 760;
      const focusY = 410;
      const cx = rect.x + rect.width / 2 + window.scrollX;
      const cy = rect.y + rect.height / 2 + window.scrollY;
      const tx = focusX + window.scrollX - cx * scale;
      const ty = focusY + window.scrollY - cy * scale;
      appRoot.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    }, { rect });
  }
  await page.waitForTimeout(Math.max(2400, (step.hold || 5200) - 1500));
  await resetCamera(page);
  await page.waitForTimeout(500);
}

async function resetCamera(page) {
  await page.evaluate(() => {
    const appRoot = document.querySelector(".lw-v6-camera-root");
    if (appRoot) appRoot.style.transform = "";
  });
}

async function getLocator(page, selector) {
  if (selector.startsWith("text=")) {
    return page.getByText(selector.slice(5), { exact: false }).first();
  }
  return page.locator(selector).first();
}

async function clickMainControl(page, text) {
  const clicked = await page
    .locator("main a, main button")
    .filter({ hasText: text })
    .first()
    .click()
    .then(() => true)
    .catch(() => false);
  if (!clicked) {
    await page.getByText(text, { exact: true }).first().click();
  }
}

function writeSrt(file, entries) {
  const text = entries
    .map((entry, i) => `${i + 1}\n${formatTime(entry.start)} --> ${formatTime(entry.end)}\n${entry.text}\n`)
    .join("\n");
  fs.writeFileSync(file, text, "utf8");
}

function formatTime(ms) {
  const total = Math.floor(ms / 1000);
  const milli = String(ms % 1000).padStart(3, "0");
  const sec = String(total % 60).padStart(2, "0");
  const min = String(Math.floor(total / 60) % 60).padStart(2, "0");
  const hour = String(Math.floor(total / 3600)).padStart(2, "0");
  return `${hour}:${min}:${sec},${milli}`;
}

function newestWebm(dir) {
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".webm"))
    .map((name) => ({ name, time: fs.statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time);
  if (!files[0]) throw new Error(`No webm file recorded in ${dir}`);
  return path.join(dir, files[0].name);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
