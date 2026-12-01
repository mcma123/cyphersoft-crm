import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAction, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import {
  ArrowLeft,
  CalendarClock,
  Eye,
  EyeOff,
  History,
  KeyRound,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import type { Id } from "../../../../convex/_generated/dataModel";
import { api } from "../../../../convex/_generated/api";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useSession } from "@/lib/use-session";

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : "Never";
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-background px-3 py-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 break-words text-sm font-medium">{value}</div>
    </div>
  );
}

export function AdminUserDetailPage({ userId }: { userId: string }) {
  const { can, isLoading: isSessionLoading, session } = useSession();
  const canView = can("admin");
  const user = useQuery(
    api.adminUsers.getUserDetails,
    canView ? { userId: userId as Id<"users"> } : "skip",
  );
  const setUserPassword = useAction(api.adminUsers.setUserPassword);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSetPassword(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmation) {
      setError("Password and confirmation do not match.");
      return;
    }

    setIsSaving(true);
    try {
      await setUserPassword({
        userId: userId as Id<"users">,
        newPassword: password,
      });
      setPassword("");
      setConfirmation("");
      setSuccess(
        session?.userId === userId
          ? "Password updated."
          : "Password updated. The user has been signed out of existing sessions.",
      );
    } catch (actionError) {
      setError(
        actionError instanceof ConvexError || actionError instanceof Error
          ? actionError.message
          : "Unable to set the password.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  if (!canView && !isSessionLoading) {
    return <NoAccess moduleName="Admin user management" />;
  }

  if (!user) {
    return (
      <AppShell>
        <div className="mx-auto w-full max-w-[1200px] px-6 py-6">
          <Card className="p-6 text-sm text-muted-foreground">Loading user details...</Card>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1200px] space-y-5 px-6 py-6">
        <div>
          <Button variant="ghost" size="sm" asChild className="-ml-2 mb-3 gap-1.5">
            <Link to="/settings">
              <ArrowLeft className="h-4 w-4" /> Back to user management
            </Link>
          </Button>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <Avatar className="h-14 w-14">
                <AvatarFallback className="bg-primary text-base text-primary-foreground">
                  {user.initials}
                </AvatarFallback>
              </Avatar>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold tracking-tight">{user.fullName}</h1>
                  <Badge
                    className={
                      user.status === "active"
                        ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                        : ""
                    }
                    variant={user.status === "active" ? "default" : "secondary"}
                  >
                    {user.status}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  Administrator view for @{user.username}
                </p>
              </div>
            </div>
            <Badge className="bg-primary text-primary-foreground">
              <ShieldCheck className="mr-1 h-3.5 w-3.5" /> Admin only
            </Badge>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.4fr_0.9fr]">
          <Card className="p-6">
            <div className="mb-4 flex items-center gap-2">
              <UserRound className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">Account information</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <DetailItem label="Full name" value={user.fullName} />
              <DetailItem label="Username" value={user.username} />
              <DetailItem label="Email" value={user.email ?? "Not provided"} />
              <DetailItem label="Phone" value={user.phone ?? "Not provided"} />
              <DetailItem label="Access profile" value={user.profileLabel} />
              <DetailItem label="Profile key" value={user.profileKey} />
              <DetailItem label="Account status" value={user.status} />
              <DetailItem label="User ID" value={user.id} />
              <DetailItem label="Created" value={formatDate(user.createdAt)} />
              <DetailItem
                label="Created by"
                value={
                  user.createdBy
                    ? `${user.createdBy.fullName} (@${user.createdBy.username})`
                    : "System or bootstrap"
                }
              />
              <DetailItem label="Last updated" value={formatDate(user.updatedAt)} />
              <DetailItem
                label="Updated by"
                value={
                  user.updatedBy
                    ? `${user.updatedBy.fullName} (@${user.updatedBy.username})`
                    : "No recorded update"
                }
              />
              <DetailItem label="Last login" value={formatDate(user.lastLoginAt)} />
              <DetailItem
                label="Bootstrap administrator"
                value={user.isBootstrapAdmin ? "Yes" : "No"}
              />
            </div>
          </Card>

          <Card className="h-fit p-6">
            <div className="mb-1 flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">Set user password</h2>
            </div>
            <p className="mb-4 text-sm text-muted-foreground">
              Replace this user&apos;s password. Their current password is never displayed.
            </p>

            {error ? (
              <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            ) : null}
            {success ? (
              <div className="mb-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                {success}
              </div>
            ) : null}

            <form className="space-y-4" onSubmit={handleSetPassword}>
              <div className="space-y-1.5">
                <Label htmlFor="admin-set-password">New password</Label>
                <div className="relative">
                  <Input
                    id="admin-set-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="admin-confirm-password">Confirm password</Label>
                <Input
                  id="admin-confirm-password"
                  type={showPassword ? "text" : "password"}
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  autoComplete="new-password"
                />
              </div>
              <Button type="submit" disabled={isSaving} className="w-full">
                {isSaving ? "Setting password..." : "Set password"}
              </Button>
            </form>
          </Card>
        </div>

        <Card className="p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">Recent account history</h2>
            </div>
            <Badge variant="outline">{user.auditEvents.length} events</Badge>
          </div>

          {user.auditEvents.length ? (
            <div className="rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Performed by</TableHead>
                    <TableHead>Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {user.auditEvents.map((event) => (
                    <TableRow key={event.id}>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        <CalendarClock className="mr-1.5 inline h-3.5 w-3.5" />
                        {formatDate(event.occurredAt)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{event.eventType.replaceAll(".", " ")}</Badge>
                      </TableCell>
                      <TableCell className="text-sm">{event.actorDisplayName}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {event.detail}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              No account history has been recorded yet.
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
