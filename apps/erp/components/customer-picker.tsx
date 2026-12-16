"use client";

import { useState, useTransition } from "react";
import { Field } from "@hair/ui";
import { searchCustomers } from "@/lib/customer-actions";
import {
  labelled,
  matchNote,
  withSelected,
  type Person,
} from "@/lib/customer-options";

// Chooses one branch contact from a short list and can search the rest without leaving the page, so a
// form or basket the staff member is part-way through is never reset.
export function CustomerPicker({
  name,
  label,
  blankLabel,
  required = false,
  initial,
  value,
  onChange,
}: {
  name: string;
  label: string;
  blankLabel: string;
  required?: boolean;
  initial: Person[];
  value?: string;
  onChange?: (id: string) => void;
}) {
  const [own, setOwn] = useState("");
  const selected = value ?? own;
  const [people, setPeople] = useState(initial);
  const [chosen, setChosen] = useState<Person>();
  const [term, setTerm] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const choose = (id: string) => {
    setOwn(id);
    setChosen(people.find((p) => p.id === id) ?? (id ? chosen : undefined));
    onChange?.(id);
  };
  const run = () =>
    start(async () => {
      const result = await searchCustomers(term);
      if ("error" in result) {
        setNote(result.error);
        return;
      }
      setPeople(result.items);
      setNote(matchNote(result.total, result.items.length, result.hasMore));
    });
  const options = labelled(
    withSelected(people, chosen?.id === selected ? chosen : undefined),
  );
  return (
    <>
      <Field label={label}>
        <select
          name={name}
          required={required}
          value={selected}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">{blankLabel}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </Field>
      <div role="search" aria-label="Find a contact" className="stack">
        <Field label="Search by name or phone">
          <input
            type="search"
            value={term}
            maxLength={80}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              run();
            }}
          />
        </Field>
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            onClick={run}
            disabled={pending}
          >
            {pending ? "Searching…" : "Find contacts"}
          </button>
        </div>
        <p className="muted sx-search-help" aria-live="polite">
          {note}
        </p>
      </div>
    </>
  );
}
