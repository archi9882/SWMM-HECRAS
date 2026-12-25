const PATHS = {
  add: "M12 5v14M5 12h14",
  back: "M15 5l-7 7 7 7",
  chart: "M4 19h16M7 15l4-5 3 3 4-6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  close: "M6 6l12 12M18 6L6 18",
  delete: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  folder: "M3 6h6l2 3h10v10H3z",
  forward: "M9 5l7 7-7 7",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.9-1.1 1.8M12 17h.01",
  home: "M4 11l8-7 8 7M6 10v10h12V10",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 11v5M12 8h.01",
  junction: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16M8 10h8M8 14h8",
  land: "M4 7l9-3 7 6-3 9-11 1z",
  link: "M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M18 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M8 8l8 8",
  minus: "M5 12h14",
  outfall: "M3 8h9v5H3M15 6v10M12 16c1.5 1.5 3 1.5 4.5 0s3-1.5 4.5 0",
  pause: "M9 5v14M15 5v14",
  play: "M8 5l11 7-11 7z",
  pond: "M3 8h3l2 9h8l2-9h3M7 12.5c1.7 1 3.3 1 5 0s3.3-1 5 0",
  rain: "M7 14a4 4 0 0 1 .5-8 5 5 0 0 1 9.5 1.5A3.3 3.3 0 0 1 17 14M8 17l-1 3M12 17l-1 3M16 17l-1 3",
  redo: "M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h3",
  save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
  section: "M3 7h4l3 10h4l3-10h4",
  select: "M6 3l12 9-6 1-3 6z",
  undo: "M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3",
  upload: "M12 16V5M7 10l5-5 5 5M5 20h14",
  warning: "M12 4l9 16H3zM12 10v4M12 17h.01",
} as const;

export type IconName = keyof typeof PATHS;

/** 裝飾用圖示，旁邊一定要有文字或 aria-label。 */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ width: "var(--size-icon)", height: "var(--size-icon)", flex: "none" }}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
