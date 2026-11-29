import "./logo.css";
import React from "react";

export function Logo({ size = 30 }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <div
        style={{ width: size, height: size }}
        className="relative flex items-center justify-center rounded-xl bg-[#8BA3C5] shadow-md text-[#02122F] ring-1 ring-[#8BA3C5]/30"
      >
        <svg
          width={size * 0.62}
          height={size * 0.62}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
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
      <span className="text-[19px] font-bold tracking-tight text-[#F0ECDD]">
        Civic<span className="text-[#8BA3C5] font-medium">OS</span>
      </span>
    </span>
  );
}
