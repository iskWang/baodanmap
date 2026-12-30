import type { ReactNode } from "react";
import type { IconProps, TerritoryIconProps } from "./types";

function SvgBase({
  size = 20,
  className,
  children,
}: IconProps & { readonly children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function BrandMarkIcon({ size = 22, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3Z" />
      <path d="M9 11.5h6" />
      <path d="M9 14.5h4" />
    </SvgBase>
  );
}

export function TerritoryIcon({
  code,
  size = 20,
  className,
}: TerritoryIconProps) {
  switch (code) {
    case "hospitalization":
      return (
        <SvgBase size={size} className={className}>
          <path d="M3 7v11" />
          <path d="M3 14h18v4" />
          <path d="M7 14v-3a2 2 0 0 1 2-2h9a3 3 0 0 1 3 3v2" />
          <circle cx="7" cy="9" r="1.5" />
        </SvgBase>
      );
    case "surgery":
      return (
        <SvgBase size={size} className={className}>
          <path d="M12 4v16" />
          <path d="M4 12h16" />
          <rect x="6" y="6" width="12" height="12" rx="3" />
        </SvgBase>
      );
    case "actual_expense":
      return (
        <SvgBase size={size} className={className}>
          <path d="M5 4h14v16l-2.5-1.5L14 20l-2-1.5L10 20l-2.5-1.5L5 20V4Z" />
          <path d="M9 9h6" />
          <path d="M9 13h4" />
        </SvgBase>
      );
    case "cancer":
      return (
        <SvgBase size={size} className={className}>
          <path d="M12 20c4.5-3.2 7-6.8 7-10.5A4.5 4.5 0 0 0 12 6.2 4.5 4.5 0 0 0 5 9.5C5 13.2 7.5 16.8 12 20Z" />
          <path d="M12 10v4" />
          <path d="M10 12h4" />
        </SvgBase>
      );
    case "critical_illness":
      return (
        <SvgBase size={size} className={className}>
          <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />
        </SvgBase>
      );
    case "accident":
      return (
        <SvgBase size={size} className={className}>
          <path d="M13 3 4.5 14h6.5l-1 7L19.5 10H13l0-7Z" />
        </SvgBase>
      );
    case "life":
      return (
        <SvgBase size={size} className={className}>
          <path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9Z" />
          <path d="M12 12v7a2 2 0 0 1-4 0" />
        </SvgBase>
      );
    case "other":
      return (
        <SvgBase size={size} className={className}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
        </SvgBase>
      );
  }
}

export function SearchIcon({ size = 18, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </SvgBase>
  );
}

export function ArrowRightIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </SvgBase>
  );
}

export function CameraIcon({ size = 18, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Z" />
      <circle cx="12" cy="13" r="3.2" />
    </SvgBase>
  );
}

export function FileTextIcon({ size = 18, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
      <path d="M14 3v5h5" />
      <path d="M8 13h8" />
      <path d="M8 17h5" />
    </SvgBase>
  );
}

export function ExternalLinkIcon({ size = 15, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M14 4h6v6" />
      <path d="M10 14 20 4" />
      <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </SvgBase>
  );
}

export function InfoIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </SvgBase>
  );
}

export function ChevronDownIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="m6 9 6 6 6-6" />
    </SvgBase>
  );
}

export function PlusIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </SvgBase>
  );
}

export function CheckIcon({ size = 15, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </SvgBase>
  );
}

export function XIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </SvgBase>
  );
}

export function HomeNavIcon({ size = 18, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </SvgBase>
  );
}

export function EventNavIcon({ size = 18, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
      <rect x="9" y="3" width="6" height="4" rx="1" />
      <path d="M9 12h6" />
      <path d="M9 16h4" />
    </SvgBase>
  );
}

export function LibraryNavIcon({ size = 18, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5V5.5Z" />
      <path d="M8 7h8" />
      <path d="M8 11h6" />
    </SvgBase>
  );
}

export function EyeIcon({ size = 17, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="2.75" />
    </SvgBase>
  );
}

export function EyeOffIcon({ size = 17, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M3 3l18 18" />
      <path d="M10.5 6.2A9.7 9.7 0 0 1 12 6c6 0 9.5 6 9.5 6a16.8 16.8 0 0 1-3.3 4.1" />
      <path d="M6.4 6.4A16.5 16.5 0 0 0 2.5 12s3.5 6 9.5 6c1.5 0 2.9-.3 4.1-.9" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </SvgBase>
  );
}

export function ChevronLeftIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="m15 18-6-6 6-6" />
    </SvgBase>
  );
}

export function ChevronRightIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="m9 18 6-6-6-6" />
    </SvgBase>
  );
}

export function UserIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </SvgBase>
  );
}

export function LogOutIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
    </SvgBase>
  );
}

export function CompassIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" />
    </SvgBase>
  );
}

export function ShieldCheckIcon({ size = 16, className }: IconProps) {
  return (
    <SvgBase size={size} className={className}>
      <path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3Z" />
      <path d="m9 12.2 2.2 2.2 4.3-4.4" />
    </SvgBase>
  );
}
