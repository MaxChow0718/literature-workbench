const academicAliases = [
  { zh: /农业(?:技术)?推广|农技推广/, en: /agricultural extension/i },
  { zh: /良好意图/, en: /good intentions?/i },
  { zh: /艰难现实/, en: /hard realities/i },
  { zh: /农业社会化服务/, en: /agricultural sociali[sz](?:ation|ed) services?|agricultural services?/i },
  { zh: /农民增收|农民收入/, en: /farmers?'? income|farm income/i },
  { zh: /数字农业/, en: /digital agriculture/i },
  { zh: /智慧农业/, en: /smart agriculture|intelligent agriculture/i },
  { zh: /数字乡村/, en: /digital rural|digital village/i },
  { zh: /气候变化/, en: /climate change/i },
  { zh: /农业绿色全要素生产率|绿色全要素生产率/, en: /agricultural green total factor productivity|green total factor productivity/i },
  { zh: /生态韧性/, en: /ecological resilience/i },
  { zh: /交易成本/, en: /transaction costs?/i },
];

export function hasCrossLanguageTitleSupport(titleValue, sourceValue) {
  const title = String(titleValue || "").normalize("NFKC");
  const source = String(sourceValue || "").normalize("NFKC");
  if (!title || !source) return false;
  const titleHasChinese = /[\u4e00-\u9fff]/.test(title);
  const titleHasEnglish = /[A-Za-z]{4,}/.test(title);
  const relevant = academicAliases.filter((alias) => (titleHasChinese && alias.zh.test(title)) || (titleHasEnglish && alias.en.test(title)));
  if (!relevant.length) return false;
  const matched = relevant.filter((alias) => (titleHasChinese && alias.en.test(source)) || (titleHasEnglish && alias.zh.test(source)));
  return matched.length >= Math.max(1, Math.ceil(relevant.length * 0.5));
}
