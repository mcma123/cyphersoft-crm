import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { PRODUCT_NAME } from "@/lib/brand";

interface LegalPageLayoutProps {
  children: ReactNode;
  description: string;
  title: string;
}

export function LegalPageLayout({ children, description, title }: LegalPageLayoutProps) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-6 py-5">
          <Link to="/landing" className="font-semibold text-slate-950 hover:text-[#d9003a]">
            {PRODUCT_NAME}
          </Link>
          <Link to="/login" className="text-sm font-medium text-[#d9003a] hover:underline">
            Sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-12 sm:py-16">
        <div className="mb-10 border-b border-slate-200 pb-8">
          <p className="mb-3 text-sm font-semibold uppercase tracking-wider text-[#d9003a]">
            Legal
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">{title}</h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">{description}</p>
          <p className="mt-3 text-sm text-slate-500">Effective date: 16 September 2026</p>
        </div>

        <article className="space-y-9 text-base leading-7 text-slate-700">{children}</article>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-col gap-3 px-6 py-8 text-sm text-slate-600 sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} {PRODUCT_NAME}</span>
          <nav className="flex gap-5" aria-label="Legal">
            <Link to="/privacy-policy" className="hover:text-slate-950 hover:underline">
              Privacy Policy
            </Link>
            <Link to="/terms-of-service" className="hover:text-slate-950 hover:underline">
              Terms of Service
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
