import { createHash, randomUUID } from "node:crypto";
import AdmZip from "adm-zip";

const bibliographyNamespace = "http://schemas.microsoft.com/office/word/2004/10/bibliography";

export function buildWordCitationDocx(papers, options = {}) {
  const title = clean(options.title || "文献工作台：引用与综述素材", 160);
  const normalized = (Array.isArray(papers) ? papers : [])
    .map((paper, index) => normalizePaper(paper, index))
    .filter((paper) => paper.title);
  const sourceXml = bibliographySourcesXml(normalized);
  const documentXml = buildDocumentXml(normalized, title);
  const zip = new AdmZip();

  addXml(zip, "[Content_Types].xml", contentTypesXml());
  addXml(zip, "_rels/.rels", packageRelationshipsXml());
  addXml(zip, "docProps/core.xml", corePropertiesXml(title));
  addXml(zip, "docProps/app.xml", appPropertiesXml());
  addXml(zip, "word/document.xml", documentXml);
  addXml(zip, "word/styles.xml", stylesXml());
  addXml(zip, "word/settings.xml", settingsXml());
  addXml(zip, "word/_rels/document.xml.rels", documentRelationshipsXml());
  addXml(zip, "customXml/item1.xml", sourceXml);
  addXml(zip, "customXml/itemProps1.xml", customXmlPropertiesXml());
  addXml(zip, "customXml/_rels/item1.xml.rels", customXmlRelationshipsXml());

  return zip.toBuffer();
}

function normalizePaper(paper, index) {
  const authors = Array.isArray(paper?.authors)
    ? paper.authors
        .map((item) => clean(item?.author?.name || item?.name || item, 180))
        .filter(Boolean)
    : [];
  const title = clean(paper?.title, 500);
  const year = Number.isFinite(Number(paper?.year)) ? String(Number(paper.year)) : "";
  const seed = clean(paper?.id || `${title}-${year}-${index}`, 600);
  return {
    id: clean(paper?.id, 120),
    tag: `LW${createHash("sha1").update(seed).digest("hex").slice(0, 10).toUpperCase()}`,
    guid: `{${randomUUID().toUpperCase()}}`,
    title,
    authors,
    abstract: clean(paper?.abstract, 6000),
    journal: clean(paper?.journal, 500),
    year,
    volume: clean(paper?.volume, 80),
    issue: clean(paper?.issue, 80),
    pages: clean(paper?.pages, 120),
    publisher: clean(paper?.publisher, 300),
    doi: normalizeDoi(paper?.doi),
    url: safeUrl(paper?.url),
    keywords: clean(paper?.keywords, 800),
    researchTopic: clean(paper?.researchTopic, 1200),
    theoreticalBases: clean(paper?.theoreticalBases, 1200),
    researchMethod: clean(paper?.researchMethod, 1200),
    mainFindings: clean(paper?.mainFindings, 2500),
    academicContribution: clean(paper?.academicContribution || paper?.innovations, 2500),
    researchGaps: clean(paper?.researchGaps || paper?.limitations, 2500),
    futureDirections: clean(paper?.futureDirections, 2000),
  };
}

function buildDocumentXml(papers, title) {
  const body = [];
  body.push(paragraph(title, "Title"));
  body.push(
    paragraph(
      "这份文档包含 Word 原生来源、可更新引用字段和参考文献字段。首次打开时如 Word 提示更新域，请选择“是”。正式投稿前仍需核对作者、年份、期刊、卷期页和 DOI。",
      "Subtitle",
    ),
  );
  body.push(paragraph("一、引用校对区", "Heading1"));
  body.push(
    paragraph(
      "下列每条引用都连接到文档内的来源记录。可在 Word“引用”选项卡中管理来源、切换样式和更新参考文献。",
      "Normal",
    ),
  );

  for (const paper of papers) {
    body.push(
      fieldParagraph(
        ` CITATION ${paper.tag} \\l 2052 `,
        fallbackCitation(paper),
        `${paper.title}${paper.journal ? `｜${paper.journal}` : ""}`,
      ),
    );
  }

  body.push(paragraph("二、逐篇综述素材", "Heading1", true));
  for (const paper of papers) {
    body.push(paragraph(paper.title, "Heading2"));
    body.push(fieldParagraph(` CITATION ${paper.tag} \\l 2052 `, fallbackCitation(paper), "来源引用"));
    const sections = [
      ["研究主题", paper.researchTopic],
      ["理论基础", paper.theoreticalBases],
      ["研究方法", paper.researchMethod],
      ["主要结论", paper.mainFindings],
      ["学术贡献", paper.academicContribution],
      ["研究空白或局限", paper.researchGaps],
      ["未来方向", paper.futureDirections],
    ].filter(([, value]) => Boolean(value));
    if (!sections.length) {
      body.push(paragraph("这篇文献尚未形成已确认的精读字段。请先回到工作台核对原文证据，再生成正式综述材料。", "Note"));
    } else {
      for (const [label, value] of sections) body.push(labelParagraph(label, value));
    }
  }

  body.push(paragraph("三、参考文献", "Heading1", true));
  body.push(
    fieldParagraph(
      " BIBLIOGRAPHY \\l 2052 ",
      papers.map((paper) => fallbackBibliography(paper)).join("\n"),
      "",
    ),
  );
  body.push(
    paragraph(
      "说明：这是 Word 原生动态来源文档，不是 Zotero 引用域。若采用 Zotero 写作，请先在工作台完成题录同步，再用 Zotero Word 插件插入引用。",
      "Note",
    ),
  );

  return xmlHeader() +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

function bibliographySourcesXml(papers) {
  const sources = papers.map((paper) => {
    const people = paper.authors.map((name) => {
      const parts = splitAuthorName(name);
      return `<b:Person><b:Last>${escapeXml(parts.last)}</b:Last>${parts.first ? `<b:First>${escapeXml(parts.first)}</b:First>` : ""}</b:Person>`;
    }).join("");
    return `<b:Source>
      <b:Tag>${escapeXml(paper.tag)}</b:Tag>
      <b:SourceType>JournalArticle</b:SourceType>
      <b:Guid>${escapeXml(paper.guid)}</b:Guid>
      <b:LCID>2052</b:LCID>
      <b:Author><b:Author><b:NameList>${people || "<b:Person><b:Last>作者待补</b:Last></b:Person>"}</b:NameList></b:Author></b:Author>
      <b:Title>${escapeXml(paper.title)}</b:Title>
      ${paper.journal ? `<b:JournalName>${escapeXml(paper.journal)}</b:JournalName>` : ""}
      ${paper.year ? `<b:Year>${escapeXml(paper.year)}</b:Year>` : ""}
      ${paper.volume ? `<b:Volume>${escapeXml(paper.volume)}</b:Volume>` : ""}
      ${paper.issue ? `<b:Issue>${escapeXml(paper.issue)}</b:Issue>` : ""}
      ${paper.pages ? `<b:Pages>${escapeXml(paper.pages)}</b:Pages>` : ""}
      ${paper.publisher ? `<b:Publisher>${escapeXml(paper.publisher)}</b:Publisher>` : ""}
      ${paper.doi ? `<b:DOI>${escapeXml(paper.doi)}</b:DOI><b:StandardNumber>${escapeXml(paper.doi)}</b:StandardNumber>` : ""}
      ${paper.url ? `<b:URL>${escapeXml(paper.url)}</b:URL>` : ""}
    </b:Source>`;
  }).join("");
  return xmlHeader() + `<b:Sources xmlns:b="${bibliographyNamespace}" SelectedStyle="\\APA.XSL" StyleName="APA" Version="6">${sources}</b:Sources>`;
}

function paragraph(text, style = "Normal", pageBreakBefore = false) {
  return `<w:p><w:pPr><w:pStyle w:val="${escapeXml(style)}"/>${pageBreakBefore ? "<w:pageBreakBefore/>" : ""}</w:pPr><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function labelParagraph(label, value) {
  return `<w:p><w:pPr><w:spacing w:after="160"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="0F766E"/></w:rPr><w:t>${escapeXml(label)}：</w:t></w:r><w:r><w:t xml:space="preserve">${escapeXml(value)}</w:t></w:r></w:p>`;
}

function fieldParagraph(instruction, fallback, prefix) {
  return `<w:p><w:pPr><w:spacing w:after="140"/></w:pPr>${prefix ? `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${escapeXml(prefix)}： </w:t></w:r>` : ""}<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve">${escapeXml(instruction)}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t xml:space="preserve">${escapeXml(fallback)}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
}

function fallbackCitation(paper) {
  const author = paper.authors[0] || "作者待补";
  return `（${author}${paper.authors.length > 1 ? "等" : ""}，${paper.year || "年份待补"}）`;
}

function fallbackBibliography(paper) {
  const authors = paper.authors.length ? paper.authors.join("，") : "作者待补";
  return `${authors}. ${paper.title}[J]. ${paper.journal || "期刊待补"}, ${paper.year || "年份待补"}${paper.volume ? `, ${paper.volume}` : ""}${paper.issue ? `(${paper.issue})` : ""}${paper.pages ? `: ${paper.pages}` : ""}.`;
}

function splitAuthorName(name) {
  const value = clean(name, 180);
  if (!value) return { first: "", last: "作者待补" };
  if (/^[\u4e00-\u9fff·]{2,12}$/.test(value)) return { first: "", last: value };
  const parts = value.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: "", last: value };
  return { first: parts.slice(0, -1).join(" "), last: parts.at(-1) || value };
}

function stylesXml() {
  return xmlHeader() + `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:eastAsia="宋体" w:hAnsi="Aptos"/><w:sz w:val="22"/><w:lang w:val="zh-CN" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
    ${style("Normal", "正文", "", 22, false, "333333")}
    ${style("Title", "标题", "Normal", 34, true, "172033")}
    ${style("Subtitle", "副标题", "Normal", 20, false, "667085")}
    ${style("Heading1", "标题 1", "Normal", 28, true, "172033")}
    ${style("Heading2", "标题 2", "Normal", 24, true, "0F766E")}
    ${style("Note", "说明", "Normal", 19, false, "667085")}
  </w:styles>`;
}

function style(id, name, basedOn, size, bold, color) {
  return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${basedOn ? `<w:basedOn w:val="${basedOn}"/>` : ""}<w:qFormat/><w:rPr>${bold ? "<w:b/>" : ""}<w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:pPr><w:spacing w:before="180" w:after="140"/></w:pPr></w:style>`;
}

function settingsXml() {
  return xmlHeader() + `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:updateFields w:val="true"/><w:compat/></w:settings>`;
}

function contentTypesXml() {
  return xmlHeader() + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
    <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
    <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
    <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
    <Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/>
  </Types>`;
}

function packageRelationshipsXml() {
  return xmlHeader() + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
    <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
    <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
  </Relationships>`;
}

function documentRelationshipsXml() {
  return xmlHeader() + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
    <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
    <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" Target="../customXml/item1.xml"/>
  </Relationships>`;
}

function customXmlRelationshipsXml() {
  return xmlHeader() + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="../itemProps1.xml"/></Relationships>`;
}

function customXmlPropertiesXml() {
  return xmlHeader() + `<ds:datastoreItem ds:itemID="{${randomUUID().toUpperCase()}}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="${bibliographyNamespace}"/></ds:schemaRefs></ds:datastoreItem>`;
}

function corePropertiesXml(title) {
  const now = new Date().toISOString();
  return xmlHeader() + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(title)}</dc:title><dc:creator>Literature Workbench</dc:creator><cp:lastModifiedBy>Literature Workbench</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
}

function appPropertiesXml() {
  return xmlHeader() + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Literature Workbench</Application><AppVersion>1.0</AppVersion></Properties>`;
}

function addXml(zip, path, xml) {
  zip.addFile(path, Buffer.from(xml, "utf8"));
}

function xmlHeader() {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
}

function clean(value, max = 1000) {
  return String(value || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizeDoi(value) {
  return clean(value, 220).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi\s*[:：]?\s*/i, "").trim();
}

function safeUrl(value) {
  const url = clean(value, 600);
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
