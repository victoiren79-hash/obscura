export default function LogoMark({ size = 28, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`logo-mark ${className}`.trim()}
    >
      <path
        d="M16 2.8 27.4 9.4v13.2L16 29.2 4.6 22.6V9.4z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="16" r="5.8" stroke="currentColor" strokeWidth="1.5" opacity="0.78" />
      <circle cx="16" cy="16" r="2.1" fill="currentColor" />
      <path
        d="M16 6.2v4M25.6 10.6l-3.5 2M25.6 21.4l-3.5-2M16 25.8v-4M6.4 21.4l3.5-2M6.4 10.6l3.5 2"
        stroke="currentColor"
        strokeWidth="1.2"
        opacity="0.45"
        strokeLinecap="round"
      />
    </svg>
  );
}
