import { Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { AppShell } from "./app-shell";

export function NoAccess({ moduleName }: { moduleName: string }) {
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-2xl px-6 py-16">
        <Card className="p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <Lock className="h-5 w-5 text-muted-foreground" />
          </div>
          <h1 className="text-lg font-semibold">Access restricted</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your profile does not include access to <span className="font-medium text-foreground">{moduleName}</span>.
            Ask an administrator to assign you the right profile.
          </p>
        </Card>
      </div>
    </AppShell>
  );
}