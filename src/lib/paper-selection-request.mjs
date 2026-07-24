export function parseOptionalPaperIds(body, options = {}) {
  const maxItems = Number.isFinite(options.maxItems) ? Math.max(1, Number(options.maxItems)) : 500;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "请求格式无效，请重新选择文献后再试。" };
  }

  const supplied = Object.prototype.hasOwnProperty.call(body, "paperIds");
  if (!supplied) return { ok: true, supplied: false, paperIds: [] };

  const rawIds = body.paperIds;
  if (!Array.isArray(rawIds)) {
    return { ok: false, error: "paperIds 必须是文献 ID 数组。" };
  }
  if (!rawIds.length) {
    return { ok: false, error: "没有选中文献。若要处理整个文献库，请不要传入 paperIds。" };
  }
  if (rawIds.some((id) => typeof id !== "string" || !id.trim())) {
    return { ok: false, error: "paperIds 只能包含非空的文献 ID，不能包含嵌套数组或其他值。" };
  }

  const paperIds = [...new Set(rawIds.map((id) => id.trim()))].slice(0, maxItems);
  return { ok: true, supplied: true, paperIds };
}
