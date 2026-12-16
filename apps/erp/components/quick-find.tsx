"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { DeskIcon } from "./desk-icon";
import type { Destination, IconKey, RecordSearch } from "./destinations";

type Result = {
  href: string;
  name: string;
  hint?: string;
  icon: IconKey;
  group: string;
};

function results(
  term: string,
  destinations: Destination[],
  searches: RecordSearch[],
) {
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = destinations.filter((d) =>
    words.every((w) => `${d.name} ${d.hint ?? ""}`.toLowerCase().includes(w)),
  );
  const text = term.trim();
  const records: Result[] = text
    ? searches
        .filter((s) => !s.pattern || new RegExp(s.pattern, "i").test(text))
        .map((s) => {
          const value = s.upper ? text.toUpperCase() : text;
          return {
            href: `${s.path}?${new URLSearchParams({ [s.param]: value })}`,
            name: `${s.label} matching “${value}”`,
            icon: s.icon,
            group: "Search records",
          };
        })
    : [];
  return [...matching, ...records];
}

/**
 * A closed native modal until asked for, so pages keep exactly their own search landmarks. Every
 * entry was filtered on the server for this account; opening one still goes through the page's
 * own permission check.
 */
export function QuickFind({
  destinations,
  searches,
}: {
  destinations: Destination[];
  searches: RecordSearch[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const id = useId();
  const [term, setTerm] = useState("");
  const [active, setActive] = useState(0);
  const found = useMemo(
    () => results(term, destinations, searches),
    [term, destinations, searches],
  );
  const current = Math.min(active, Math.max(found.length - 1, 0));

  const open = () => {
    setTerm("");
    setActive(0);
    dialog.current?.showModal();
    input.current?.focus();
  };
  const close = () => dialog.current?.close();

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const modal = dialog.current;
      if (!modal || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      if (modal.open) return modal.close();
      setTerm("");
      setActive(0);
      modal.showModal();
      input.current?.focus();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${current}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const go = (result: Result | undefined) => {
    if (!result) return;
    close();
    router.push(result.href);
  };

  const groups = found.reduce<[string, (Result & { index: number })[]][]>(
    (all, r, index) => {
      const last = all.at(-1);
      if (last?.[0] === r.group) last[1].push({ ...r, index });
      else all.push([r.group, [{ ...r, index }]]);
      return all;
    },
    [],
  );

  return (
    <>
      <button
        type="button"
        className="find-trigger"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={open}
      >
        <Search aria-hidden="true" size={16} strokeWidth={1.75} />
        <span className="find-label">Quick find</span>
        <kbd aria-hidden="true">Ctrl K</kbd>
      </button>
      <dialog
        ref={dialog}
        className="find"
        aria-label="Quick find"
        onClick={(event) => event.target === event.currentTarget && close()}
      >
        <div className="find-field">
          <Search aria-hidden="true" size={18} strokeWidth={1.75} />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-label="Find a page, task or record"
            aria-expanded="true"
            aria-controls={`${id}-results`}
            aria-autocomplete="list"
            aria-activedescendant={
              found.length ? `${id}-${current}` : undefined
            }
            autoComplete="off"
            spellCheck={false}
            maxLength={80}
            placeholder="Pages, tasks, customers, references…"
            value={term}
            onChange={(event) => {
              setTerm(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!found.length) return;
                const delta = event.key === "ArrowDown" ? 1 : -1;
                setActive((current + delta + found.length) % found.length);
              } else if (event.key === "Enter") {
                event.preventDefault();
                go(found[current]);
              }
            }}
          />
          <button type="button" className="find-close" onClick={close}>
            Close
          </button>
        </div>
        <div
          ref={list}
          id={`${id}-results`}
          role="listbox"
          aria-label="Matches"
          className="find-results"
        >
          {groups.map(([group, items]) => (
            <div role="group" aria-label={group} key={group}>
              <p className="find-group" aria-hidden="true">
                {group}
              </p>
              {items.map((r) => (
                <Link
                  key={`${r.group}${r.href}`}
                  id={`${id}-${r.index}`}
                  data-index={r.index}
                  href={r.href}
                  role="option"
                  tabIndex={-1}
                  aria-selected={r.index === current}
                  onMouseMove={() => r.index !== current && setActive(r.index)}
                  onClick={close}
                >
                  <DeskIcon name={r.icon} />
                  <span>{r.name}</span>
                  {r.hint && <small>{r.hint}</small>}
                  {r.index === current && (
                    <CornerDownLeft
                      aria-hidden="true"
                      size={14}
                      strokeWidth={1.75}
                    />
                  )}
                </Link>
              ))}
            </div>
          ))}
        </div>
        {!found.length && (
          <p className="find-empty" role="status">
            {term.trim()
              ? `Nothing you can open matches “${term.trim()}”.`
              : "No destinations are available for this account."}
          </p>
        )}
        <p className="find-keys" aria-hidden="true">
          <kbd>↑</kbd>
          <kbd>↓</kbd> move <kbd>Enter</kbd> open <kbd>Esc</kbd> close
        </p>
      </dialog>
    </>
  );
}
