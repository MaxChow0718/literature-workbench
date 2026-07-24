import assert from "node:assert/strict";
import test from "node:test";
import AdmZip from "adm-zip";
import { buildWordCitationDocx } from "../src/lib/word-docx.mjs";

test("Word export contains native citation fields and bibliography sources", () => {
  const buffer = buildWordCitationDocx([
    {
      id: "paper-1",
      title: "数字农业与农民增收",
      year: 2025,
      journal: "农业经济问题",
      doi: "10.1234/example",
      authors: [{ author: { name: "张三" } }],
      researchTopic: "数字农业如何影响农民收入",
      mainFindings: "数字技术通过信息与服务渠道改善收入。",
    },
  ]);
  const zip = new AdmZip(buffer);
  const documentXml = zip.readAsText("word/document.xml");
  const sourceXml = zip.readAsText("customXml/item1.xml");

  assert.ok(buffer.length > 3000);
  assert.match(documentXml, /CITATION LW[A-F0-9]{10}/);
  assert.match(documentXml, /BIBLIOGRAPHY/);
  assert.match(sourceXml, /<b:SourceType>JournalArticle<\/b:SourceType>/);
  assert.match(sourceXml, /<b:DOI>10\.1234\/example<\/b:DOI>/);
  assert.match(sourceXml, /数字农业与农民增收/);
});

test("Word export escapes XML-sensitive metadata", () => {
  const buffer = buildWordCitationDocx([
    {
      id: "paper-2",
      title: "A & B < C",
      authors: [{ author: { name: "Li & Wang" } }],
    },
  ]);
  const zip = new AdmZip(buffer);
  const documentXml = zip.readAsText("word/document.xml");
  const sourceXml = zip.readAsText("customXml/item1.xml");

  assert.match(documentXml, /A &amp; B &lt; C/);
  assert.match(sourceXml, /<b:First>Li &amp;<\/b:First>/);
  assert.match(sourceXml, /<b:Last>Wang<\/b:Last>/);
  assert.doesNotMatch(sourceXml, /<b:Title>A & B/);
});
