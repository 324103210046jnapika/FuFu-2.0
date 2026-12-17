interface FuFuMarkProps {
  size?: number;
  className?: string;
}

export function FuFuMark({ size = 24, className }: FuFuMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="3.5"
        y="3.5"
        width="15"
        height="15"
        rx="3.5"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeOpacity="0.88"
      />
      <rect
        x="9.5"
        y="9.5"
        width="15"
        height="15"
        rx="3.5"
        fill="rgba(138, 107, 71, 0.1)"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeOpacity="0.45"
      />
      <path
        d="M7.5 11.5C9.2 9.4 11.8 8.3 14.5 8.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
    </svg>
  );
}
