// Inventory page lists items as bulleted blocks: name, 1+ flavor-text lines,
// optional "MAX ON HAND" / mastery-tier labels, then a bare quantity number —
// so the block ends the moment we see a pure digit/comma line. Bounded by the
// "Sort Options:" header and "Inventory Stats" footer to skip all page chrome
// (chat sidebar, nav, skills, etc.) without needing a whitelist of item names.
export function parseInventoryText(text: string): Record<string, number> {
  const inventory: Record<string, number> = {};
  const lines = text.split('\n').map((l) => l.trim().replace(/^\*\s+/, '')).filter(Boolean);

  const startIdx = lines.findIndex((l) => l === 'Sort Options:');
  if (startIdx === -1) return inventory;
  let endIdx = lines.findIndex((l, i) => i > startIdx && (l === 'Inventory Stats' || l.startsWith('Your inventory contains')));
  if (endIdx === -1) endIdx = lines.length;
  const body = lines.slice(startIdx + 1, endIdx);

  const SKIP = new Set(['Item Name, Quantity (ASC), Quantity (DESC)', 'Item Name', 'Quantity (ASC)', 'Quantity (DESC)']);
  let pending: string | null = null;
  for (const l of body) {
    if (l.endsWith('chevron_down')) { pending = null; continue; }
    if (SKIP.has(l)) continue;
    if (pending === null) { pending = l; continue; }
    const qm = l.match(/^([\d,]+)$/);
    if (qm) {
      inventory[pending] = parseInt(qm[1].replace(/,/g, ''), 10);
      pending = null;
      continue;
    }
    // description / "MAX ON HAND" / mastery-tier line — ignore, stay pending
  }
  return inventory;
}
