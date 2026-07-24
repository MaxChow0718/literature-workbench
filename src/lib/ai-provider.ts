import { recordAiTaskRun, type AiUsage, type TaskTraceContext } from "@/lib/task-observability";

export type AiProviderName = "mock" | "openai" | "deepseek" | "qwen" | "zhipu" | "compatible";

export type AiProviderConfig = {
  provider: AiProviderName;
  configured: boolean;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxInputChars: number;
  reason?: string;
};

export type AiProviderPreset = {
  provider: Exclude<AiProviderName, "mock">;
  label: string;
  baseUrl: string;
  model: string;
  keyEnv: string;
  baseEnv: string;
  modelEnv: string;
  note: string;
};

export type AiProviderTestInput = {
  provider?: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  timeoutMs?: number;
};

export type AiProviderTestResult = {
  ok: boolean;
  provider: AiProviderName;
  model: string;
  baseUrl: string;
  configured: boolean;
  message: string;
  diagnosis?: string;
  sample?: string;
};

type ProviderRuntime = AiProviderConfig & {
  apiKey?: string;
};

export type AiJsonResult<T> =
  | {
      ok: true;
      provider: AiProviderName;
      model: string;
      data: T;
      rawText: string;
      usage?: AiUsage;
      telemetry?: AiRunTelemetry;
    }
  | {
      ok: false;
      provider: AiProviderName;
      model: string;
      error: string;
      errorCode?: string;
      rawText?: string;
      usage?: AiUsage;
      retryableWithFallback?: boolean;
      telemetry?: AiRunTelemetry;
    };

export type AiRunTelemetry = {
  taskRunId: string | null;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  tokenSource: string;
  costMicros: number | null;
  currency: string;
  skillName: string;
  skillVersion: string;
  workflowVersion: string;
  promptVersion: string;
};

export type AiJsonRequest = {
  task: string;
  system?: string;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  trace?: TaskTraceContext;
};

const DEFAULT_SYSTEM_PROMPT = [
  "你是一个严谨的科研文献处理助手。",
  "只基于用户提供的文本生成结构化结果。",
  "不要编造 DOI、页码、作者、期刊、数据、结论或参考文献。",
  "如果原文证据不足，用“待人工确认”或空字符串表示。",
  "所有输出必须是合法 JSON，不要使用 Markdown 代码块。",
].join("\n");

export function getAiProviderStatus(): AiProviderConfig {
  const runtime = getAiRuntime();
  return {
    provider: runtime.provider,
    configured: runtime.configured,
    baseUrl: runtime.baseUrl,
    model: runtime.model,
    timeoutMs: runtime.timeoutMs,
    maxInputChars: runtime.maxInputChars,
    reason: runtime.reason,
  };
}

export function getAiProviderPresets(): AiProviderPreset[] {
  return [
    {
      provider: "openai",
      label: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4.1-mini",
      keyEnv: "OPENAI_API_KEY",
      baseEnv: "OPENAI_BASE_URL",
      modelEnv: "OPENAI_MODEL",
      note: "适合网络可直连 OpenAI 的环境；若超时，优先换成兼容代理或国内模型。",
    },
    {
      provider: "deepseek",
      label: "DeepSeek",
      baseUrl: "https://api.deepseek.com/v1",
      model: "deepseek-chat",
      keyEnv: "DEEPSEEK_API_KEY",
      baseEnv: "DEEPSEEK_BASE_URL",
      modelEnv: "DEEPSEEK_MODEL",
      note: "国内网络通常更容易连通，适合先跑翻译、摘要和精读卡片。",
    },
    {
      provider: "qwen",
      label: "通义千问兼容模式",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      model: "qwen-plus",
      keyEnv: "QWEN_API_KEY",
      baseEnv: "QWEN_BASE_URL",
      modelEnv: "QWEN_MODEL",
      note: "使用 OpenAI-compatible 接口；适合中文解释和中文综述素材。",
    },
    {
      provider: "zhipu",
      label: "智谱 GLM",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      model: "glm-4-flash",
      keyEnv: "ZHIPU_API_KEY",
      baseEnv: "ZHIPU_BASE_URL",
      modelEnv: "ZHIPU_MODEL",
      note: "轻量测试和中文任务可用；复杂精读建议后续换更强模型。",
    },
    {
      provider: "compatible",
      label: "自定义兼容接口",
      baseUrl: "",
      model: "",
      keyEnv: "AI_API_KEY",
      baseEnv: "AI_BASE_URL",
      modelEnv: "AI_MODEL",
      note: "用于代理、私有网关或其它 OpenAI-compatible 服务。",
    },
  ];
}

export async function testAiProviderConnection(input: AiProviderTestInput = {}): Promise<AiProviderTestResult> {
  const runtime = buildTestRuntime(input);
  if (!runtime.configured || !runtime.apiKey) {
    return {
      ok: false,
      provider: runtime.provider,
      model: runtime.model,
      baseUrl: runtime.baseUrl,
      configured: false,
      message: runtime.reason || "未配置 API Key、Base URL 或模型名称。",
      diagnosis: "先补齐 Key、Base URL 和 Model，再测试连接。",
    };
  }

  const controller = new AbortController();
  const timeoutMs = input.timeoutMs && input.timeoutMs > 0 ? Math.min(input.timeoutMs, 30_000) : Math.min(runtime.timeoutMs, 15_000);
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${runtime.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${runtime.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: runtime.model,
        messages: [
          { role: "system", content: "You are a JSON-only connection tester. Return valid JSON." },
          { role: "user", content: 'Return {"ok":true,"message":"connected"} and nothing else.' },
        ],
        temperature: 0,
        response_format: { type: "json_object" },
        ...completionTokenField(runtime.model, 80),
      }),
      signal: controller.signal,
    });

    const payload = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = payload.choices?.[0]?.message?.content?.trim() || "";
    if (!response.ok) {
      const message = payload.error?.message || `HTTP ${response.status}`;
      return {
        ok: false,
        provider: runtime.provider,
        model: runtime.model,
        baseUrl: runtime.baseUrl,
        configured: true,
        message,
        diagnosis: diagnoseAiConnectionProblem(message),
      };
    }

    return {
      ok: true,
      provider: runtime.provider,
      model: runtime.model,
      baseUrl: runtime.baseUrl,
      configured: true,
      message: "真实 AI 连接正常，翻译、摘要和精读可以调用模型。",
      sample: rawText,
    };
  } catch (error) {
    const message = describeAiError(error);
    return {
      ok: false,
      provider: runtime.provider,
      model: runtime.model,
      baseUrl: runtime.baseUrl,
      configured: true,
      message,
      diagnosis: diagnoseAiConnectionProblem(message),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function testConfiguredAiProviders() {
  const explicitProvider = normalizeProvider(process.env.AI_SERVICE_PROVIDER);
  const orderedProviders = uniqueProviders([
    explicitProvider && explicitProvider !== "mock" ? explicitProvider : undefined,
    "compatible",
    "openai",
    "deepseek",
    "qwen",
    "zhipu",
  ]);

  const results: AiProviderTestResult[] = [];
  for (const provider of orderedProviders) {
    results.push(await testAiProviderConnection({ provider, timeoutMs: 12_000 }));
  }

  const preferred = results.find((result) => result.ok) || null;
  return {
    preferred,
    results,
    message: preferred
      ? `已找到可用模型：${preferred.provider}:${preferred.model}。`
      : "没有找到可用的真实 AI 模型。请优先补一个国内可访问模型的 Key，或配置可访问的 OpenAI-compatible 代理。",
  };
}

export async function runAiJson<T>(request: AiJsonRequest): Promise<AiJsonResult<T>> {
  const startedAt = Date.now();
  const runtimes = getAiRuntimeCandidates();
  const activeRuntime = runtimes[0] || getAiRuntime();
  const attemptedErrors: string[] = [];
  let lastFailure: Extract<AiJsonResult<T>, { ok: false }> | null = null;

  for (const runtime of runtimes) {
    if (!runtime.configured || !runtime.apiKey) {
      attemptedErrors.push(`${runtime.provider}:${runtime.model} - ${runtime.reason || "未配置 API Key"}`);
      continue;
    }

    const result = await executeAiJsonRequest<T>(runtime, request);
    if (result.ok) {
      const recorded = await recordAiTaskRun({
        taskType: request.task,
        status: "success",
        provider: result.provider,
        model: result.model,
        prompt: request.prompt,
        outputText: result.rawText,
        usage: result.usage,
        durationMs: Date.now() - startedAt,
        trace: request.trace,
        attempts: attemptedErrors,
      });
      return {
        ...result,
        telemetry: {
          taskRunId: recorded.id,
          durationMs: Date.now() - startedAt,
          inputTokens: recorded.usage.inputTokens,
          outputTokens: recorded.usage.outputTokens,
          tokenSource: recorded.usage.source,
          costMicros: recorded.costMicros,
          currency: recorded.currency,
          ...recorded.versions,
        },
      };
    }
    attemptedErrors.push(`${runtime.provider}:${runtime.model} - ${result.error}`);
    lastFailure = result;
    if (result.retryableWithFallback === false) {
      return recordFailedAiResult(request, result, attemptedErrors, startedAt);
    }
  }

  const error = attemptedErrors.length ? `所有已配置 AI 都不可用：${attemptedErrors.join("；")}` : activeRuntime.reason || "未配置真实 AI Provider，已使用本地规则回退。";
  const provider = lastFailure?.provider || activeRuntime.provider;
  const model = lastFailure?.model || activeRuntime.model;
  const recorded = await recordAiTaskRun({
    taskType: request.task,
    status: "failed",
    provider,
    model,
    prompt: request.prompt,
    outputText: lastFailure?.rawText,
    usage: lastFailure?.usage,
    durationMs: Date.now() - startedAt,
    errorCode: lastFailure?.errorCode || "AI_PROVIDER_UNAVAILABLE",
    trace: request.trace,
    attempts: attemptedErrors,
  });
  return {
    ok: false,
    provider,
    model,
    error,
    errorCode: lastFailure?.errorCode || "AI_PROVIDER_UNAVAILABLE",
    rawText: lastFailure?.rawText,
    usage: lastFailure?.usage,
    telemetry: {
      taskRunId: recorded.id,
      durationMs: Date.now() - startedAt,
      inputTokens: recorded.usage.inputTokens,
      outputTokens: recorded.usage.outputTokens,
      tokenSource: recorded.usage.source,
      costMicros: recorded.costMicros,
      currency: recorded.currency,
      ...recorded.versions,
    },
  };
}

async function executeAiJsonRequest<T>(runtime: ProviderRuntime, request: AiJsonRequest): Promise<AiJsonResult<T>> {
  if (!runtime.configured || !runtime.apiKey) {
    return {
      ok: false,
      provider: runtime.provider,
      model: runtime.model,
      error: runtime.reason || "未配置真实 AI Provider，已使用本地规则回退。",
      errorCode: "AI_NOT_CONFIGURED",
      usage: { inputTokens: 0, outputTokens: 0, source: "provider" },
      retryableWithFallback: true,
    };
  }

  const controller = new AbortController();
  const timeoutMs = request.timeoutMs && request.timeoutMs > 0 ? Math.min(request.timeoutMs, runtime.timeoutMs) : runtime.timeoutMs;
  const prompt = trimForModel(request.prompt, runtime.maxInputChars);

  try {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(new Error(`AI 请求超时：${timeoutMs}ms`));
      }, timeoutMs);
    });
    const response = await Promise.race([
      fetch(`${runtime.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${runtime.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: runtime.model,
          messages: [
            { role: "system", content: request.system || DEFAULT_SYSTEM_PROMPT },
            { role: "user", content: prompt },
          ],
          temperature: request.temperature ?? 0.2,
          response_format: { type: "json_object" },
          ...completionTokenField(runtime.model, request.maxTokens ?? 1600),
        }),
        signal: controller.signal,
      }),
      timeoutPromise,
    ]).finally(() => {
      if (timeout) clearTimeout(timeout);
    });

    const payload = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
      choices?: Array<{ message?: { content?: string } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
        input_tokens?: number;
        output_tokens?: number;
      };
    };
    if (!response.ok) {
      return {
        ok: false,
        provider: runtime.provider,
        model: runtime.model,
        error: payload.error?.message || `AI 请求失败：HTTP ${response.status}`,
        errorCode: `AI_HTTP_${response.status}`,
        usage: { inputTokens: 0, outputTokens: 0, source: "provider" },
        retryableWithFallback: true,
      };
    }

    const rawText = payload.choices?.[0]?.message?.content?.trim() || "";
    const data = parseJsonObject<T>(rawText);
    if (!data) {
      return {
        ok: false,
        provider: runtime.provider,
        model: runtime.model,
        error: `AI 返回内容不是可解析 JSON。返回预览：${previewAiText(rawText)}`,
        errorCode: "AI_OUTPUT_INVALID_JSON",
        rawText,
        usage: {
          inputTokens: payload.usage?.prompt_tokens ?? payload.usage?.input_tokens,
          outputTokens: payload.usage?.completion_tokens ?? payload.usage?.output_tokens,
          totalTokens: payload.usage?.total_tokens,
          source: "provider",
        },
        retryableWithFallback: false,
      };
    }

    return {
      ok: true,
      provider: runtime.provider,
      model: runtime.model,
      data,
      rawText,
      usage: {
        inputTokens: payload.usage?.prompt_tokens ?? payload.usage?.input_tokens,
        outputTokens: payload.usage?.completion_tokens ?? payload.usage?.output_tokens,
        totalTokens: payload.usage?.total_tokens,
        source: "provider",
      },
    };
  } catch (error) {
    return {
      ok: false,
      provider: runtime.provider,
      model: runtime.model,
      error: describeAiError(error),
      errorCode: classifyAiRequestError(error),
      usage: {
        inputTokens: estimateAiTokens(prompt),
        outputTokens: 0,
        source: "estimated",
      },
      retryableWithFallback: true,
    };
  }
}

async function recordFailedAiResult<T>(
  request: AiJsonRequest,
  result: Extract<AiJsonResult<T>, { ok: false }>,
  attempts: string[],
  startedAt: number,
): Promise<AiJsonResult<T>> {
  const recorded = await recordAiTaskRun({
    taskType: request.task,
    status: "failed",
    provider: result.provider,
    model: result.model,
    prompt: request.prompt,
    outputText: result.rawText,
    usage: result.usage,
    durationMs: Date.now() - startedAt,
    errorCode: result.errorCode || "AI_REQUEST_FAILED",
    trace: request.trace,
    attempts,
  });
  return {
    ...result,
    telemetry: {
      taskRunId: recorded.id,
      durationMs: Date.now() - startedAt,
      inputTokens: recorded.usage.inputTokens,
      outputTokens: recorded.usage.outputTokens,
      tokenSource: recorded.usage.source,
      costMicros: recorded.costMicros,
      currency: recorded.currency,
      ...recorded.versions,
    },
  };
}

function getAiRuntimeCandidates() {
  const active = getAiRuntime();
  const candidates: ProviderRuntime[] = [active];
  for (const provider of uniqueProviders(["compatible", "openai", "deepseek", "qwen", "zhipu"])) {
    const candidate = buildTestRuntime({ provider });
    if (!candidate.configured || !candidate.apiKey) continue;
    const duplicate = candidates.some((item) => item.provider === candidate.provider && item.baseUrl === candidate.baseUrl && item.model === candidate.model);
    if (!duplicate) candidates.push(candidate);
  }
  return candidates;
}

function describeAiError(error: unknown) {
  if (!(error instanceof Error)) return "AI 请求异常";
  const cause = error.cause as { message?: string; code?: string } | undefined;
  const causeText = cause?.message || cause?.code;
  return causeText ? `${error.message}（${causeText}）` : error.message;
}

function classifyAiRequestError(error: unknown) {
  if (error instanceof Error && (error.name === "AbortError" || /timeout|超时/i.test(error.message))) return "AI_TIMEOUT";
  return "AI_REQUEST_FAILED";
}

function estimateAiTokens(value: string) {
  const chinese = value.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const other = Math.max(0, value.length - chinese);
  return Math.max(0, Math.ceil(chinese / 1.6 + other / 4));
}

function getAiRuntime(): ProviderRuntime {
  const explicitProvider = normalizeProvider(process.env.AI_SERVICE_PROVIDER);
  const provider =
    explicitProvider ||
    (readEnv("AI_API_KEY") && readEnv("AI_BASE_URL") && readEnv("AI_MODEL")
      ? "compatible"
      : readEnv("OPENAI_API_KEY")
        ? "openai"
        : readEnv("DEEPSEEK_API_KEY")
          ? "deepseek"
          : readEnv("QWEN_API_KEY")
            ? "qwen"
            : readEnv("ZHIPU_API_KEY")
              ? "zhipu"
              : "mock");

  if (provider === "mock") {
    return {
      provider,
      configured: false,
      baseUrl: "",
      model: "mock-literature-mvp",
      timeoutMs: numberEnv("AI_TIMEOUT_MS", 60_000),
      maxInputChars: numberEnv("AI_MAX_INPUT_CHARS", 18_000),
      reason: "AI_SERVICE_PROVIDER=mock 或未配置 API Key。",
    };
  }

  const providerDefaults = defaultsForProvider(provider);
  const apiKey = resolveApiKey(provider, providerDefaults);
  const baseUrl = resolveBaseUrl(provider, providerDefaults);
  const model = resolveModel(provider, providerDefaults);

  return {
    provider,
    configured: Boolean(apiKey && baseUrl && model),
    apiKey,
    baseUrl,
    model,
    timeoutMs: numberEnv("AI_TIMEOUT_MS", 60_000),
    maxInputChars: numberEnv("AI_MAX_INPUT_CHARS", 18_000),
    reason: apiKey ? undefined : missingKeyReason(provider, providerDefaults),
  };
}

function buildTestRuntime(input: AiProviderTestInput): ProviderRuntime {
  const hasOverride = Boolean(input.provider || input.baseUrl || input.model || input.apiKey);
  if (!hasOverride) return getAiRuntime();

  const provider = normalizeProvider(input.provider) || "compatible";
  if (provider === "mock") {
    return {
      provider,
      configured: false,
      baseUrl: "",
      model: "mock-literature-mvp",
      timeoutMs: numberEnv("AI_TIMEOUT_MS", 60_000),
      maxInputChars: numberEnv("AI_MAX_INPUT_CHARS", 18_000),
      reason: "mock 模式不需要测试真实连接。",
    };
  }

  const providerDefaults = defaultsForProvider(provider);
  const apiKey = cleanSecret(input.apiKey) || resolveApiKey(provider, providerDefaults);
  const baseUrl = cleanEnvValue(input.baseUrl) || resolveBaseUrl(provider, providerDefaults);
  const model = cleanEnvValue(input.model) || resolveModel(provider, providerDefaults);
  return {
    provider,
    configured: Boolean(apiKey && baseUrl && model),
    apiKey,
    baseUrl,
    model,
    timeoutMs: numberEnv("AI_TIMEOUT_MS", 60_000),
    maxInputChars: numberEnv("AI_MAX_INPUT_CHARS", 18_000),
    reason: apiKey ? undefined : missingKeyReason(provider, providerDefaults),
  };
}

function missingKeyReason(provider: Exclude<AiProviderName, "mock">, providerDefaults: { keyEnv: string }) {
  if (provider === "compatible") return "缺少 AI_API_KEY。自定义兼容接口还需要同时填写 AI_BASE_URL 和 AI_MODEL。";
  if (provider === "openai") return "缺少 OPENAI_API_KEY 或 AI_API_KEY。";
  return `缺少 ${providerDefaults.keyEnv}。`;
}

function resolveApiKey(provider: Exclude<AiProviderName, "mock">, providerDefaults: { keyEnv: string }) {
  const providerKey = cleanSecret(process.env[providerDefaults.keyEnv]);
  if (providerKey) return providerKey;
  if (provider === "compatible" || provider === "openai") return cleanSecret(process.env.AI_API_KEY);
  return undefined;
}

function resolveBaseUrl(provider: Exclude<AiProviderName, "mock">, providerDefaults: { baseEnv: string; baseUrl: string }) {
  if (provider === "compatible") return readEnv("AI_BASE_URL") || readEnv(providerDefaults.baseEnv) || providerDefaults.baseUrl;
  return readEnv(providerDefaults.baseEnv) || providerDefaults.baseUrl;
}

function resolveModel(provider: Exclude<AiProviderName, "mock">, providerDefaults: { modelEnv: string; model: string }) {
  if (provider === "compatible") return readEnv("AI_MODEL") || readEnv(providerDefaults.modelEnv) || providerDefaults.model;
  return readEnv(providerDefaults.modelEnv) || providerDefaults.model;
}

function defaultsForProvider(provider: Exclude<AiProviderName, "mock">) {
  const defaults = {
    openai: {
      keyEnv: "OPENAI_API_KEY",
      baseEnv: "OPENAI_BASE_URL",
      modelEnv: "OPENAI_MODEL",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4.1-mini",
    },
    deepseek: {
      keyEnv: "DEEPSEEK_API_KEY",
      baseEnv: "DEEPSEEK_BASE_URL",
      modelEnv: "DEEPSEEK_MODEL",
      baseUrl: "https://api.deepseek.com/v1",
      model: "deepseek-chat",
    },
    qwen: {
      keyEnv: "QWEN_API_KEY",
      baseEnv: "QWEN_BASE_URL",
      modelEnv: "QWEN_MODEL",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      model: "qwen-plus",
    },
    zhipu: {
      keyEnv: "ZHIPU_API_KEY",
      baseEnv: "ZHIPU_BASE_URL",
      modelEnv: "ZHIPU_MODEL",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      model: "glm-4-flash",
    },
    compatible: {
      keyEnv: "AI_API_KEY",
      baseEnv: "AI_BASE_URL",
      modelEnv: "AI_MODEL",
      baseUrl: "",
      model: "",
    },
  } satisfies Record<Exclude<AiProviderName, "mock">, { keyEnv: string; baseEnv: string; modelEnv: string; baseUrl: string; model: string }>;
  return defaults[provider];
}

function normalizeProvider(value?: string | null): AiProviderName | undefined {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return undefined;
  if (["mock", "openai", "deepseek", "qwen", "zhipu", "compatible"].includes(normalized)) return normalized as AiProviderName;
  return undefined;
}

function uniqueProviders(values: Array<AiProviderName | undefined>) {
  const seen = new Set<AiProviderName>();
  const result: Exclude<AiProviderName, "mock">[] = [];
  for (const value of values) {
    if (!value || value === "mock" || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

function diagnoseAiConnectionProblem(message: string) {
  if (/timeout|timed out|Connect Timeout|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|network/i.test(message)) {
    return "当前网络无法访问这个 Base URL。建议换 DeepSeek、通义、智谱，或使用可访问的兼容代理地址。";
  }
  if (/401|unauthorized|authentication|invalid api key|incorrect api key|api key.*invalid|key.*invalid|permission/i.test(message)) {
    return "API Key 无效、过期或没有权限。请重新生成 Key，并确认复制完整。";
  }
  if (/404|model|not found|does not exist/i.test(message)) {
    return "模型名称或接口路径不对。请使用该厂商控制台里真实可用的模型名。";
  }
  if (/429|rate limit|quota|billing|insufficient/i.test(message)) {
    return "额度、限流或账单不足。请检查账户余额、免费额度或并发限制。";
  }
  if (/response_format|json_object/i.test(message)) {
    return "该接口可能不支持 JSON response_format。后续可切换兼容模式或调整模型参数。";
  }
  return "连接失败。请优先核对 Base URL、Model、API Key，以及当前网络是否能访问该服务。";
}

function numberEnv(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function readEnv(name: string) {
  return cleanEnvValue(process.env[name]);
}

function cleanSecret(value?: string | null) {
  const cleaned = cleanEnvValue(value);
  if (!cleaned) return undefined;
  if (/^(changeme|your[-_ ]?key|sk-xxx|xxx|null|undefined)$/i.test(cleaned)) return undefined;
  return cleaned;
}

function cleanEnvValue(value?: string | null) {
  const raw = String(value || "").trim();
  if (!raw) return undefined;
  const unquoted = raw.replace(/^(['"])(.*)\1$/, "$2").trim();
  return unquoted || undefined;
}

function trimForModel(text: string, maxChars: number) {
  if (text.length <= maxChars) return text;
  const head = text.slice(0, Math.floor(maxChars * 0.65));
  const tail = text.slice(-Math.floor(maxChars * 0.25));
  return `${head}\n\n[中间内容已截断，保留开头和结尾用于文献解析]\n\n${tail}`;
}

function parseJsonObject<T>(rawText: string): T | null {
  const withoutFence = rawText
    .replace(/^\s*```(?:json)?/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(withoutFence) as T;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(withoutFence.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function previewAiText(rawText: string) {
  const text = rawText.replace(/\s+/g, " ").trim();
  if (!text) return "空内容";
  const head = text.slice(0, 260);
  const tail = text.length > 520 ? text.slice(-220) : "";
  return tail ? `长度 ${text.length}；开头：${head}；结尾：${tail}` : `长度 ${text.length}；内容：${head}`;
}

function completionTokenField(model: string, maxTokens: number) {
  if (/^(gpt-5|o\d)/i.test(model)) return { max_completion_tokens: maxTokens };
  return { max_tokens: maxTokens };
}
