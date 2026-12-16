import type { JSX } from 'react';

/**
 * The Open Skydive mark: a soft six-lobed cloud with a dark rounded pointer,
 * in the sky-blue glass style of the Skydive product family.
 */
export function ChuteIcon({ size = 24 }: { size?: number }): JSX.Element {
  const lobes: Array<[number, number, number]> = [
    [32, 14.5, 12],
    [47.2, 23.5, 12],
    [47.2, 41.5, 12],
    [32, 50.5, 12],
    [16.8, 41.5, 12],
    [16.8, 23.5, 12],
    [32, 32.5, 15],
  ];
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="sd-cloud" x1="10" y1="6" x2="54" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#d6f4ff" />
          <stop offset="0.38" stopColor="#7fd2ff" />
          <stop offset="0.72" stopColor="#3b9dff" />
          <stop offset="1" stopColor="#1f5cff" />
        </linearGradient>
        <radialGradient id="sd-glow" cx="0.3" cy="0.24" r="0.62">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="0.55" stopColor="#ffffff" stopOpacity="0.12" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sd-ptr" x1="26" y1="24" x2="40" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#1c2a55" />
          <stop offset="1" stopColor="#0a1030" />
        </linearGradient>
      </defs>
      <g fill="url(#sd-cloud)" stroke="#ffffff" strokeWidth="2.6">
        {lobes.map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />
        ))}
      </g>
      <g fill="url(#sd-cloud)">
        {lobes.map(([cx, cy, r]) => (
          <circle key={`in-${cx}-${cy}`} cx={cx} cy={cy} r={r} />
        ))}
      </g>
      <circle cx="32" cy="32" r="26" fill="url(#sd-glow)" />
      <path
        d="M29 27 L49 34.5 L35 47 Z"
        fill="url(#sd-ptr)"
        stroke="url(#sd-ptr)"
        strokeWidth="7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function GearIcon({ size = 20 }: { size?: number }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" />
    </svg>
  );
}

export function MicIcon({ size = 16 }: { size?: number }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </svg>
  );
}

export function ChevronIcon({ size = 15 }: { size?: number }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
