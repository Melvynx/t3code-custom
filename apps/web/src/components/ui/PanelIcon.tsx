export function PanelIcon({ panel }: { panel: "details" | "terminal" | "left" | "right" }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5 opacity-100"
    >
      {panel === "details" ? (
        <>
          <path d="M8.5 4.5h8.75M8.5 10h8.75M8.5 15.5h8.75" />
          <g fill="currentColor" stroke="none">
            <circle cx="3.25" cy="4.5" r="1.05" />
            <circle cx="3.25" cy="10" r="1.05" />
            <circle cx="3.25" cy="15.5" r="1.05" />
          </g>
        </>
      ) : (
        <>
          <rect x="1.75" y="3" width="16.5" height="14" rx="2.25" />
          <path
            d={
              panel === "terminal"
                ? "m5.5 7 3 3-3 3m5.5 0h3.5"
                : panel === "left"
                  ? "M5.75 7.5v5"
                  : "M14.25 7.5v5"
            }
          />
        </>
      )}
    </svg>
  );
}
