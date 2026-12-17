export const CURRENCY: "KES";
export const TIMEZONE: "Africa/Nairobi";
export function buyerSettingsEnabled(
  env: Record<string, string | undefined>,
): boolean;
export function whatsAppSimulationEnabled(
  environment: string | undefined,
): boolean;
export function storefrontOrigin(
  environment: string | undefined,
  value: string | undefined,
): string | null;
