export type Person = { id: string; name: string; phone?: string };

// Names are shown as typed; the phone number is added only to tell apart contacts who share a name.
export function labelled(people: Person[]) {
  const counts = new Map<string, number>();
  for (const p of people) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  return people.map((p) => ({
    id: p.id,
    name:
      (counts.get(p.name) ?? 0) > 1 && p.phone
        ? `${p.name} · ${p.phone}`
        : p.name,
  }));
}

// A chosen contact stays selectable after a later search no longer lists them.
export function withSelected(results: Person[], selected?: Person) {
  return !selected || results.some((r) => r.id === selected.id)
    ? results
    : [selected, ...results];
}

export function matchNote(total: number, shown: number, hasMore: boolean) {
  if (!shown) return "No contact matches that name or phone number.";
  return hasMore
    ? `Showing ${shown} of ${total} matches. Narrow the search to see others.`
    : `Showing ${shown} of ${total} matches.`;
}
