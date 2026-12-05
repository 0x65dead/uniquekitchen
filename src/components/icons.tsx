/**
 * Interface icons.
 *
 * Inline SVG rather than an icon font or a package: three kilobytes of paths
 * against a network request and a flash of unstyled glyphs. Every icon inherits
 * `currentColor` and is marked `aria-hidden`, so the accessible name always
 * comes from the control that wraps it rather than from the drawing.
 */

type IconProps = { size?: number };

function Icon({ size = 22, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const SearchIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.6-3.6" />
  </Icon>
);

export const CartIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 4h2.2l2.3 11.4a1.6 1.6 0 0 0 1.6 1.3h8.3a1.6 1.6 0 0 0 1.6-1.2L21 8H6.2" />
    <circle cx="10" cy="20" r="1.3" />
    <circle cx="18" cy="20" r="1.3" />
  </Icon>
);

export const TagIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3.5 12.5v-9h9L21 12l-8.5 8.5z" />
    <circle cx="8" cy="8" r="1.6" />
  </Icon>
);

export const ThemeIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" />
  </Icon>
);

export const TrashIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0-0.8 12.2a1.6 1.6 0 0 1-1.6 1.5H8.4a1.6 1.6 0 0 1-1.6-1.5L6 7" />
    <path d="M10 11v6M14 11v6" />
  </Icon>
);

export const WalletIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="6" width="18" height="13" rx="3" />
    <path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H18a1 1 0 0 1 1 1v1" />
    <circle cx="16.8" cy="12.5" r="1.25" fill="currentColor" stroke="none" />
  </Icon>
);

export const UserIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="8.5" r="3.8" />
    <path d="M4.8 20a7.4 7.4 0 0 1 14.4 0" />
  </Icon>
);

export const HomeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />
  </Icon>
);

export const GridIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.4" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.4" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.4" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.4" />
  </Icon>
);

export const RulerIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="2.5" y="7.5" width="19" height="9" rx="1.5" />
    <path d="M7 7.5v3M11 7.5v4.5M15 7.5v3M19 7.5v4.5" />
  </Icon>
);

export const ChevronRightIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="m9 5 7 7-7 7" />
  </Icon>
);

/* ------------------------------------------------------ account surface -- */

/*
 * The set below exists for the account hub: a list row without an icon reads
 * as a wall of text on a phone, and these are the destinations a customer
 * actually reaches for. Same 24-unit grid and same stroke as everything above,
 * so a row that mixes them does not look assembled from two icon sets.
 */

export const BagIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5.6 8h12.8l.9 11.6a1.4 1.4 0 0 1-1.4 1.5H6.1a1.4 1.4 0 0 1-1.4-1.5z" />
    <path d="M9 8.4V6.6a3 3 0 0 1 6 0v1.8" />
  </Icon>
);

export const HeartIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 20.3 4.9 13a4.4 4.4 0 0 1 6.2-6.2l.9.9.9-.9A4.4 4.4 0 0 1 19.1 13z" />
  </Icon>
);

export const PinIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 21.4s6.4-6 6.4-10.9a6.4 6.4 0 0 0-12.8 0C5.6 15.4 12 21.4 12 21.4z" />
    <circle cx="12" cy="10.2" r="2.4" />
  </Icon>
);

export const TruckIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.9 6.6h10.3v9.8H2.9z" />
    <path d="M13.2 9.9h3.9l3 3.2v3.3h-6.9z" />
    <circle cx="7.1" cy="18.4" r="1.7" />
    <circle cx="16.9" cy="18.4" r="1.7" />
  </Icon>
);

export const ShieldIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3.3 5.2 5.8v5.4c0 4.3 2.8 7.6 6.8 9.5 4-1.9 6.8-5.2 6.8-9.5V5.8z" />
    <path d="m9.3 12 2 2.1 3.5-3.8" />
  </Icon>
);

export const HelpIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8.4" />
    <path d="M9.8 9.7a2.3 2.3 0 1 1 3.3 2.1c-.7.4-1.1 1-1.1 1.7v.3" />
    <path d="M12 17h.01" />
  </Icon>
);

export const SignOutIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M15.1 7.5V5.9a1.6 1.6 0 0 0-1.6-1.6H6.3a1.6 1.6 0 0 0-1.6 1.6v12.2a1.6 1.6 0 0 0 1.6 1.6h7.2a1.6 1.6 0 0 0 1.6-1.6v-1.6" />
    <path d="M19.3 12H9.7" />
    <path d="m16.4 8.9 3.2 3.1-3.2 3.2" />
  </Icon>
);

export const MenuIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.2 7.2h15.6M4.2 12h15.6M4.2 16.8h15.6" />
  </Icon>
);
