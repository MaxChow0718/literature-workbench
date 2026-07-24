import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const providerSource = await readFile(new URL("../src/lib/ai-provider.ts", import.meta.url), "utf8");
const observabilitySource = await readFile(new URL("../src/lib/task-observability.ts", import.meta.url), "utf8");

test("invalid JSON keeps provider output and usage instead of triggering another provider", () => {
  assert.match(providerSource, /errorCode:\s*"AI_OUTPUT_INVALID_JSON"/);
  assert.match(providerSource, /rawText,\s*\n\s*usage:\s*\{/);
  assert.match(providerSource, /retryableWithFallback:\s*false/);
  assert.match(providerSource, /result\.retryableWithFallback === false/);
  assert.match(providerSource, /outputText:\s*result\.rawText/);
  assert.match(providerSource, /usage:\s*result\.usage/);
});

test("explicit zero-token failures are not re-estimated from the full prompt", () => {
  assert.match(observabilitySource, /if \(usage && \(Number\.isFinite\(Number\(usage\.inputTokens\)\)/);
});
