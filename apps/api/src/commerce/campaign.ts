import type { CheckoutInput } from "./input";

type Attribution = NonNullable<CheckoutInput["attribution"]>;
type StoredCampaign = {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  campaignContent: string | null;
  campaignTerm: string | null;
  landingPage: string | null;
  referralDomain: string | null;
};

export function campaignColumns(attribution: Attribution | undefined) {
  if (!attribution) return {};
  const { content, term, ...rest } = attribution;
  return { ...rest, campaignContent: content, campaignTerm: term };
}

// Staff-only. The landing context is added only when recorded, so older orders keep their shape.
export function staffAttribution(order: StoredCampaign) {
  const context = {
    content: order.campaignContent,
    term: order.campaignTerm,
    landingPage: order.landingPage,
    referralDomain: order.referralDomain,
  };
  return {
    source: order.source,
    medium: order.medium,
    campaign: order.campaign,
    ...Object.fromEntries(Object.entries(context).filter(([, v]) => v)),
  };
}
