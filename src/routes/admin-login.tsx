import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuthActions } from "@convex-dev/auth/react";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { AuthLayout } from "@/components/auth-layout";
import { getAuthErrorMessage } from "@/lib/auth-error-message";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/admin-login")({
  head: () => ({ meta: [{ title: "Admin sign in · Cyphersoft CRM" }] }),
  component: AdminLoginPage,
});

function AdminLoginPage() {
  const navigate = useNavigate();
  const { signIn } = useAuthActions();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await signIn("credentials", {
        username,
        password,
        requestedPortal: "admin",
      });
      navigate({ to: "/admin" });
    } catch (signInError) {
      setError(getAuthErrorMessage(signInError));
    }
  }

  return (
    <AuthLayout
      variant="admin"
      badge="Admin portal"
      title="Administrator sign in"
      subtitle="Restricted to workspace administrators only."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>}
        <div className="space-y-1.5">
          <Label htmlFor="u">Admin username</Label>
          <Input id="u" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. barry" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="p">Password</Label>
          <div className="relative">
            <Input id="p" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <Button type="submit" className="w-full bg-primary text-primary-foreground hover:bg-primary/90">
          <ShieldCheck className="mr-2 h-4 w-4" /> Sign in as admin
        </Button>
        <div className="text-xs text-muted-foreground text-center">
          Not an administrator?{" "}
          <Link to="/login" className="text-primary font-medium hover:underline">Go to team sign in</Link>
        </div>
        <div className="rounded-md bg-muted/60 px-3 py-2 text-[11px] text-muted-foreground">
          Demo admin: <code>barry / password</code>
        </div>
      </form>
    </AuthLayout>
  );
}
