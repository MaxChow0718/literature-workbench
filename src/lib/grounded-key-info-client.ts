import type { KeyInfo } from "@/lib/ai-service";

type GroundedKeyInfoPayload = {
  extraction?: { id?: string };
  keyInfo: KeyInfo & Record<string, unknown>;
  reviewReminder?: string;
};

export async function regenerateGroundedKeyInfo(
  request: Request,
  paperId: string,
  options: { localOnly?: boolean; timeoutMs?: number } = {},
): Promise<GroundedKeyInfoPayload> {
  const target = new URL(`/api/papers/${encodeURIComponent(paperId)}/key-info`, request.url);
  const headers = new Headers({
    "content-type": "application/json",
    "x-workbench-internal-call": "grounded-key-info",
  });
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);

  const response = await fetch(target, {
    method: "POST",
    headers,
    body: JSON.stringify({ localOnly: Boolean(options.localOnly) }),
    cache: "no-store",
    signal: AbortSignal.timeout(options.timeoutMs ?? 240_000),
  });
  const payload = (await response.json().catch(() => ({}))) as Partial<GroundedKeyInfoPayload> & { error?: string };
  if (!response.ok || !payload.keyInfo) {
    throw new Error(payload.error || `有证据来源的 AI 精读失败（HTTP ${response.status}）`);
  }
  return payload as GroundedKeyInfoPayload;
}
