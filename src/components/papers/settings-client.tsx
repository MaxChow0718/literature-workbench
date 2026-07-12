"use client";

import type { FormEvent, ReactNode } from "react";
import { useEffect, useState } from "react";
import { Download, FileText, KeyRound, Plus, RefreshCw, Settings2 } from "lucide-react";
import { Badge, Button, Field, Input, PageHeader, Panel, PanelHeader, Select, Textarea } from "@/components/ui";

type Term = {
  id: string;
  sourceTerm: string;
  targetTerm: string;
  sourceLang: string;
  targetLang: string;
  note?: string | null;
};

type CitationStyle = {
  id: string;
  name: string;
  styleType: string;
  template: string;
  isDefault: boolean;
};

type AiPreset = {
  provider: string;
  label: string;
  baseUrl: string;
  model: string;
  keyEnv: string;
  baseEnv: string;
  modelEnv: string;
  note: string;
};

type AiStatus = {
  ai: {
    provider: string;
    configured: boolean;
    baseUrl: string;
    model: string;
    reason?: string;
  };
  ocr: {
    pdftoppm: boolean;
    tesseractJs: boolean;
    defaultLanguage: string;
    autoOnUpload: boolean;
    maxPages: number;
  };
  presets?: AiPreset[];
};

type AiTestResult = {
  ok: boolean;
  provider: string;
  model: string;
  baseUrl: string;
  configured: boolean;
  message: string;
  diagnosis?: string;
  sample?: string;
};

type AiTestAllResult = {
  preferred: AiTestResult | null;
  results: AiTestResult[];
  message: string;
};

type ZoteroStatusResponse = {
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

export function SettingsClient() {
  const [terms, setTerms] = useState<Term[]>([]);
  const [styles, setStyles] = useState<CitationStyle[]>([]);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [testingAllAi, setTestingAllAi] = useState(false);
  const [aiTest, setAiTest] = useState<{ ok: boolean; message: string; diagnosis?: string; provider?: string; model?: string; baseUrl?: string; sample?: string } | null>(null);
  const [aiTestAll, setAiTestAll] = useState<AiTestAllResult | null>(null);
  const [aiConnection, setAiConnection] = useState({ provider: "deepseek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", apiKey: "" });
  const [aiConnectionTouched, setAiConnectionTouched] = useState(false);
  const [zoteroStatus, setZoteroStatus] = useState<ZoteroStatusResponse | null>(null);
  const [testingZotero, setTestingZotero] = useState(false);
  const [zoteroError, setZoteroError] = useState<string | null>(null);

  const load = async () => {
    const [termRes, styleRes, statusRes, zoteroRes] = await Promise.all([
      fetch("/api/settings/glossary"),
      fetch("/api/settings/citation-styles"),
      fetch("/api/settings/ai-status"),
      fetch("/api/zotero/status").catch(() => null),
    ]);
    const nextStatus = await statusRes.json();
    setTerms((await termRes.json()).terms ?? []);
    setStyles((await styleRes.json()).styles ?? []);
    setStatus(nextStatus);
    if (zoteroRes?.ok) {
      setZoteroStatus((await zoteroRes.json()) as ZoteroStatusResponse);
      setZoteroError(null);
    }
    if (!aiConnectionTouched) {
      setAiConnection((current) => connectionFromStatus(nextStatus, current));
    }
  };

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch("/api/settings/glossary"),
      fetch("/api/settings/citation-styles"),
      fetch("/api/settings/ai-status"),
      fetch("/api/zotero/status").catch(() => null),
    ]).then(async ([termRes, styleRes, statusRes, zoteroRes]) => {
      if (!active) return;
      const nextStatus = await statusRes.json();
      const nextTerms = (await termRes.json()).terms ?? [];
      const nextStyles = (await styleRes.json()).styles ?? [];
      const nextZoteroStatus = zoteroRes?.ok ? ((await zoteroRes.json()) as ZoteroStatusResponse) : null;
      if (!active) return;
      setTerms(nextTerms);
      setStyles(nextStyles);
      setStatus(nextStatus);
      setZoteroStatus(nextZoteroStatus);
      setAiConnection((current) => connectionFromStatus(nextStatus, current));
    });
    return () => {
      active = false;
    };
  }, []);

  async function addTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const formElement = event.currentTarget;
    const body = Object.fromEntries(new FormData(formElement).entries());
    const response = await fetch("/api/settings/glossary", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (response.ok) {
      formElement.reset();
      await load();
    }
  }

  async function addStyle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const formElement = event.currentTarget;
    const body = Object.fromEntries(new FormData(formElement).entries());
    const response = await fetch("/api/settings/citation-styles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (response.ok) {
      formElement.reset();
      await load();
    }
  }

  async function testAiConnection() {
    setTestingAi(true);
    setAiTest(null);
    setAiTestAll(null);
    const response = await fetch("/api/settings/ai-status", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ connection: aiConnection }),
    });
    const data = await response.json().catch(() => null);
    setTestingAi(false);
    if (data?.ai) setStatus({ ai: data.ai, ocr: data.ocr, presets: data.presets });
    setAiTest(
      data?.test ?? {
        ok: false,
        message: response.ok ? "没有拿到 AI 测试结果。" : "AI 测试请求失败，请检查服务是否启动。",
      },
    );
  }

  async function testAllAiConnections() {
    setTestingAllAi(true);
    setAiTest(null);
    setAiTestAll(null);
    const response = await fetch("/api/settings/ai-status", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "testAll" }),
    });
    const data = await response.json().catch(() => null);
    setTestingAllAi(false);
    if (data?.ai) setStatus({ ai: data.ai, ocr: data.ocr, presets: data.presets });
    setAiTestAll(
      data?.testAll ?? {
        preferred: null,
        results: [],
        message: response.ok ? "没有拿到模型检测结果。" : "模型检测请求失败，请确认服务已启动。",
      },
    );
  }

  async function testZoteroConnection() {
    setTestingZotero(true);
    setZoteroError(null);
    try {
      const response = await fetch("/api/zotero/status", { cache: "no-store" });
      if (!response.ok) throw new Error("Zotero 检测请求失败。");
      setZoteroStatus((await response.json()) as ZoteroStatusResponse);
    } catch (error) {
      setZoteroError(error instanceof Error ? error.message : "Zotero 检测失败。");
    } finally {
      setTestingZotero(false);
    }
  }

  function applyAiPreset(provider: string) {
    setAiConnectionTouched(true);
    const preset = status?.presets?.find((item) => item.provider === provider);
    setAiConnection((current) => ({
      ...current,
      provider,
      baseUrl: preset?.baseUrl ?? "",
      model: preset?.model ?? "",
    }));
    setAiTest(null);
  }

  return (
    <>
      <PageHeader eyebrow="系统设置" title="设置" description="这里负责检查真实 AI、OCR、术语表、引用格式和导出能力。演示前建议先确认 AI 状态是否为“真实 AI 可用”。" />

      <Panel className={`mb-5 p-4 ${status?.ai.configured ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f0d698] bg-[#fffaf0]"}`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={status?.ai.configured ? "green" : "amber"}>{status?.ai.configured ? "真实 AI 已配置" : "当前可能是本地规则 / mock"}</Badge>
              <span className="text-sm font-semibold text-[#18212f]">{status?.ai.provider ?? "mock"} · {status?.ai.model ?? "mock-literature-mvp"}</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-[#475467]">
              {status?.ai.configured
                ? "文献精读、翻译和改写会优先调用真实模型；如果模型报错，系统会在结果里标明回退原因。"
                : status?.ai.reason || "还没有检测到可用 API Key。没有真实 AI 时，系统只能用本地规则做基础整理，质量会明显下降。"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={testAiConnection} disabled={testingAi || testingAllAi}>
              {testingAi ? "正在测试" : "测试当前模型"}
            </Button>
            <Button type="button" onClick={testAllAiConnections} disabled={testingAi || testingAllAi}>
              {testingAllAi ? "正在检测" : "检测所有模型"}
            </Button>
          </div>
        </div>
      </Panel>

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel>
          <PanelHeader title="术语表" />
          <form onSubmit={addTerm} className="space-y-3 p-4">
            <Field label="原文术语">
              <Input name="sourceTerm" required placeholder="urban spatial structure" />
            </Field>
            <Field label="固定译法">
              <Input name="targetTerm" required placeholder="城市空间结构" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="源语言">
                <Select name="sourceLang" defaultValue="en">
                  <option value="en">English</option>
                  <option value="zh">中文</option>
                </Select>
              </Field>
              <Field label="目标语言">
                <Select name="targetLang" defaultValue="zh">
                  <option value="zh">中文</option>
                  <option value="en">English</option>
                </Select>
              </Field>
            </div>
            <Field label="备注">
              <Input name="note" />
            </Field>
            <Button disabled={busy} className="w-full">
              <Plus className="h-4 w-4" aria-hidden />
              保存术语
            </Button>
          </form>
          <div className="divide-y divide-[#e4e7e2]">
            {terms.map((term) => (
              <div key={term.id} className="px-4 py-3 text-sm">
                <div className="font-medium text-[#18212f]">{term.sourceTerm}</div>
                <div className="mt-1 text-[#667085]">{term.targetTerm}</div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="引用格式模板" />
          <form onSubmit={addStyle} className="space-y-3 p-4">
            <Field label="名称">
              <Input name="name" required placeholder="Journal Custom" />
            </Field>
            <Field label="类型">
              <Input name="styleType" defaultValue="custom" />
            </Field>
            <Field label="模板">
              <Textarea name="template" rows={5} required placeholder="{{authors}} ({{year}}). {{title}}. {{journal}}." />
            </Field>
            <Button disabled={busy} variant="secondary" className="w-full">
              <Plus className="h-4 w-4" aria-hidden />
              保存模板
            </Button>
          </form>
          <div className="divide-y divide-[#e4e7e2]">
            {styles.map((style) => (
              <div key={style.id} className="px-4 py-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-[#18212f]">{style.name}</span>
                  {style.isDefault ? <Badge tone="green">默认</Badge> : null}
                </div>
                <div className="mt-1 text-[#667085]">{style.template}</div>
              </div>
            ))}
          </div>
        </Panel>

        <div className="space-y-5">
          <Panel>
            <PanelHeader title="AI 接口配置" />
            <div className="space-y-3 p-4">
              <Field label="Provider">
                <Input value={status?.ai.provider ?? "mock"} readOnly />
              </Field>
              <Field label="Model">
                <Input value={status?.ai.model ?? "mock-literature-mvp"} readOnly />
              </Field>
              <Field label="Base URL">
                <Input value={status?.ai.baseUrl || "未配置"} readOnly />
              </Field>
              <div className={`rounded-md p-3 text-xs leading-5 ${status?.ai.configured ? "bg-[#eef6f3] text-[#0f766e]" : "bg-[#fff8e6] text-[#92400e]"}`}>
                <Settings2 className="mr-1 inline h-3.5 w-3.5" aria-hidden />
                {status?.ai.configured ? "已接入真实 AI Provider。API Key 只从服务器环境变量读取，不会暴露到前端。" : status?.ai.reason || "当前使用本地规则和 mock 回退。"}
              </div>
              <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
                <div className="text-sm font-semibold text-[#18212f]">临时测试其它模型</div>
                <p className="mt-1 text-xs leading-5 text-[#667085]">这里不会保存 Key，只用于判断哪一个接口在你当前网络下能连通。测试通过后，再把对应配置写入 `.env`。</p>
                <div className="mt-3 grid gap-3">
                  <Field label="厂商">
                    <Select value={aiConnection.provider} onChange={(event) => applyAiPreset(event.target.value)}>
                      {(status?.presets ?? []).map((preset) => (
                        <option key={preset.provider} value={preset.provider}>
                          {preset.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Base URL">
                    <Input
                      value={aiConnection.baseUrl}
                      onChange={(event) => {
                        setAiConnectionTouched(true);
                        setAiConnection((current) => ({ ...current, baseUrl: event.target.value }));
                      }}
                      placeholder="https://api.deepseek.com/v1"
                    />
                  </Field>
                  <Field label="Model">
                    <Input
                      value={aiConnection.model}
                      onChange={(event) => {
                        setAiConnectionTouched(true);
                        setAiConnection((current) => ({ ...current, model: event.target.value }));
                      }}
                      placeholder="deepseek-chat"
                    />
                  </Field>
                  <Field label="API Key（只临时测试，不保存）">
                    <Input
                      value={aiConnection.apiKey}
                      onChange={(event) => {
                        setAiConnectionTouched(true);
                        setAiConnection((current) => ({ ...current, apiKey: event.target.value }));
                      }}
                      type="password"
                      placeholder="sk-..."
                    />
                  </Field>
                </div>
                {status?.presets?.find((preset) => preset.provider === aiConnection.provider)?.note ? (
                  <div className="mt-2 rounded-md bg-white px-3 py-2 text-xs leading-5 text-[#667085]">{status.presets.find((preset) => preset.provider === aiConnection.provider)?.note}</div>
                ) : null}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button type="button" variant="secondary" onClick={testAiConnection} disabled={testingAi || testingAllAi} className="w-full">
                  {testingAi ? "正在测试连接" : "测试当前配置"}
                </Button>
                <Button type="button" onClick={testAllAiConnections} disabled={testingAi || testingAllAi} className="w-full">
                  {testingAllAi ? "正在检测模型" : "检测所有模型"}
                </Button>
              </div>
              {aiTest ? (
                <div className={`rounded-md border p-3 text-xs leading-5 ${aiTest.ok ? "border-[#b9dcd4] bg-[#eef6f3] text-[#0f766e]" : "border-[#fedf89] bg-[#fff8e6] text-[#92400e]"}`}>
                  <div className="font-semibold">{aiTest.ok ? "真实 AI 可用" : "真实 AI 暂不可用"}</div>
                  <div className="mt-1">{aiTest.message}</div>
                  {aiTest.diagnosis ? <div className="mt-1">诊断：{aiTest.diagnosis}</div> : null}
                  {aiTest.provider ? <div className="mt-1">测试接口：{aiTest.provider}:{aiTest.model}</div> : null}
                </div>
              ) : null}
              {aiTestAll ? (
                <div className={`rounded-md border p-3 text-xs leading-5 ${aiTestAll.preferred ? "border-[#b9dcd4] bg-[#eef6f3] text-[#0f766e]" : "border-[#fedf89] bg-[#fff8e6] text-[#92400e]"}`}>
                  <div className="font-semibold">{aiTestAll.preferred ? "已找到可用模型" : "没有可用模型"}</div>
                  <div className="mt-1">{aiTestAll.message}</div>
                  <div className="mt-3 space-y-2">
                    {aiTestAll.results.map((item) => (
                      <div key={`${item.provider}-${item.model}-${item.baseUrl}`} className="rounded-md bg-white px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={item.ok ? "green" : item.configured ? "amber" : "red"}>{item.ok ? "可用" : item.configured ? "失败" : "未配置"}</Badge>
                          <span className="font-medium text-[#18212f]">
                            {item.provider}:{item.model}
                          </span>
                        </div>
                        <div className="mt-1 text-[#667085]">{item.message}</div>
                        {item.diagnosis ? <div className="mt-1 text-[#92400e]">诊断：{item.diagnosis}</div> : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="rounded-md bg-[#f8faf7] p-3 text-xs leading-5 text-[#667085]">
                环境变量：`AI_SERVICE_PROVIDER`、`AI_MODEL`、`AI_API_KEY` 或各厂商专用 Key。未配置时应用仍可运行。
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="OCR 运行状态" />
            <div className="space-y-3 p-4 text-sm text-[#344054]">
              <div className="flex items-center justify-between">
                <span>PDF 转图片工具 pdftoppm</span>
                <Badge tone={status?.ocr.pdftoppm ? "green" : "amber"}>{status?.ocr.pdftoppm ? "可用" : "未检测到"}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>Tesseract.js</span>
                <Badge tone={status?.ocr.tesseractJs ? "green" : "amber"}>{status?.ocr.tesseractJs ? "可用" : "未检测到"}</Badge>
              </div>
              <div className="rounded-md bg-[#f8faf7] p-3 text-xs leading-5 text-[#667085]">
                默认语言：{status?.ocr.defaultLanguage ?? "eng+chi_sim"}；单次最多 OCR {status?.ocr.maxPages ?? 5} 页。扫描版全文 OCR 可在文献详情页手动触发。
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title="Zotero 题录同步"
              action={
                <Button type="button" variant="secondary" onClick={testZoteroConnection} disabled={testingZotero}>
                  <RefreshCw className={`h-4 w-4 ${testingZotero ? "animate-spin" : ""}`} aria-hidden />
                  {testingZotero ? "检测中" : "检测"}
                </Button>
              }
            />
            <div className="space-y-3 p-4 text-sm text-[#344054]">
              <ZoteroStatusLine
                label="本机 Zotero"
                ok={Boolean(zoteroStatus?.local.ok)}
                configured={Boolean(zoteroStatus?.local.configured)}
                message={zoteroStatus?.local.message ?? "尚未检测。打开 Zotero Desktop 后点击检测。"}
              />
              <ZoteroStatusLine
                label="Web API 写入"
                ok={Boolean(zoteroStatus?.web.ok)}
                configured={Boolean(zoteroStatus?.web.configured)}
                message={zoteroStatus?.web.message ?? "未检测。配置 ZOTERO_API_KEY 和 ZOTERO_USER_ID 后可写入题录。"}
              />
              {zoteroError ? <div className="rounded-md border border-[#fed7aa] bg-[#fff8e6] p-3 text-xs leading-5 text-[#92400e]">{zoteroError}</div> : null}
              <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3 text-xs leading-5 text-[#667085]">
                {zoteroStatus?.nextAction ?? "当前先支持 BibTeX/RIS 导出和题录同步预览；写入 Zotero 需要配置 Web API Key。"}
                <br />
                环境变量：`ZOTERO_LOCAL_API_URL`、`ZOTERO_LIBRARY_TYPE`、`ZOTERO_USER_ID` 或 `ZOTERO_LIBRARY_ID`、`ZOTERO_API_KEY`。
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="数据导出" />
            <div className="space-y-3 p-4 text-sm">
              <ExportLink href="/api/export/word" icon={<FileText className="h-4 w-4" aria-hidden />} title="Word 兼容综述素材" description="把文献矩阵、APA、GB/T 7714 和引用完整性检查合成一份 Markdown，可直接粘到 Word 再加工。" />
              <ExportLink href="/api/export/matrix" icon={<Download className="h-4 w-4" aria-hidden />} title="文献矩阵 CSV" description="适合放进 Excel，按主题、方法、理论、结论继续筛选和对比。" />
              <ExportLink href="/api/export/bibtex" icon={<Download className="h-4 w-4" aria-hidden />} title="参考文献 BibTeX" description="适合 Zotero、LaTeX 和其他文献管理工具；会尽量带上摘要和关键词。" />
              <ExportLink href="/api/export/ris" icon={<Download className="h-4 w-4" aria-hidden />} title="参考文献 RIS" description="适合 EndNote、Zotero、NoteExpress 等工具迁移。" />
              <ExportLink href="/api/export/evidence" icon={<KeyRound className="h-4 w-4" aria-hidden />} title="证据链 Markdown" description="导出观点、原文、中文解释和适用位置，适合写综述前集中复核。" />
              <ExportLink href="/api/export/excerpts" icon={<FileText className="h-4 w-4" aria-hidden />} title="摘录 Markdown" description="只导出原文摘录和备注，适合做个人阅读笔记备份。" />
              <div className="rounded-md bg-[#fff8e6] p-3 text-xs leading-5 text-[#92400e]">正式 .docx、Word 插件和完整 CSL 样式属于下一阶段；当前先保证本地导出内容可读、可迁移、可复核。</div>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}

function ZoteroStatusLine({ label, ok, configured, message }: { label: string; ok: boolean; configured: boolean; message: string }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-white p-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="font-medium text-[#18212f]">{label}</span>
        <Badge tone={ok ? "green" : configured ? "amber" : "neutral"}>{ok ? "可用" : configured ? "待连接" : "未配置"}</Badge>
      </div>
      <p className="text-xs leading-5 text-[#667085]">{message}</p>
    </div>
  );
}

function connectionFromStatus(status: AiStatus, current: { provider: string; baseUrl: string; model: string; apiKey: string }) {
  const provider = status.ai.provider && status.ai.provider !== "mock" ? status.ai.provider : "deepseek";
  const preset = status.presets?.find((item) => item.provider === provider);
  return {
    ...current,
    provider,
    baseUrl: status.ai.baseUrl || preset?.baseUrl || current.baseUrl,
    model: status.ai.model || preset?.model || current.model,
  };
}

function ExportLink({ href, icon, title, description }: { href: string; icon: ReactNode; title: string; description: string }) {
  return (
    <a href={href} className="block rounded-md border border-[#d9ded7] bg-white p-3 transition hover:border-[#0f766e] hover:bg-[#f3faf7]">
      <div className="flex items-center gap-2 font-medium text-[#18212f]">
        {icon}
        {title}
      </div>
      <p className="mt-1 text-xs leading-5 text-[#667085]">{description}</p>
    </a>
  );
}
