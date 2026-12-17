type IconName =
  | "arrow"
  | "check"
  | "forward"
  | "back"
  | "search"
  | "cart"
  | "pin"
  | "cut"
  | "store"
  | "sliders"
  | "account"
  | "menu"
  | "close"
  | "info";

const art: Record<IconName, React.ReactNode> = {
  arrow: <path d="M5 19 18.5 5.5M7 5h12v12" />,
  forward: <path d="M4 12h15m-5.5-6 6 6-6 6" />,
  back: <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
  cart: (
    <>
      <path d="M2.5 4h2.6l2.3 10.6a1.6 1.6 0 0 0 1.6 1.3h8.4a1.6 1.6 0 0 0 1.6-1.2L20.8 8H6.2" />
      <circle cx="9.5" cy="19.6" r="1.4" />
      <circle cx="17" cy="19.6" r="1.4" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-6.5-6.1-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.9 12 21 12 21Z" />
      <circle cx="12" cy="9.8" r="2.4" />
    </>
  ),
  account: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5c1.3-3.8 4.2-5.6 7.5-5.6s6.2 1.8 7.5 5.6" />
    </>
  ),
  cut: (
    <>
      <circle cx="5" cy="16.5" r="3" />
      <circle cx="11" cy="20" r="2.5" />
      <path d="M7.5 15 20.5 4 16 11l-3.5 3.5M10.5 17.5 9 3.5l4.7 11.7" />
    </>
  ),
  store: (
    <path d="m3 9 2-5h14l2 5v2c-1.6 1.3-3.4 1.3-4.5-.5-1.3 1.8-3.1 1.8-4.5 0-1.4 1.8-3.2 1.8-4.5 0C6.3 12.3 4.7 12.3 3 11zM5 13v7h14v-7M9 20v-5h5v5" />
  ),
  sliders: (
    <>
      <path d="M3 7h8m5 0h5M3 17h3m5 0h10" />
      <circle cx="13.5" cy="7" r="2.5" />
      <circle cx="8.5" cy="17" r="2.5" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.6v.2" />
    </>
  ),
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className={`icon icon-${name}`}
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {art[name]}
    </svg>
  );
}
