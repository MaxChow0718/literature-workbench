import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("task quality does not present an empty human-review sample as a perfect score", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "components", "papers", "health-center-client.tsx"),
    "utf8",
  );
  assert.match(source, /humanReviewedItems > 0/);
  assert.match(source, /人工纠错率：待建立样本/);
  assert.match(source, /系统不会把空样本显示成 100 分/);
});
