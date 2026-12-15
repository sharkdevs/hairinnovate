type IconName =
  "arrow" | "search" | "bag" | "pin" | "cut" | "store" | "sliders" | "account";

export function Icon({ name }: { name: IconName }) {
  const art: Record<IconName, React.ReactNode> = {
    arrow: <path d="M5 19 18.5 5.5M7 5h12v12" />,
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m15.5 15.5 5 5" />
      </>
    ),
    bag: (
      <>
        <path d="m4 8.5-.8 12H21l-.8-12H4Z" />
        <path d="M8.5 9V7a3.5 3.5 0 0 1 7 0v2" />
      </>
    ),
    pin: (
      <>
        <path d="M18.5 9.5c0 5-6.5 11-6.5 11s-6.5-6-6.5-11a6.5 6.5 0 1 1 13 0Z" />
        <circle cx="12" cy="9.5" r="2" />
      </>
    ),
    account: (
      <>
        <circle cx="12" cy="8" r="3.5" />
        <path d="M5.5 20v-1a6.5 6.5 0 0 1 13 0v1Z" />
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
      <>
        <path d="m3 9 2-5h14l2 5v2c-1.6 1.3-3.4 1.3-4.5-.5-1.3 1.8-3.1 1.8-4.5 0-1.4 1.8-3.2 1.8-4.5 0C6.3 12.3 4.7 12.3 3 11zM5 13v7h14v-7M9 20v-5h5v5" />
      </>
    ),
    sliders: (
      <>
        <path d="M3 7h8m5 0h5M3 17h3m5 0h10" />
        <circle cx="13.5" cy="7" r="2.5" />
        <circle cx="8.5" cy="17" r="2.5" />
      </>
    ),
  };
  return (
    <svg
      className="icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {art[name]}
    </svg>
  );
}
