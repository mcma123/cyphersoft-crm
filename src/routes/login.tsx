import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuthActions } from "@convex-dev/auth/react";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { AuthLayout } from "@/components/auth-layout";
import { getAuthErrorMessage } from "@/lib/auth-error-message";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in · Cyphersoft CRM" }] }),
  component: LoginPage,
});

function LoginPage() {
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
        requestedPortal: "team",
      });
      navigate({ to: "/" });
    } catch (signInError) {
      setError(getAuthErrorMessage(signInError));
    }
  }

  return (
    <AuthLayout badge="Team sign in" title="Sign in to your workspace" subtitle="Use the credentials provided by your administrator.">
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>}
        <div className="space-y-1.5">
          <Label htmlFor="u">Username</Label>
          <Input id="u" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. andrew" />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="p">Password</Label>
            <a className="text-xs text-primary hover:underline" href="#">Forgot?</a>
          </div>
          <div className="relative">
            <Input id="p" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <Button type="submit" className="w-full bg-primary text-primary-foreground hover:bg-primary/90">
          <LogIn className="mr-2 h-4 w-4" /> Sign in
        </Button>
        <div className="text-xs text-muted-foreground text-center">
          Are you an administrator?{" "}
          <Link to="/admin-login" className="text-primary font-medium hover:underline">Use the admin portal</Link>
        </div>
        <div className="rounded-md bg-muted/60 px-3 py-2 text-[11px] text-muted-foreground">
          Demo accounts: <code>andrew / password</code>, <code>mike / password</code>
        </div>
      </form>
    </AuthLayout>
  );
}
