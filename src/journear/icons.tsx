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

/** Google's "G" in one colour, as the system draws it (no brand colours inside Journear's providers). */
export function GoogleIcon({ size = 20 }: { size?: number }) {
  return (
    <Icon box={20} size={size}>
      <path d="M17 10.2c0-.6-.1-1.2-.2-1.7H10v3.3h4a3.4 3.4 0 0 1-1.5 2.2v1.9h2.4c1.4-1.3 2.1-3.2 2.1-5.7z" fill="currentColor" stroke="none" />
      <path d="M10 17c2 0 3.6-.6 4.9-1.7l-2.4-1.9c-.7.4-1.5.7-2.5.7-1.9 0-3.5-1.3-4.1-3H3.4v2C4.6 15.5 7.1 17 10 17z" fill="currentColor" stroke="none" opacity=".75" />
      <path d="M5.9 11.1A4.3 4.3 0 0 1 5.9 8.9v-2H3.4a7 7 0 0 0 0 6.3l2.5-2z" fill="currentColor" stroke="none" opacity=".55" />
      <path d="M10 5.9c1.1 0 2 .4 2.8 1.1l2.1-2.1A7 7 0 0 0 3.4 6.9l2.5 2c.6-1.8 2.2-3 4.1-3z" fill="currentColor" stroke="none" opacity=".9" />
    </Icon>
  );
}

export function MailIcon({ size = 16 }: { size?: number }) {
  return (
    <Icon box={20} size={size}>
      <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
      <path d="M3 6l7 5 7-5" />
    </Icon>
  );
}

export function ChevronRightIcon({ size = 16 }: { size?: number }) {
  return (
    <Icon box={16} size={size}>
      <path d="M6 4l4 4-4 4" />
    </Icon>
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
