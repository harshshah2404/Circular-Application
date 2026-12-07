"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

type ActionButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "primary" | "secondary" | "danger";
  icon?: ReactNode;
  loading?: boolean;
};

export default function ActionButton({
  tone = "primary",
  icon,
  loading = false,
  disabled,
  children,
  className = "",
  ...props
}: ActionButtonProps) {
  return (
    <button
      {...props}
      aria-busy={loading || undefined}
      className={`button button-${tone}${className ? ` ${className}` : ""}`}
      disabled={disabled || loading}
    >
      {icon}
      {loading ? "Working…" : children}
    </button>
  );
}
