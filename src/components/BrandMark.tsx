import { STEM_ORDER, STEMS } from '../data/stems';

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 40 40" width={size} height={size} role="presentation">
        <rect x="0.5" y="0.5" width="39" height="39" rx="11" fill="#15171c" stroke="rgba(243,239,230,0.14)" />
        {STEM_ORDER.map((stem, index) => (
          <rect
            key={stem}
            x="18.55"
            y="4.4"
            width="2.9"
            height="9.3"
            rx="1.45"
            fill={STEMS[stem].color}
            transform={`rotate(${index * 30} 20 20)`}
          />
        ))}
        <circle cx="20" cy="20" r="5" fill="#0c0d10" />
        <circle cx="20" cy="20" r="2.7" fill="#f3efe6" />
        <circle cx="20" cy="20" r="1.1" fill="#ff5c35" />
      </svg>
    </span>
  );
}
