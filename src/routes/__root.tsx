import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { convex } from "@/lib/convex-client";
import { PRODUCT_NAME } from "@/lib/brand";
import { AssistantProvider } from "@/features/assistant/ui/assistant-provider";
import { AssistantSurfaces } from "@/features/assistant/ui/assistant-surfaces";

function normalizeConvexUrl(rawUrl: string | undefined) {
  if (!rawUrl) {
    return undefined;
  }

  try {
    const url = new URL(rawUrl);
    const shouldUpgrade =
      url.protocol === "http:" || url.protocol === "ws:";
    const isProduction = import.meta.env.PROD || process.env.NODE_ENV === "production";

    if (shouldUpgrade && isProduction) {
      url.protocol = url.protocol === "ws:" ? "wss:" : "https:";
    }

    return url.toString().replace(/\/$/, "");
  } catch {
    return rawUrl.trim();
  }
}

function getPublicRuntimeEnvScript() {
  const convexUrl = normalizeConvexUrl(
    (import.meta.env.VITE_CONVEX_URL as string | undefined) ??
      (typeof process !== "undefined"
        ? process.env.VITE_CONVEX_URL ??
          process.env.CONVEX_CLOUD_ORIGIN ??
          process.env.NEXT_PUBLIC_DEPLOYMENT_URL
      : undefined),
  );

  return `window.__APP_PUBLIC_ENV__=${JSON.stringify({
    VITE_CONVEX_URL: convexUrl,
    CONVEX_CLOUD_ORIGIN: convexUrl,
    NEXT_PUBLIC_DEPLOYMENT_URL: convexUrl,
  })};`;
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: PRODUCT_NAME },
      { name: "description", content: "Sales CRM for organizations: pipeline, quotes, meetings and outreach." },
      { name: "author", content: "Cyphersoft" },
      { property: "og:title", content: PRODUCT_NAME },
      { property: "og:description", content: "Sales CRM for organizations: pipeline, quotes, meetings and outreach." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <script dangerouslySetInnerHTML={{ __html: getPublicRuntimeEnvScript() }} />
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <ConvexAuthProvider client={convex}>
        {/* AI assistant state lives above the router so the drawer survives page changes. */}
        <AssistantProvider>
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <Outlet />
          <AssistantSurfaces />
        </AssistantProvider>
      </ConvexAuthProvider>
    </QueryClientProvider>
  );
}
