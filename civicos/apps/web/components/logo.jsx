import "./logo.css";
import React, { useId } from "react";
import Link from "next/link";

/**
 * The CivicOS mark: an open "C" ring around a small city skyline, with a live-data signal in the opening.
 * Same drawing as /favicon.svg.
 */
export function LogoMark({ size = 30, className = "" }) {
  const gid = `civicos-bg-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d2e54" />
          <stop offset="1" stopColor="#02122F" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${gid})`} />
      <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="14.25" fill="none" stroke="#8BA3C5" strokeOpacity=".35" strokeWidth="1.5" />
      <path d="M 42.60 15.04 A 20 20 0 1 0 49.66 41.39" fill="none" stroke="#8BA3C5" strokeWidth="6" strokeLinecap="round" />
      <rect x="23" y="31" width="5" height="12" rx="1.2" fill="#F0ECDD" />
      <rect x="29.5" y="23" width="5" height="20" rx="1.2" fill="#F0ECDD" />
      <rect x="36" y="28" width="5" height="15" rx="1.2" fill="#F0ECDD" fillOpacity=".8" />
      <rect x="21" y="43" width="22" height="2.4" rx="1.2" fill="#F0ECDD" fillOpacity=".55" />
      <circle cx="51.32" cy="26.82" r="6.5" fill="none" stroke="#f08c65" strokeOpacity=".35" strokeWidth="1.5" className="civicos-signal" />
      <circle cx="51.32" cy="26.82" r="4" fill="#f08c65" />
    </svg>
  );
}

/** Mark and wordmark. Links to the home page unless href={null}. */
export function Logo({ size = 30, href = "/", showText = true }) {
  const body = (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={size} className="shrink-0 drop-shadow-md" />
      {showText ? (
        <span className="font-bold tracking-tight text-[#F0ECDD]" style={{ fontSize: Math.max(15, size * 0.63) }}>
          Civic<span className="font-medium text-[#8BA3C5]">OS</span>
        </span>
      ) : null}
    </span>
  );
  if (!href) return body;
  return (
    <Link href={href} aria-label="CivicOS home" className="inline-flex rounded-lg transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#8BA3C5]">
      {body}
    </Link>
  );
}
