const paths = {
  arrow: "M4 12h16m-7-7 7 7-7 7",
  back: "M20 12H4m7-7-7 7 7 7",
  down: "m6 9 6 6 6-6",
  right: "m9 6 6 6-6 6",
  external: "M6 18 18 6M7 6h11v11",
  cross: "M6 6l12 12M6 18 18 6",
  check: "m4 12 5 5 11-11",
  warning: "M12 3 1.8 21h20.4L12 3zm0 6v5m0 3v.3",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9v.4",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2",
  pause: "M8 5v14m8-14v14",
  play: "M6 4v16l13-8L6 4Z",
  refresh: "M3 10a9 9 0 0 1 15-5l3 3m0-6v6h-6m6 6a9 9 0 0 1-15 5l-3-3m0 6v-6h6",
  copy: "M8 8h13v13H8zM16 5V3H3v13h2",
  export: "M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6",
  upload: "M12 15V3m-5 5 5-5 5 5M4 15v6h16v-6",
  settings:
    "m9.5 3 .6-1h3.8l.6 2 2.3 1.2 2.1-.5 2 3.5-1.5 1.6v3.8l1.5 2-2 3.5-2.1-.6-2.3 1.3-.6 2.2h-3.8l-.6-2.2-2.3-1.3-2.1.6-2-3.5 1.5-2V9.8L3.1 8.2l2-3.5 2.1.5L9.5 4V3ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z",
  book: "M12 6c-3-2-6-2-10-2v15q7-1 10 2 3-3 10-2V4q-7 0-10 2v15",
  network: "M2 6q10-8 20 0M5 10q7-5 14 0M9 14q3-2 6 0m-3 4v1",
  terminal: "m4 5 7 7-7 7m9 0h8",
  pulse: "M1 12h6l3-9 4 18 3-9h6",
  swap: "M3 7h18l-4-4M21 17H3l4 4",
  sliders: "M3 6h4m4 0h10M3 18h10m4 0h4M7 3h4v6H7zm6 12h4v6h-4z",
  calendar: "M3 5h18v16H3zM7 2v6m10-6v6M3 11h18",
  empty: "M4 4h16l2 10v6H2v-6L4 4Zm-2 10h6l1.5 2h5l1.5-2h6",
  menu: "M3 6h18M3 12h18M3 18h18",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  list: "M3 6h2m4 0h12M3 12h2m4 0h12M3 18h2m4 0h12",
  plus: "M5 12h14M12 5v14",
  shield: "M12 2 3 6v5q1 8 9 11 8-3 9-11V6L12 2Zm-4 10 3 3 5-6",
};
export type IconName = keyof typeof paths;
export function Icon({ name, size = 17 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
