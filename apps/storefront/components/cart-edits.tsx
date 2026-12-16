"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";

type Saves = {
  begin(): void;
  end(failed: boolean): void;
  busy(): boolean;
  follow(href: string): void;
};
const SavesContext = createContext<Saves | null>(null);
const QueuedContext = createContext(false);
// A submitted edit whose save never starts (a stopped request) stops holding links back.
const startWithin = 3000;

/**
 * A cart edit returns to the cart when it is saved. A cart link pressed meanwhile waits for
 * the save, so it neither lands back on the cart nor opens checkout with the old quantity.
 * If the save fails, the cart stays open with its error.
 */
export function CartEdits({ children }: { children: ReactNode }) {
  const router = useRouter();
  // Refs answer a click synchronously; the state copies re-run the queued navigation.
  const saving = useRef(0);
  const submitted = useRef(false);
  const failed = useRef(false);
  const [, setVersion] = useState(0);
  const [queued, setQueued] = useState<string | null>(null);
  const [saves] = useState<Saves>(() => {
    const changed = () => setVersion((n) => n + 1);
    return {
      begin() {
        submitted.current = false;
        failed.current = false;
        saving.current += 1;
        changed();
      },
      end(error) {
        if (error) failed.current = true;
        saving.current = Math.max(0, saving.current - 1);
        changed();
      },
      busy: () => submitted.current || saving.current > 0,
      follow: setQueued,
    };
  });
  useEffect(() => {
    // The submit event precedes React's own form handling, so even an immediate click waits.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onSubmit = (e: SubmitEvent) => {
      if (!(e.target as Element).querySelector?.("[data-cart-save]")) return;
      submitted.current = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        submitted.current = false;
        setVersion((n) => n + 1);
      }, startWithin);
    };
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("submit", onSubmit, true);
      clearTimeout(timer);
    };
  }, []);
  const busy = saves.busy();
  useEffect(() => {
    if (busy || !queued) return;
    setQueued(null);
    if (!failed.current) router.push(queued);
  }, [busy, queued, router]);
  return (
    <SavesContext.Provider value={saves}>
      <QueuedContext.Provider value={!!queued}>
        {children}
      </QueuedContext.Provider>
    </SavesContext.Provider>
  );
}

/** Place inside a cart edit form to report its save. */
export function SaveStatus() {
  const { pending } = useFormStatus();
  const saves = useContext(SavesContext);
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!pending || !saves) return;
    saves.begin();
    const node = mark.current;
    // A saved edit reloads the cart and replaces this form; a refused one shows its error here.
    return () =>
      saves.end(
        !!node?.isConnected &&
          !!node.closest("form")?.querySelector('[role="alert"]'),
      );
  }, [pending, saves]);
  return <span ref={mark} data-cart-save="" hidden />;
}

const plain = (e: MouseEvent) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function CartLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const saves = useContext(SavesContext);
  return (
    <Link
      href={href}
      className={className}
      onClick={(e) => {
        if (!saves?.busy() || !plain(e)) return;
        e.preventDefault();
        saves.follow(href);
      }}
    >
      {children}
    </Link>
  );
}

export function SavingNote() {
  const queued = useContext(QueuedContext);
  return (
    <p className="summary-note saving-note" aria-live="polite">
      {queued ? "Saving your change first…" : ""}
    </p>
  );
}
