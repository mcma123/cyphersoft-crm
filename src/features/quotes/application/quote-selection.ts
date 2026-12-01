export function toggleQuoteSelection(current: ReadonlySet<string>, id: string, checked: boolean) {
  const next = new Set(current);
  if (checked) next.add(id);
  else next.delete(id);
  return next;
}

export function retainVisibleQuoteSelection(current: Set<string>, visibleIds: readonly string[]) {
  const visible = new Set(visibleIds);
  const next = new Set([...current].filter((id) => visible.has(id)));
  return next.size === current.size ? current : next;
}

export function selectAllQuotes(ids: readonly string[], checked: boolean) {
  return checked ? new Set(ids) : new Set<string>();
}
