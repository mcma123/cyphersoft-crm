import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/brand-mark";

export const Route = createFileRoute("/landing")({
  head: () => ({
    meta: [
      { title: "Cyphersoft CRM" },
      {
        name: "description",
        content:
          "Cyphersoft CRM helps teams manage relationships, sales, reporting, and online meetings.",
      },
    ],
  }),
  component: LandingPage,
});

function Logo() {
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
      <BrandMark className="h-20 w-20 sm:h-24 sm:w-24" />
      <div className="flex flex-col justify-center text-center sm:text-left">
        <span className="text-3xl font-extrabold leading-tight tracking-tight text-black dark:text-white sm:text-5xl">
          Cyphersoft CRM
        </span>
        <span className="mt-1 text-sm font-semibold uppercase tracking-[0.18em] text-primary">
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

        <h1 className="sr-only">Cyphersoft CRM</h1>
        <p className="mb-8 max-w-2xl text-lg leading-8 text-muted-foreground">
          Manage organization relationships, sales activity, reporting, and online meetings in one secure
          workspace.
        </p>

        <div className="mb-8 grid w-full gap-3 text-left md:grid-cols-3">
          <section className="rounded-xl border border-border bg-card/80 p-5 shadow-sm">
            <h2 className="font-semibold">Customer relationship management</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Organise leads, contacts, organizations, opportunities, tasks, quotes, and sales activity.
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
          <Link to="/privacy-policy" className="font-medium text-primary underline">
            Privacy Policy
          </Link>{" "}
          for details.
        </p>

        <div className="flex w-full max-w-md flex-col items-center justify-center gap-4 sm:flex-row">
          <Button
            asChild
            size="lg"
            className="h-12 w-full bg-primary text-lg text-primary-foreground hover:bg-[var(--primary-hover)]"
          >
            <Link to="/login">Sign In</Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-12 w-full text-lg">
            <Link to="/admin-login">Admin Access</Link>
          </Button>
        </div>
      </div>

      <footer className="mt-12 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
        <span>© {new Date().getFullYear()} Cyphersoft CRM</span>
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
