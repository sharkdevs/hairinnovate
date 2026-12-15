"use client";

export function PrintReceipt() {
  return (
    <button className="button" type="button" onClick={() => window.print()}>
      Print receipt
    </button>
  );
}
