export function EyeGiveUpMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="512" height="512" fill="#150B1B" />
      <rect x="20" y="20" width="472" height="472" stroke="#1B2B4B" strokeWidth="18" />
      <polygon points="72,256 176,144 256,172 256,348 156,328" fill="#1B2B4B" stroke="#FFFFFF" strokeWidth="16" strokeLinejoin="miter" />
      <polygon points="440,256 336,144 256,172 256,348 356,328" fill="#1B2B4B" stroke="#FFFFFF" strokeWidth="16" strokeLinejoin="miter" />
      <polygon points="184,256 256,192 328,256 256,320" fill="#FF3D0A" />
      <rect x="224" y="232" width="14" height="48" fill="#FFFFFF" />
      <rect x="249" y="214" width="14" height="84" fill="#FFFFFF" />
      <rect x="274" y="232" width="14" height="48" fill="#FFFFFF" />
      <rect x="116" y="392" width="280" height="18" fill="#1B2B4B" />
      <rect x="116" y="392" width="160" height="18" fill="#FF3D0A" />
    </svg>
  );
}

export function EyeGiveUpLogo({ size = 28, showWordmark = true }: { size?: number; showWordmark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <EyeGiveUpMark size={size} />
      {showWordmark && (
        <span
          className="font-heading text-[15px] font-bold tracking-[-0.03em] uppercase"
          style={{ color: 'var(--logo-wordmark)' }}
        >
          EYE<span style={{ color: 'var(--accent)' }}>GIVE</span>UP
        </span>
      )}
    </span>
  );
}
