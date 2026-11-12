import type { ReactNode } from 'react';

// The design system's line icons (Journear Passport v0.5): a 20 px grid (16 px for the small ones), 1.75 px stroke,
// round caps and joins, drawn in currentColor. Styled by .jp-ic in src/journear/journear.css.

function Icon({ box, size, children }: { box: 16 | 20; size: number; children: ReactNode }) {
  return (
    <svg className="jp-ic" viewBox={`0 0 ${box} ${box}`} width={size} height={size} aria-hidden focusable="false">
      {children}
    </svg>
  );
}

export function InfoIcon({ size = 18 }: { size?: number }) {
  return (
    <Icon box={20} size={size}>
      <circle cx="10" cy="10" r="8" />
      <path d="M10 9v5M10 6.5v.1" />
    </Icon>
  );
}

export function WarnIcon({ size = 18 }: { size?: number }) {
  return (
    <Icon box={20} size={size}>
      <path d="M10 3l8 14H2z" />
      <path d="M10 8v4M10 14.5v.1" />
    </Icon>
  );
}

export function ErrorIcon({ size = 18 }: { size?: number }) {
  return (
    <Icon box={20} size={size}>
      <circle cx="10" cy="10" r="8" />
      <path d="M7.5 7.5l5 5M12.5 7.5l-5 5" />
    </Icon>
  );
}

export function CheckCircleIcon({ size = 18 }: { size?: number }) {
  return (
    <Icon box={20} size={size}>
      <circle cx="10" cy="10" r="8" />
      <path d="M6.5 10.5l2.3 2.3L13.5 8" />
    </Icon>
  );
}
