export const campaignCookie = "hi_campaign";
export type Campaign = { source?: string; medium?: string; campaign?: string };
export function campaignTags(
  read: (key: keyof Campaign) => unknown,
): Campaign | undefined {
  const tags: Campaign = {};
  for (const key of ["source", "medium", "campaign"] as const) {
    const raw = read(key);
    if (typeof raw !== "string") continue;
    const v = raw.trim();
    if (v.length > 0 && v.length <= 80 && /^[\p{L}\p{N} ._~:+/-]+$/u.test(v))
      tags[key] = v;
  }
  return Object.keys(tags).length ? tags : undefined;
}
