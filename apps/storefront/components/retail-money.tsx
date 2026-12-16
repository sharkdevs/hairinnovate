import { Money } from "@hair/ui";

export function RetailMoney({
  amount,
  currency,
}: {
  amount: string;
  currency: string;
}) {
  return (
    <Money amount={amount} currency={currency === "KES" ? "KSh" : currency} />
  );
}
