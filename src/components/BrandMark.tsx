const TICK_ANGLES = Array.from({ length: 12 }, (_, index) => index * 30);

/**
 * DM-12 brand mark: a dark petrol rounded square with twelve chalk radial ticks (one per stem)
 * around a signal-red hub. Matches public/favicon.svg and the desktop app icons.
 */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size, flexBasis: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32" width={size} height={size} role="presentation">
        <rect width="32" height="32" fill="#11333a" />
        <g stroke="#f1f6f4" strokeWidth="1.8" strokeLinecap="round">
          {TICK_ANGLES.map((angle) => (
            <line
              key={angle}
              x1="16"
              y1="5.5"
              x2="16"
              y2="9"
              transform={angle === 0 ? undefined : `rotate(${angle} 16 16)`}
            />
          ))}
        </g>
        <circle cx="16" cy="16" r="3.2" fill="#e02b20" />
      </svg>
    </span>
  );
}
