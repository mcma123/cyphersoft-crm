import { Link } from "@tanstack/react-router";
import { ReactNode } from "react";
import { COMPANY_NAME, PRODUCT_NAME } from "@/lib/brand";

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
          <div className="relative w-10 h-10 text-[#2DD4BF]">
            <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" fill="none">
              <path 
                d="M50,15 C30.67,15 15,30.67 15,50 C15,60 19.5,69.5 27,76 L25,95 L38,84 C41.5,85.5 45.5,86.5 50,86.5 C69.33,86.5 85,70.83 85,51.5 C85,32.17 69.33,15 50,15 Z" 
                stroke="currentColor" 
                strokeWidth="16" 
                strokeLinejoin="round"
              />
              <rect x="31" y="42" width="11" height="18" rx="5.5" fill="currentColor" />
              <rect x="58" y="42" width="11" height="18" rx="5.5" fill="currentColor" />
            </svg>
          </div>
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
            <div className="relative w-9 h-9 text-primary">
              <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" fill="none">
                <path 
                  d="M50,15 C30.67,15 15,30.67 15,50 C15,60 19.5,69.5 27,76 L25,95 L38,84 C41.5,85.5 45.5,86.5 50,86.5 C69.33,86.5 85,70.83 85,51.5 C85,32.17 69.33,15 50,15 Z" 
                  stroke="currentColor" 
                  strokeWidth="16" 
                  strokeLinejoin="round"
                />
                <rect x="31" y="42" width="11" height="18" rx="5.5" fill="currentColor" />
                <rect x="58" y="42" width="11" height="18" rx="5.5" fill="currentColor" />
              </svg>
            </div>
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