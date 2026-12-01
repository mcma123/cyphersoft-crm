import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/landing")({
  head: () => ({
    meta: [
      { title: "Support Your Schools CRM" },
      {
        name: "description",
        content:
          "Support Your Schools CRM helps teams manage relationships, sales, reporting, and online meetings.",
      },
    ],
  }),
  component: LandingPage,
});

function Logo() {
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
      <div className="relative h-20 w-20 sm:h-24 sm:w-24">
        <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" fill="none">
          <path
            d="M50,15 C30.67,15 15,30.67 15,50 C15,60 19.5,69.5 27,76 L25,95 L38,84 C41.5,85.5 45.5,86.5 50,86.5 C69.33,86.5 85,70.83 85,51.5 C85,32.17 69.33,15 50,15 Z"
            stroke="#ff0a4b"
            strokeWidth="16"
            strokeLinejoin="round"
          />
          <rect x="31" y="42" width="11" height="18" rx="5.5" fill="#ff0a4b" />
          <rect x="58" y="42" width="11" height="18" rx="5.5" fill="#ff0a4b" />
        </svg>
      </div>
      <div className="flex flex-col justify-center text-center sm:text-left">
        <span className="text-3xl font-extrabold leading-tight tracking-tight text-black dark:text-white sm:text-5xl">
          Support Your Schools CRM
        </span>
        <span className="mt-1 text-sm font-semibold uppercase tracking-[0.18em] text-[#d9003a]">
          Secure Google-connected workspace
        </span>
      </div>
    </div>
  );
}

function LandingPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-background p-6 text-foreground">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(40%_40%_at_50%_40%,oklch(0.6_0.2_10/0.05),transparent)]" />

      <div className="flex w-full max-w-5xl animate-in flex-col items-center text-center duration-1000 fade-in slide-in-from-bottom-4">
        <div className="mb-10">
          <Logo />
        </div>

        <h1 className="sr-only">Support Your Schools CRM</h1>
        <p className="mb-8 max-w-2xl text-lg leading-8 text-muted-foreground">
          Manage school relationships, sales activity, reporting, and online meetings in one secure
          workspace.
        </p>

        <div className="mb-8 grid w-full gap-3 text-left md:grid-cols-3">
          <section className="rounded-xl border border-border bg-card/80 p-5 shadow-sm">
            <h2 className="font-semibold">Customer relationship management</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Organise leads, contacts, schools, opportunities, tasks, quotes, and sales activity.
            </p>
          </section>
          <section className="rounded-xl border border-border bg-card/80 p-5 shadow-sm">
            <h2 className="font-semibold">Google Calendar and Meet</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              With user permission, create requested calendar events, invitations, and Google Meet
              links.
            </p>
          </section>
          <section className="rounded-xl border border-border bg-card/80 p-5 shadow-sm">
            <h2 className="font-semibold">Analytics intelligence</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Administrators can connect read-only GA4 and Google Ads reporting for shared traffic
              and campaign insights.
            </p>
          </section>
        </div>

        <p className="mb-8 max-w-3xl text-sm leading-6 text-muted-foreground">
          Google data is used only to provide the connected features requested by authorised users.
          It is not sold or used for advertising. See our{" "}
          <Link to="/privacy-policy" className="font-medium text-[#d9003a] underline">
            Privacy Policy
          </Link>{" "}
          for details.
        </p>

        <div className="flex w-full max-w-md flex-col items-center justify-center gap-4 sm:flex-row">
          <Button
            asChild
            size="lg"
            className="h-12 w-full bg-[#ff0a4b] text-lg text-white hover:bg-[#d9003a]"
          >
            <Link to="/login">Sign In</Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-12 w-full text-lg">
            <Link to="/admin-login">Admin Access</Link>
          </Button>
        </div>
      </div>

      <footer className="mt-12 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
        <span>© {new Date().getFullYear()} Support Your Schools CRM</span>
        <Link to="/privacy-policy" className="hover:text-foreground hover:underline">
          Privacy Policy
        </Link>
        <Link to="/terms-of-service" className="hover:text-foreground hover:underline">
          Terms of Service
        </Link>
      </footer>
    </div>
  );
}
