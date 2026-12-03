import { Link } from "@tanstack/react-router";
import { ReactNode } from "react";
import { COMPANY_NAME, PRODUCT_NAME } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";

export function AuthLayout({
  children,
  badge,
  title,
  subtitle,
  variant = "user",
}: {
  children: ReactNode;
  badge: string;
  title: string;
  subtitle: string;
  variant?: "user" | "admin";
}) {
  const isAdmin = variant === "admin";
  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-background">
      <div
        className={`relative hidden lg:flex flex-col justify-between p-10 text-primary-foreground overflow-hidden ${
          isAdmin ? "bg-[#0A1F3C] text-white" : "bg-primary"
        }`}
      >
        <div className="absolute inset-0 opacity-20 [background-image:radial-gradient(circle_at_20%_10%,white,transparent_40%),radial-gradient(circle_at_80%_90%,white,transparent_45%)]" />
        <Link to="/landing" className="relative flex items-center gap-2.5">
          <BrandMark className="w-10 h-10" />
          <div>
            <div className="text-sm font-semibold tracking-tight">{PRODUCT_NAME}</div>
            <div className="text-[11px] uppercase tracking-widest text-primary-foreground/80">
              {isAdmin ? "Administrator portal" : "Sales workspace"}
            </div>
          </div>
        </Link>
        <div className="relative">
          <div className="inline-flex rounded-full bg-white/10 backdrop-blur px-3 py-1 text-[11px] uppercase tracking-widest">
            {badge}
          </div>
          <h1 className="mt-4 text-4xl font-extrabold leading-tight tracking-tight">
            {isAdmin ? (<>Manage your team.<br />Own the pipeline.</>) : (<>Welcome back.<br />Let's close some deals.</>)}
          </h1>
          <p className="mt-3 max-w-sm text-sm text-primary-foreground/85">
            {isAdmin
              ? "Create users, oversee performance and configure your workspace from one secure place."
              : "Pick up where you left off — your pipeline, tasks and follow-ups, all in one place."}
          </p>
        </div>
        <div className="relative text-xs text-primary-foreground/70">© {new Date().getFullYear()} {COMPANY_NAME}</div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="lg:hidden mb-6 flex items-center gap-2">
            <BrandMark className="w-9 h-9" />
            <span className="font-semibold">{PRODUCT_NAME}</span>
          </div>
          <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-primary">
            {badge}
          </span>
          <h2 className="mt-3 text-2xl font-bold tracking-tight">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}