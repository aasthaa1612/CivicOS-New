import "./logo.css";
import React from "react";
import Link from "next/link";

/** The CivicOS mark: a building in a frost-blue rounded tile. Same drawing as /favicon.svg. */
export function LogoMark({ size = 30, className = "" }) {
  return (
    <div
      style={{ width: size, height: size }}
      className={`relative flex shrink-0 items-center justify-center rounded-xl bg-[#8BA3C5] text-[#02122F] shadow-md ring-1 ring-[#8BA3C5]/30 ${className}`}
    >
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M3 21h18" />
        <path d="M5 21V7l7-4 7 4v14" />
        <path d="M9 10h.01" />
        <path d="M9 14h.01" />
        <path d="M9 18h.01" />
        <path d="M15 10h.01" />
        <path d="M15 14h.01" />
        <path d="M15 18h.01" />
      </svg>
    </div>
  );
}

/** Mark and wordmark. Links to the home page unless href={null}. */
export function Logo({ size = 30, href = "/", showText = true }) {
  const body = (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={size} />
      {showText ? (
        <span className="text-[19px] font-bold tracking-tight text-[#F0ECDD]">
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
