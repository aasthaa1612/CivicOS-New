"use client";
import React from "react";
import { Outlet } from "react-router-dom";
import { Logo } from "@/components/logo";

export default function AuthLayout() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-base px-4">
      <div className="mb-6">
        <Logo />
      </div>
      <div className="w-full max-w-md">
        <Outlet />
      </div>
    </div>
  );
}
