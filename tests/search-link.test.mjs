import assert from "node:assert/strict";
import test from "node:test";
import { buildReaderUrl } from "../src/lib/safe-uri.ts";

test("reader links preserve valid Unicode and tolerate damaged PDF surrogates", () => {
  const url = buildReaderUrl("paper-1", `农业推广\ud800结论 😀`);

  assert.equal(url.startsWith("/reader?paperId=paper-1&q="), true);
  assert.doesNotThrow(() => decodeURIComponent(url.split("&q=")[1]));
  assert.equal(decodeURIComponent(url.split("&q=")[1]), "农业推广�结论 😀");
});
