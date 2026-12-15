import Link from "next/link";

export function BagSteps({ checkout = false }: { checkout?: boolean }) {
  return (
    <nav className="bag-steps" aria-label="Shopping progress">
      <Link href="/shop">Catalogue</Link>
      <span aria-hidden="true">/</span>
      {checkout ? (
        <Link href="/cart">Shopping bag</Link>
      ) : (
        <strong aria-current="step">Shopping bag</strong>
      )}
      <span aria-hidden="true">/</span>
      {checkout ? (
        <strong aria-current="step">Checkout</strong>
      ) : (
        <span>Checkout</span>
      )}
    </nav>
  );
}
