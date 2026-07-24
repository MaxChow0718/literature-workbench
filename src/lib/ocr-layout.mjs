function blockItem(block) {
  const text = String(block?.text ?? "").replace(/\r/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const bbox = block?.bbox ?? {};
  const x0 = Number(bbox.x0);
  const y0 = Number(bbox.y0);
  const x1 = Number(bbox.x1);
  const y1 = Number(bbox.y1);
  if (!text || ![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) return null;
  return { text, x0, y0, x1, y1, centerX: (x0 + x1) / 2, centerY: (y0 + y1) / 2 };
}

function byReadingPosition(left, right) {
  return left.y0 - right.y0 || left.x0 - right.x0;
}

function orderColumnZone(items, centerX) {
  if (items.length < 2) return items;
  const left = items.filter((item) => item.centerX < centerX).sort(byReadingPosition);
  const right = items.filter((item) => item.centerX >= centerX).sort(byReadingPosition);
  const leftSignal = left.reduce((sum, item) => sum + item.text.length, 0);
  const rightSignal = right.reduce((sum, item) => sum + item.text.length, 0);
  if (leftSignal >= 24 && rightSignal >= 24) return [...left, ...right];
  return [...items].sort(byReadingPosition);
}

export function orderOcrBlocks(blocks = []) {
  const items = blocks.map(blockItem).filter(Boolean);
  if (!items.length) return "";
  if (items.length === 1) return items[0].text;

  const minX = Math.min(...items.map((item) => item.x0));
  const maxX = Math.max(...items.map((item) => item.x1));
  const contentWidth = Math.max(1, maxX - minX);
  const centerX = minX + contentWidth / 2;
  const crossingMargin = contentWidth * 0.07;
  const fullWidth = items
    .filter((item) => (item.x1 - item.x0) / contentWidth >= 0.62 || (item.x0 <= centerX - crossingMargin && item.x1 >= centerX + crossingMargin))
    .sort(byReadingPosition);
  const columnBlocks = items.filter((item) => !fullWidth.includes(item));

  if (!fullWidth.length) return orderColumnZone(columnBlocks, centerX).map((item) => item.text).join("\n\n");

  const ordered = [];
  const pending = new Set(columnBlocks);
  for (const wideBlock of fullWidth) {
    const before = [...pending].filter((item) => item.centerY < wideBlock.centerY);
    for (const item of orderColumnZone(before, centerX)) {
      ordered.push(item);
      pending.delete(item);
    }
    ordered.push(wideBlock);
  }
  ordered.push(...orderColumnZone([...pending], centerX));
  return ordered.map((item) => item.text).join("\n\n");
}
