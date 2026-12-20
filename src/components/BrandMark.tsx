import { STEM_ORDER, STEMS } from '../data/stems';

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 40 40" width={size} height={size} role="presentation">
        <rect x="0" y="0" width="40" height="40" rx="2.5" fill="#14130e" />
        {STEM_ORDER.map((stem, index) => (
          <rect
            key={stem}
            x="18.3"
            y="4.2"
            width="3.4"
            height="9.6"
            rx="0.6"
            fill={STEMS[stem].color}
            transform={`rotate(${index * 30} 20 20)`}
          />
        ))}
        <circle cx="20" cy="20" r="5.6" fill="#14130e" />
        <circle cx="20" cy="20" r="2.6" fill="#1f35e0" />
      </svg>
    </span>
  );
}
