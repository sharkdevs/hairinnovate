export function removeFilter(
  path: string,
  current: URLSearchParams,
  key: string,
  pages = ["page"],
) {
  const next = new URLSearchParams(current);
  next.delete(key);
  for (const page of pages) next.delete(page);
  return next.size ? `${path}?${next}` : path;
}
