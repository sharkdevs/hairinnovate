export function availableQuantity(balance: {
  onHand: number;
  reserved: number;
  unavailable: number;
}): number;
export function canonicalPhone(value: string): string | null;
export const manualChannels: Readonly<
  Record<
    | "WHATSAPP_MANUAL"
    | "FACEBOOK_MANUAL"
    | "INSTAGRAM_MANUAL"
    | "TIKTOK_MANUAL"
    | "X_MANUAL"
    | "PHONE_MANUAL"
    | "EMAIL_MANUAL"
    | "SHOWROOM_MANUAL",
    string
  >
>;
export function isStudioIllustration(value: unknown): boolean;
export function isCatalogueImage(value: unknown): boolean;
export function describeOptions(attributes: Record<string, string>): string;
export function optionHref(
  slug: string,
  option: { id: string; revision: string },
  origin?: string,
): string;
export function mediaForTexture<T extends { url: string }>(
  media: T[],
  texture?: string,
): T[];
export const campaignLandingPages: readonly [
  "home",
  "catalogue",
  "product",
  "services",
  "contact",
];
export type CampaignLandingPage = (typeof campaignLandingPages)[number];
export function isReferralDomain(value: unknown): value is string;
export function referralHost(value: unknown): string | null;
