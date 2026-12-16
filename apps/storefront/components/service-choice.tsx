"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Money } from "@hair/ui";
import { findNeed, type NeedId } from "@/lib/service-needs";

type Offer = {
  need: NeedId;
  service: {
    id: string;
    name: string;
    indicativePrice?: string | null;
    currency?: string;
  };
};
type Choice = {
  offers: Offer[];
  need: NeedId | null;
  chosen: string;
  /** A need link: select its service and bring the request into view, keeping every entry. */
  pick: (need: NeedId) => void;
  /** The request form's own Service field. */
  choose: (serviceId: string) => void;
  clear: () => void;
};
const Context = createContext<Choice | null>(null);
export const useServiceChoice = () => useContext(Context);

const plainClick = (e: MouseEvent) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/**
 * One source for the need a shopper picked and the service selected in the request form, so the
 * need list, the choice line, the guidance and the form never disagree.
 */
export function ServiceChoice({
  offers,
  initialNeed,
  children,
}: {
  offers: Offer[];
  initialNeed: NeedId | null;
  children: ReactNode;
}) {
  const serviceFor = (need: NeedId | null) =>
    offers.find((o) => o.need === need)?.service.id;
  const start = serviceFor(initialNeed) ? initialNeed : null;
  const [need, setNeed] = useState<NeedId | null>(start);
  const [chosen, setChosen] = useState(serviceFor(start) ?? "");
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    address(need);
  }, [need]);
  const value: Choice = {
    offers,
    need,
    chosen,
    pick(next) {
      address(next, true);
      setNeed(next);
      setChosen(serviceFor(next) ?? "");
      requestAnimationFrame(() => {
        const reduce = window.matchMedia(
          "(prefers-reduced-motion: reduce)",
        ).matches;
        document
          .getElementById("request")
          ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
        document.getElementById("service-type")?.focus({ preventScroll: true });
      });
    },
    choose(id) {
      setChosen(id);
      setNeed((current) => {
        if (current && serviceFor(current) === id) return current;
        const matches = offers.filter((o) => o.service.id === id);
        return matches.length === 1 ? matches[0]!.need : null;
      });
    },
    clear() {
      setNeed(null);
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// Keep the address shareable without a navigation that would reset the form.
function address(need: NeedId | null, toRequest = false) {
  const url = new URL(window.location.href);
  if (need) url.searchParams.set("need", need);
  else url.searchParams.delete("need");
  if (toRequest) url.hash = "request";
  if (url.href !== window.location.href) {
    window.history.replaceState(window.history.state, "", url);
  }
}

export function NeedChooser() {
  const choice = useServiceChoice()!;
  return (
    <ul className="need-list">
      {choice.offers.map(({ need, service }) => {
        const { title, summary } = findNeed(need)!;
        return (
          <li key={need}>
            <a
              className="need-link"
              href={`/services?need=${need}#request`}
              aria-current={choice.need === need ? "true" : undefined}
              onClick={(e) => {
                if (!plainClick(e)) return;
                e.preventDefault();
                choice.pick(need);
              }}
            >
              <strong>{title}</strong>
              <span>{summary}</span>
              <small>
                Requests: {service.name}
                {service.indicativePrice != null && service.currency && (
                  <>
                    {" · Indicative "}
                    <Money
                      amount={service.indicativePrice}
                      currency={service.currency}
                    />
                  </>
                )}
              </small>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** The checklist for the current need, or general guidance once the form's service differs. */
export function RequestGuide({
  general,
  types,
}: {
  general: string[];
  types: { id: string; name: string }[];
}) {
  const choice = useServiceChoice();
  const need = choice?.need ? findNeed(choice.need) : undefined;
  const name = types.find((t) => t.id === choice?.chosen)?.name;
  return (
    <>
      {need && (
        <p className="request-chosen">
          <strong>{need.title}</strong> ·{" "}
          <a
            href="/services#request"
            onClick={(e) => {
              if (!plainClick(e)) return;
              e.preventDefault();
              choice!.clear();
            }}
          >
            Clear choice
          </a>
        </p>
      )}
      <h3>
        {need
          ? `What to tell the team: ${need.title}`
          : "What to tell the team"}
      </h3>
      <p className="field-hint" aria-live="polite">
        {!need && name ? `Showing general guidance for ${name}.` : ""}
      </p>
      <ul className="describe-list">
        {(need?.describe ?? general).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </>
  );
}
