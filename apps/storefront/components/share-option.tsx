"use client";

import { useState } from "react";
import { Field } from "@hair/ui";
import { shareText, type ShareOption } from "@/lib/variant-sharing";

export function ShareSelection({
  slug,
  name,
  option,
}: {
  slug: string;
  name: string;
  option: ShareOption;
}) {
  const [result, setResult] = useState<{
    text: string;
    label: string;
    notice: string;
  }>();
  async function copy(kind: "link" | "enquiry") {
    const text = shareText(window.location.origin, slug, name, option)[kind];
    const label = kind === "link" ? "Product link" : "Enquiry text";
    let notice = `${label} copied.`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      notice = "Select the text below and copy it on your device.";
    }
    setResult({ label, text, notice });
  }
  return (
    <section className="panel stack">
      <h3>Share this option</h3>
      <p>
        Copy a public link or an enquiry for this exact option. Nothing is sent.
      </p>
      <div className="actions">
        <button
          type="button"
          className="button secondary"
          onClick={() => copy("link")}
        >
          Copy product link
        </button>
        <button
          type="button"
          className="quiet-link"
          onClick={() => copy("enquiry")}
        >
          Copy enquiry
        </button>
      </div>
      {result && (
        <>
          <p role="status">{result.notice}</p>
          <Field label={result.label}>
            <textarea
              readOnly
              value={result.text}
              onFocus={(event) => event.target.select()}
            />
          </Field>
        </>
      )}
    </section>
  );
}
