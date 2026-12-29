export function BrandMark({ size = 28 }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="44" height="44" rx="14" fill="#D6FF4B" />
      <rect
        x="11.5"
        y="11.5"
        width="25"
        height="25"
        rx="8"
        fill="#0B0D0A"
        transform="rotate(-9 24 24)"
      />
      <circle cx="18.6" cy="18.6" r="2.7" fill="#D6FF4B" />
      <circle cx="24" cy="24" r="2.7" fill="#FF6B45" />
      <circle cx="29.4" cy="29.4" r="2.7" fill="#F1EDE2" />
    </svg>
  );
}
