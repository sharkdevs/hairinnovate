import {
  campaignLandingPages,
  canonicalPhone,
  isReferralDomain,
  referralHost,
  type CampaignLandingPage,
} from "@hair/shared";

export const campaignCookie = "hi_campaign";
const tagKeys = ["source", "medium", "campaign", "content", "term"] as const;
export type CampaignTag = (typeof tagKeys)[number];
export type CampaignTags = Partial<Record<CampaignTag, string>>;
export type Campaign = CampaignTags & {
  landingPage?: CampaignLandingPage;
  referralDomain?: string;
};
export function campaignTags(
  read: (key: CampaignTag) => unknown,
): CampaignTags | undefined {
  const tags: CampaignTags = {};
  for (const key of tagKeys) {
    const raw = read(key);
    if (typeof raw !== "string") continue;
    const v = raw.trim();
    if (
      v.length > 0 &&
      v.length <= 80 &&
      /^[\p{L}\p{N} ._~:+/-]+$/u.test(v) &&
      !canonicalPhone(v)
    )
      tags[key] = v;
  }
  return Object.keys(tags).length ? tags : undefined;
}

// Approved public landing surfaces only. Account, bag, checkout and private lookups never count.
export function landingPage(pathname: string): CampaignLandingPage | undefined {
  if (pathname === "/") return "home";
  if (pathname === "/shop") return "catalogue";
  if (/^\/shop\/[^/]+$/.test(pathname)) return "product";
  if (pathname === "/services") return "services";
  if (pathname === "/contact") return "contact";
}

export function storedCampaign(raw: string | undefined): Campaign | undefined {
  if (!raw || raw.length > 2048) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object") return undefined;
  const stored = value as Record<string, unknown>;
  const tags = campaignTags((key) => stored[key]);
  if (!tags) return undefined;
  const landing = campaignLandingPages.find((p) => p === stored.landingPage);
  return {
    ...tags,
    ...(landing && { landingPage: landing }),
    ...(isReferralDomain(stored.referralDomain) && {
      referralDomain: stored.referralDomain,
    }),
  };
}

// Explicit tags on a public landing start a campaign context. The same tags keep the first landing.
export function landingCampaign(visit: {
  pathname: string;
  search: URLSearchParams;
  referer: string | null;
  host: string;
  current: string | undefined;
}): Campaign | undefined {
  const landing = landingPage(visit.pathname);
  if (!landing) return undefined;
  const tags = campaignTags((key) => visit.search.get(`utm_${key}`));
  if (!tags) return undefined;
  const current = storedCampaign(visit.current);
  if (current && tagKeys.every((key) => current[key] === tags[key]))
    return undefined;
  const referral = referralHost(visit.referer);
  return {
    ...tags,
    landingPage: landing,
    ...(referral &&
      referral !== visit.host.toLowerCase() && { referralDomain: referral }),
  };
}
