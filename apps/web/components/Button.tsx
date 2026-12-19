import type { ButtonHTMLAttributes, ReactNode } from "react";

const VARIANT = {
  primary: "bg-accent text-on-accent hover:opacity-90",
  secondary: "border border-line-strong text-ink hover:bg-surface",
  danger: "border border-danger text-danger hover:bg-surface",
} as const;

export function Button({
  variant = "primary",
  children,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANT; children: ReactNode }) {
  return (
    <button
      type="submit"
      {...rest}
      className={`inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium transition-colors duration-150 ease-out disabled:opacity-50 md:min-h-9 ${VARIANT[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function ButtonLink({
  href,
  children,
  variant = "secondary",
}: {
  href: string;
  children: ReactNode;
  variant?: keyof typeof VARIANT;
}) {
  return (
    <a
      href={href}
      className={`inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium no-underline transition-colors duration-150 ease-out md:min-h-9 ${VARIANT[variant]}`}
    >
      {children}
    </a>
  );
}
