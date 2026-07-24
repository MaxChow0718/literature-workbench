"use client";

import Link from "next/link";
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

type ZoteroImportItem = {
  key: string;
  title: string;
  authors: string[];
  journal?: string;
  year?: number;
  doi?: string;
  localPaperId?: string | null;
};

type ZoteroImportResponse = {
  ok?: boolean;
  configured?: boolean;
  source?: "web" | "local" | "none";
  items?: ZoteroImportItem[];
  message?: string;
  error?: string;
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
  const [zoteroPull, setZoteroPull] = useState<ZoteroImportResponse | null>(null);
  const [pullingZotero, setPullingZotero] = useState(false);
  const [zoteroActionKey, setZoteroActionKey] = useState<string | null>(null);
  const [zoteroNotice, setZoteroNotice] = useState<string | null>(null);

  const load = async () => {
    const [termRes, styleRes, statusRes, zoteroRes] = await Promise.all([
      fetch("/api/settings/glossary"),
      fetch("/api/settings/citation-styles"),
      fetch("/api/settings/ai-status", { cache: "no-store" }),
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
      fetch("/api/settings/ai-status", { cache: "no-store" }),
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

  useEffect(() => {
    const openHashTarget = () => {
      const id = window.location.hash.slice(1);
      if (!id) return;
      const target = document.getElementById(id);
      if (!target) return;
      if (target instanceof HTMLDetailsElement) target.open = true;
      const parentDisclosure = target.closest("details");
      if (parentDisclosure instanceof HTMLDetailsElement) parentDisclosure.open = true;
      window.requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "start" }));
    };

    openHashTarget();
    window.addEventListener("hashchange", openHashTarget);
    return () => window.removeEventListener("hashchange", openHashTarget);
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

  async function previewZoteroItems() {
    setPullingZotero(true);
    setZoteroNotice(null);
    try {
      const response = await fetch("/api/zotero/import", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as ZoteroImportResponse;
      if (!response.ok) throw new Error(payload.error || "读取 Zotero 题录失败。");
      setZoteroPull(payload);
    } catch (error) {
      setZoteroPull({ ok: false, source: "none", items: [], message: error instanceof Error ? error.message : "读取 Zotero 题录失败。" });
    } finally {
      setPullingZotero(false);
    }
  }

  async function pullZoteroItem(item: ZoteroImportItem, mode: "import" | "update") {
    setZoteroActionKey(item.key);
    setZoteroNotice(null);
    try {
      const response = await fetch("/api/zotero/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: item.key, mode }),
      });
      const payload = (await response.json().catch(() => ({}))) as { paperId?: string; message?: string; error?: string };
      if (!response.ok) throw new Error(payload.error || "Zotero 题录同步失败。");
      setZoteroNotice(payload.message || "Zotero 题录已同步。 ");
      if (payload.paperId) {
        setZoteroPull((current) => current ? {
          ...current,
          items: current.items?.map((candidate) => candidate.key === item.key ? { ...candidate, localPaperId: payload.paperId } : candidate),
        } : current);
      }
    } catch (error) {
      setZoteroNotice(error instanceof Error ? error.message : "Zotero 题录同步失败。");
    } finally {
      setZoteroActionKey(null);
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
      <PageHeader eyebrow="系统设置" title="设置" description="集中管理 AI、OCR、术语、引用与导出。开始精读前先确认真实 AI 是否可用。" />

      <Panel className={`lw-command-deck mb-5 p-5 pl-6 ${status?.ai.configured ? "border-[#bfe8d8]" : "border-[#f0d698]"}`}>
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

      <div className="space-y-3">
        <details className="lw-disclosure">
          <summary>
            <span>翻译术语与引用模板</span>
            <span className="text-xs font-medium text-[#667085]">{terms.length} 条术语 · {styles.length} 个模板</span>
          </summary>
          <div className="grid gap-4 p-4 xl:grid-cols-2">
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
          </div>
        </details>

        <details id="ai-settings" className="lw-disclosure scroll-mt-24">
          <summary>
            <span>AI 模型配置</span>
            <Badge tone={status?.ai.configured ? "green" : "amber"}>{status?.ai.configured ? "已连接" : "待配置"}</Badge>
          </summary>
          <div className="p-4">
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
          </div>
        </details>

        <details className="lw-disclosure">
          <summary>
            <span>OCR 与 Zotero</span>
            <span className="flex flex-wrap items-center gap-2">
              <Badge tone={status?.ocr.pdftoppm && status?.ocr.tesseractJs ? "green" : "amber"}>
                {status?.ocr.pdftoppm && status?.ocr.tesseractJs ? "OCR 可用" : "OCR 待检查"}
              </Badge>
              <Badge tone={zoteroStatus?.local.ok || zoteroStatus?.web.ok ? "green" : "neutral"}>
                {zoteroStatus?.local.ok || zoteroStatus?.web.ok ? "Zotero 已连接" : "Zotero 按需配置"}
              </Badge>
            </span>
          </summary>
          <div className="grid gap-4 p-4 xl:grid-cols-2">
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

            <Panel id="zotero-settings" className="scroll-mt-24">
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
                label="Web API 双向同步"
                ok={Boolean(zoteroStatus?.web.ok)}
                configured={Boolean(zoteroStatus?.web.configured)}
                message={zoteroStatus?.web.message ?? "未检测。配置 ZOTERO_API_KEY 和 ZOTERO_USER_ID 后可读取并回写题录。"}
              />
              {zoteroError ? <div className="rounded-md border border-[#fed7aa] bg-[#fff8e6] p-3 text-xs leading-5 text-[#92400e]">{zoteroError}</div> : null}
              <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3 text-xs leading-5 text-[#667085]">
                {zoteroStatus?.nextAction ?? "打开 Zotero Desktop 可读取本地题录；配置 Web API 后可读取并回写云端题录。"}
                <br />
                环境变量：`ZOTERO_LOCAL_API_URL`、`ZOTERO_LIBRARY_TYPE`、`ZOTERO_USER_ID` 或 `ZOTERO_LIBRARY_ID`、`ZOTERO_API_KEY`。
              </div>
              <div className="border-t border-[#e4e7e2] pt-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold text-[#18212f]">从 Zotero 取回题录</p>
                    <p className="mt-1 text-xs leading-5 text-[#667085]">先预览最近题录，再逐条导入或更新。本地 PDF、摘录和知识网络不会被覆盖。</p>
                  </div>
                  <Button type="button" variant="secondary" onClick={() => void previewZoteroItems()} disabled={pullingZotero}>
                    <Download className="h-4 w-4" aria-hidden />
                    {pullingZotero ? "读取中" : zoteroPull ? "刷新预览" : "预览题录"}
                  </Button>
                </div>
                {zoteroPull ? (
                  <div className="mt-3">
                    <div className={`rounded-md border px-3 py-2 text-xs leading-5 ${zoteroPull.ok ? "border-[#bfe8d8] bg-[#f0fbf6] text-[#0f766e]" : "border-[#fed7aa] bg-[#fff8e6] text-[#92400e]"}`}>
                      {zoteroPull.message}
                    </div>
                    {zoteroPull.items?.length ? (
                      <div className="mt-2 divide-y divide-[#e4e7e2] border-y border-[#e4e7e2]">
                        {zoteroPull.items.map((item) => (
                          <div key={item.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold leading-5 text-[#18212f]">{item.title}</p>
                              <p className="mt-1 text-xs leading-5 text-[#667085]">{[item.authors?.slice(0, 3).join("、"), item.year, item.journal].filter(Boolean).join(" · ") || "题录信息待补"}</p>
                            </div>
                            <div className="flex shrink-0 flex-wrap gap-2">
                              {item.localPaperId ? (
                                <>
                                  <Link href={`/papers/${item.localPaperId}`} className="inline-flex min-h-9 items-center rounded-md px-3 py-2 text-sm font-semibold text-[#0f766e] hover:bg-[#eef8f5]">打开本地</Link>
                                  <Button type="button" variant="secondary" onClick={() => void pullZoteroItem(item, "update")} disabled={zoteroActionKey === item.key}>
                                    {zoteroActionKey === item.key ? "更新中" : "用 Zotero 更新"}
                                  </Button>
                                </>
                              ) : (
                                <Button type="button" variant="secondary" onClick={() => void pullZoteroItem(item, "import")} disabled={zoteroActionKey === item.key}>
                                  {zoteroActionKey === item.key ? "导入中" : "加入文献库"}
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {zoteroNotice ? <p className="mt-2 text-xs leading-5 text-[#0f766e]">{zoteroNotice}</p> : null}
                  </div>
                ) : null}
              </div>
            </div>
            </Panel>
          </div>
        </details>

        <details className="lw-disclosure">
          <summary>
            <span>数据导出</span>
            <span className="text-xs font-medium text-[#667085]">Word、CSV、BibTeX、RIS 与 Markdown</span>
          </summary>
          <div className="p-4">
            <Panel>
            <PanelHeader title="数据导出" />
            <div className="space-y-3 p-4 text-sm">
              <ExportLink href="/api/export/word" icon={<FileText className="h-4 w-4" aria-hidden />} title="Word 原生引用文档" description="导出正式 .docx，内含 Word 来源列表、可更新引用字段、参考文献字段和逐篇综述素材。" />
              <ExportLink href="/api/export/word?format=markdown" icon={<FileText className="h-4 w-4" aria-hidden />} title="综述素材 Markdown" description="保留可迁移的纯文本版本，适合继续放进 Obsidian、Notion 或版本管理。" />
              <ExportLink href="/api/export/matrix" icon={<Download className="h-4 w-4" aria-hidden />} title="文献矩阵 CSV" description="适合放进 Excel，按主题、方法、理论、结论继续筛选和对比。" />
              <ExportLink href="/api/export/bibtex" icon={<Download className="h-4 w-4" aria-hidden />} title="参考文献 BibTeX" description="适合 Zotero、LaTeX 和其他文献管理工具；会尽量带上摘要和关键词。" />
              <ExportLink href="/api/export/ris" icon={<Download className="h-4 w-4" aria-hidden />} title="参考文献 RIS" description="适合 EndNote、Zotero、NoteExpress 等工具迁移。" />
              <ExportLink href="/api/export/evidence" icon={<KeyRound className="h-4 w-4" aria-hidden />} title="证据链 Markdown" description="导出观点、原文、中文解释和适用位置，适合写综述前集中复核。" />
              <ExportLink href="/api/export/excerpts" icon={<FileText className="h-4 w-4" aria-hidden />} title="摘录 Markdown" description="只导出原文摘录和备注，适合做个人阅读笔记备份。" />
              <div className="rounded-md bg-[#f8faf7] p-3 text-xs leading-5 text-[#667085]">Word 文档使用 Word 原生引用字段；需要 Zotero 动态引用时，请先同步题录，再在 Word 中使用 Zotero 官方插件插入引用。两类引用域不要混用。</div>
            </div>
            </Panel>
          </div>
        </details>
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
