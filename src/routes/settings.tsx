import { QUOTE_DOCUMENT_BANKING_LINES } from "../../convex/quoteDocumentPolicy.lib";
import { DropdownSettingsPanel } from "@/features/dropdown-options/ui/dropdown-settings-panel";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  Settings,
  User,
  Building,
  Users,
  Bell,
  Lock,
  FileText,
  UserPlus,
  UserX,
  Trash2,
  ShieldCheck,
  KeyRound,
  Eye,
  Mail,
  ListChecks,
  type LucideIcon,
} from "lucide-react";
import { ConvexError } from "convex/values";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useSession } from "@/lib/use-session";
import { adminProfiles, type AdminProfileKey } from "@/features/admin/domain/admin-profile";
import { api } from "../../convex/_generated/api";

export const Route = createFileRoute("/settings")({
  head: () => ({ meta: [{ title: "Settings - Relay CRM" }] }),
  component: SettingsPage,
});

type SectionKey =
  | "profile"
  | "workspace"
  | "quotes"
  | "users"
  | "notifications"
  | "security"
  | "dropdowns";

type WorkspaceSettingsForm = {
  companyName: string;
  website: string;
  currency: string;
  timeZone: string;
};

type PersonalProfileForm = {
  firstName: string;
  lastName: string;
};

type PasswordChangeForm = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

type SecuritySettingsForm = {
  requireStrongPasswords: boolean;
  requireTwoFactorAuth: boolean;
  autoSignOutMinutes: number;
};

// managerOnly: admins and sales managers (Dropdown fields).
const sections: { key: SectionKey; icon: LucideIcon; label: string; adminOnly?: boolean; managerOnly?: boolean }[] = [
  { key: "profile", icon: User, label: "My profile" },
  { key: "workspace", icon: Building, label: "Workspace", adminOnly: true },
  { key: "quotes", icon: FileText, label: "Quotes & invoices", adminOnly: true },
  { key: "users", icon: Users, label: "User management", adminOnly: true },
  { key: "notifications", icon: Bell, label: "Notifications" },
  { key: "security", icon: Lock, label: "Security", adminOnly: true },
  { key: "dropdowns", icon: ListChecks, label: "Dropdown fields", managerOnly: true },
];

const profileOptions = Object.values(adminProfiles);
const currencyOptions = [
  { value: "ZAR", label: "ZAR - South African Rand" },
  { value: "USD", label: "USD - US Dollar" },
  { value: "EUR", label: "EUR - Euro" },
  { value: "GBP", label: "GBP - British Pound" },
];
const timeZoneOptions = [
  { value: "Africa/Johannesburg", label: "Africa/Johannesburg (SAST)" },
  { value: "UTC", label: "UTC" },
  { value: "Europe/London", label: "Europe/London" },
  { value: "America/New_York", label: "America/New_York" },
];
const autoSignOutOptions = [15, 30, 60, 120, 480];
const defaultWorkspaceSettings: WorkspaceSettingsForm = {
  companyName: "Relay Solutions (Pty) Ltd",
  website: "https://relay.co.za",
  currency: "ZAR",
  timeZone: "Africa/Johannesburg",
};
const defaultSecuritySettings: SecuritySettingsForm = {
  requireStrongPasswords: true,
  requireTwoFactorAuth: false,
  autoSignOutMinutes: 30,
};
function SettingsPage() {
  const { profile } = useSession();
  const isAdmin = profile === "Admin";
  const isManager = isAdmin || profile === "Sales Manager";
  const [active, setActive] = useState<SectionKey>(isAdmin ? "workspace" : "profile");
  const visibleSections = sections.filter(
    (section) => (!section.adminOnly || isAdmin) && (!section.managerOnly || isManager),
  );

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Settings className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
            <p className="text-sm text-muted-foreground">
              Profile, workspace, users, security, and dropdown fields.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-4">
          <Card className="col-span-12 p-2 md:col-span-3">
            <nav className="space-y-0.5">
              {visibleSections.map((section) => (
                <button
                  key={section.key}
                  onClick={() => setActive(section.key)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm transition ${
                    active === section.key
                      ? "bg-primary/10 font-medium text-primary"
                      : "text-foreground hover:bg-muted"
                  }`}
                >
                  <section.icon className="h-4 w-4" />
                  <span className="flex-1 text-left">{section.label}</span>
                  {(section.adminOnly || section.managerOnly) && <ShieldCheck className="h-3.5 w-3.5 text-primary" />}
                </button>
              ))}
            </nav>
          </Card>

          <div className="col-span-12 space-y-4 md:col-span-9">
            {active === "profile" && (
              <>
                <MyProfilePanel />
                <EmailsSettingsNotice />
              </>
            )}
            {active === "workspace" && <WorkspaceSettingsPanel />}
            {active === "quotes" && <QuotePaymentSettingsPanel />}
            {active === "users" && <UserManagement />}

            {active === "notifications" && (
              <Card className="p-6">
                <h2 className="text-base font-semibold">Notifications</h2>
                <div className="mt-4 space-y-3">
                  {[
                    "New lead assigned to me",
                    "Deal stage changed",
                    "Task due today",
                    "Weekly pipeline digest",
                  ].map((notification, index) => (
                    <div
                      key={notification}
                      className="flex items-center justify-between border-b border-border pb-3 last:border-0 last:pb-0"
                    >
                      <span className="text-sm">{notification}</span>
                      <Switch defaultChecked={index < 3} />
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {active === "security" && <SecuritySettingsPanel />}
            {active === "dropdowns" && isManager && <DropdownSettingsPanel />}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function EmailsSettingsNotice() {
  return (
    <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <Mail className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">
          Email sender, signature and price list now live in Emails → Settings.
        </p>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link to="/emails" search={{ section: "settings" }}>
          Open Emails settings
        </Link>
      </Button>
    </Card>
  );
}

function MyProfilePanel() {
  const viewerProfile = useQuery(api.adminUsers.getMyProfile, {});
  const updateMyProfile = useMutation(api.adminUsers.updateMyProfile);
  const changeMyPassword = useAction(api.adminUsers.changeMyPassword);
  const [profileForm, setProfileForm] = useState<PersonalProfileForm>({
    firstName: "",
    lastName: "",
  });
  const [passwordForm, setPasswordForm] = useState<PasswordChangeForm>({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  useEffect(() => {
    if (!viewerProfile) {
      return;
    }

    setProfileForm({
      firstName: viewerProfile.firstName,
      lastName: viewerProfile.lastName,
    });
  }, [viewerProfile]);

  async function handleSaveProfile() {
    setProfileError(null);
    setProfileSuccess(null);
    setIsSavingProfile(true);

    try {
      await updateMyProfile(profileForm);
      setProfileSuccess("Profile details saved.");
    } catch (mutationError) {
      setProfileError(
        mutationError instanceof ConvexError || mutationError instanceof Error
          ? mutationError.message
          : "Failed to save profile details.",
      );
    } finally {
      setIsSavingProfile(false);
    }
  }

  function handleResetProfile() {
    setProfileError(null);
    setProfileSuccess(null);

    if (!viewerProfile) {
      setProfileForm({ firstName: "", lastName: "" });
      return;
    }

    setProfileForm({
      firstName: viewerProfile.firstName,
      lastName: viewerProfile.lastName,
    });
  }

  async function handleChangePassword() {
    setPasswordError(null);
    setPasswordSuccess(null);

    if (passwordForm.newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }

    setIsChangingPassword(true);
    try {
      await changeMyPassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
      setPasswordSuccess("Password updated.");
    } catch (actionError) {
      setPasswordError(
        actionError instanceof ConvexError || actionError instanceof Error
          ? actionError.message
          : "Failed to update password.",
      );
    } finally {
      setIsChangingPassword(false);
    }
  }

  if (!viewerProfile) {
    return (
      <Card className="p-6">
        <div className="text-sm text-muted-foreground">Loading your profile...</div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex items-start gap-3">
          <Avatar className="h-12 w-12">
            <AvatarFallback className="bg-primary text-sm text-primary-foreground">
              {viewerProfile.initials}
            </AvatarFallback>
          </Avatar>
          <div>
            <h2 className="text-base font-semibold">My profile</h2>
            <p className="text-sm text-muted-foreground">
              Update your name here. Changes sync back to admin user management.
            </p>
          </div>
        </div>

        <SettingsFeedback error={profileError} success={profileSuccess} />

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="profile-first-name">First name</Label>
            <Input
              id="profile-first-name"
              value={profileForm.firstName}
              onChange={(event) =>
                setProfileForm((current) => ({ ...current, firstName: event.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="profile-last-name">Last name</Label>
            <Input
              id="profile-last-name"
              value={profileForm.lastName}
              onChange={(event) =>
                setProfileForm((current) => ({ ...current, lastName: event.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="profile-username">Username</Label>
            <Input id="profile-username" value={viewerProfile.username} disabled />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="profile-role">Profile</Label>
            <Input id="profile-role" value={viewerProfile.profileLabel} disabled />
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <SettingsUpdatedAt updatedAt={viewerProfile.updatedAt ?? viewerProfile.createdAt} />
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleResetProfile}
              disabled={isSavingProfile}
            >
              Cancel
            </Button>
            <Button size="sm" onClick={() => void handleSaveProfile()} disabled={isSavingProfile}>
              {isSavingProfile ? "Saving..." : "Save changes"}
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-6">
        <h2 className="text-base font-semibold">Change password</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Your new password applies immediately and remains visible to administrators only as an
          updated account record, not as plain text.
        </p>

        <SettingsFeedback error={passwordError} success={passwordSuccess} />

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="profile-current-password">Current password</Label>
            <Input
              id="profile-current-password"
              type="password"
              value={passwordForm.currentPassword}
              onChange={(event) =>
                setPasswordForm((current) => ({
                  ...current,
                  currentPassword: event.target.value,
                }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="profile-new-password">New password</Label>
            <Input
              id="profile-new-password"
              type="password"
              value={passwordForm.newPassword}
              onChange={(event) =>
                setPasswordForm((current) => ({ ...current, newPassword: event.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="profile-confirm-password">Confirm new password</Label>
            <Input
              id="profile-confirm-password"
              type="password"
              value={passwordForm.confirmPassword}
              onChange={(event) =>
                setPasswordForm((current) => ({
                  ...current,
                  confirmPassword: event.target.value,
                }))
              }
            />
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <Button
            size="sm"
            onClick={() => void handleChangePassword()}
            disabled={isChangingPassword}
          >
            {isChangingPassword ? "Updating..." : "Update password"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function WorkspaceSettingsPanel() {
  const workspaceSettings = useQuery(api.adminSettings.getWorkspaceSettings, {});
  const updateWorkspaceSettings = useMutation(api.adminSettings.updateWorkspaceSettings);
  const [form, setForm] = useState<WorkspaceSettingsForm>(defaultWorkspaceSettings);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!workspaceSettings) {
      return;
    }

    setForm({
      companyName: workspaceSettings.companyName,
      website: workspaceSettings.website,
      currency: workspaceSettings.currency,
      timeZone: workspaceSettings.timeZone,
    });
  }, [workspaceSettings]);

  async function handleSave() {
    setError(null);
    setSuccess(null);
    setIsSaving(true);

    try {
      await updateWorkspaceSettings(form);
      setSuccess("Workspace settings saved.");
    } catch (mutationError) {
      setError(
        mutationError instanceof ConvexError || mutationError instanceof Error
          ? mutationError.message
          : "Failed to save workspace settings.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  function handleReset() {
    setError(null);
    setSuccess(null);

    if (!workspaceSettings) {
      setForm(defaultWorkspaceSettings);
      return;
    }

    setForm({
      companyName: workspaceSettings.companyName,
      website: workspaceSettings.website,
      currency: workspaceSettings.currency,
      timeZone: workspaceSettings.timeZone,
    });
  }

  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold">Workspace details</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Your organization&apos;s profile within Relay CRM.
      </p>

      <SettingsFeedback error={error} success={success} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="workspace-company-name">Company name</Label>
          <Input
            id="workspace-company-name"
            value={form.companyName}
            onChange={(event) =>
              setForm((current) => ({ ...current, companyName: event.target.value }))
            }
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="workspace-website">Website</Label>
          <Input
            id="workspace-website"
            value={form.website}
            onChange={(event) =>
              setForm((current) => ({ ...current, website: event.target.value }))
            }
            placeholder="https://example.com"
          />
        </div>

        <div className="space-y-1.5">
          <Label>Currency</Label>
          <Select
            value={form.currency}
            onValueChange={(value) => setForm((current) => ({ ...current, currency: value }))}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {currencyOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>Time zone</Label>
          <Select
            value={form.timeZone}
            onValueChange={(value) => setForm((current) => ({ ...current, timeZone: value }))}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {timeZoneOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <SettingsUpdatedAt updatedAt={workspaceSettings?.updatedAt} />
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleReset} disabled={isSaving}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void handleSave()} disabled={isSaving}>
            {isSaving ? "Saving..." : "Save changes"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function QuotePaymentSettingsPanel() {
  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold">Quote and invoice payment details</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        These fixed banking details appear on every quote and invoice, including PDF downloads and email attachments.
      </p>
      <div className="space-y-1 text-sm">
        <div className="font-semibold">Banking Details</div>
        {QUOTE_DOCUMENT_BANKING_LINES.map((line) => <div key={line}>{line}</div>)}
      </div>
    </Card>
  );
}

function SecuritySettingsPanel() {
  const securitySettings = useQuery(api.adminSettings.getSecuritySettings, {});
  const updateSecuritySettings = useMutation(api.adminSettings.updateSecuritySettings);
  const [form, setForm] = useState<SecuritySettingsForm>(defaultSecuritySettings);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!securitySettings) {
      return;
    }

    setForm({
      requireStrongPasswords: securitySettings.requireStrongPasswords,
      requireTwoFactorAuth: securitySettings.requireTwoFactorAuth,
      autoSignOutMinutes: securitySettings.autoSignOutMinutes,
    });
  }, [securitySettings]);

  async function handleSave() {
    setError(null);
    setSuccess(null);
    setIsSaving(true);

    try {
      await updateSecuritySettings(form);
      setSuccess("Security settings saved.");
    } catch (mutationError) {
      setError(
        mutationError instanceof ConvexError || mutationError instanceof Error
          ? mutationError.message
          : "Failed to save security settings.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  function handleReset() {
    setError(null);
    setSuccess(null);

    if (!securitySettings) {
      setForm(defaultSecuritySettings);
      return;
    }

    setForm({
      requireStrongPasswords: securitySettings.requireStrongPasswords,
      requireTwoFactorAuth: securitySettings.requireTwoFactorAuth,
      autoSignOutMinutes: securitySettings.autoSignOutMinutes,
    });
  }

  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold">Security</h2>
      <p className="mb-4 text-sm text-muted-foreground">Workspace-wide security defaults.</p>

      <SettingsFeedback error={error} success={success} />

      <div className="space-y-3">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <div className="text-sm font-medium">Require strong passwords</div>
            <div className="text-xs text-muted-foreground">
              Enforce stronger password choices for administrator-managed accounts.
            </div>
          </div>
          <Switch
            checked={form.requireStrongPasswords}
            onCheckedChange={(checked) =>
              setForm((current) => ({ ...current, requireStrongPasswords: checked }))
            }
          />
        </div>

        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <div className="text-sm font-medium">Enforce two-factor authentication</div>
            <div className="text-xs text-muted-foreground">
              Persist the policy now so the backend contract is ready for future MFA rollout.
            </div>
          </div>
          <Switch
            checked={form.requireTwoFactorAuth}
            onCheckedChange={(checked) =>
              setForm((current) => ({ ...current, requireTwoFactorAuth: checked }))
            }
          />
        </div>

        <div className="space-y-1.5">
          <Label>Auto sign-out after idle period</Label>
          <Select
            value={String(form.autoSignOutMinutes)}
            onValueChange={(value) =>
              setForm((current) => ({
                ...current,
                autoSignOutMinutes: Number(value),
              }))
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {autoSignOutOptions.map((minutes) => (
                <SelectItem key={minutes} value={String(minutes)}>
                  {minutes} minutes
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <SettingsUpdatedAt updatedAt={securitySettings?.updatedAt} />
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleReset} disabled={isSaving}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void handleSave()} disabled={isSaving}>
            {isSaving ? "Saving..." : "Save changes"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function SettingsFeedback({ error, success }: { error: string | null; success: string | null }) {
  if (!error && !success) {
    return null;
  }

  return (
    <div
      className={`mb-4 rounded-md border px-3 py-2 text-xs ${
        error
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : "border-emerald-300 bg-emerald-50 text-emerald-700"
      }`}
    >
      {error ?? success}
    </div>
  );
}

function SettingsUpdatedAt({ updatedAt }: { updatedAt?: string }) {
  if (!updatedAt) {
    return <p className="text-xs text-muted-foreground">No persisted changes yet.</p>;
  }

  return (
    <p className="text-xs text-muted-foreground">
      Last updated {new Date(updatedAt).toLocaleString()}
    </p>
  );
}

function UserManagement() {
  const [open, setOpen] = useState(false);
  const users = useQuery(api.adminUsers.listUsers, {}) ?? [];
  const updateUserProfile = useMutation(api.adminUsers.updateUserProfile);
  const deactivateUser = useAction(api.adminUsers.deactivateUser);
  const deleteUser = useAction(api.adminUsers.deleteUser);
  const { session } = useSession();
  const [pendingProfileUserId, setPendingProfileUserId] = useState<string | null>(null);
  const [pendingDeactivateUserId, setPendingDeactivateUserId] = useState<string | null>(null);
  const [pendingDeleteUserId, setPendingDeleteUserId] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<{
    id: string;
    fullName: string;
    username: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleProfileChange(userId: string, profileKey: AdminProfileKey) {
    setError(null);
    setSuccess(null);
    setPendingProfileUserId(userId);
    try {
      await updateUserProfile({
        userId: userId as never,
        profileKey,
      });
    } catch (mutationError) {
      setError(
        mutationError instanceof ConvexError || mutationError instanceof Error
          ? mutationError.message
          : "Failed to update user profile.",
      );
    } finally {
      setPendingProfileUserId(null);
    }
  }

  async function handleDeactivateUser(userId: string) {
    setError(null);
    setSuccess(null);
    setPendingDeactivateUserId(userId);
    try {
      await deactivateUser({
        userId: userId as never,
      });
      setSuccess("User access was disabled. The account can now be permanently deleted.");
    } catch (actionError) {
      setError(
        actionError instanceof ConvexError || actionError instanceof Error
          ? actionError.message
          : "Failed to deactivate user.",
      );
    } finally {
      setPendingDeactivateUserId(null);
    }
  }

  async function handleDeleteUser() {
    if (!deleteCandidate) return;

    setError(null);
    setSuccess(null);
    setPendingDeleteUserId(deleteCandidate.id);
    try {
      await deleteUser({
        userId: deleteCandidate.id as never,
      });
      setSuccess(
        `${deleteCandidate.fullName} was permanently deleted. The username "${deleteCandidate.username}" can be used again.`,
      );
      setDeleteCandidate(null);
    } catch (actionError) {
      setError(
        actionError instanceof ConvexError || actionError instanceof Error
          ? actionError.message
          : "Failed to permanently delete user.",
      );
    } finally {
      setPendingDeleteUserId(null);
    }
  }

  return (
    <Card className="p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">User management</h2>
            <Badge className="bg-primary text-primary-foreground">Admin only</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Create user accounts, update profiles, disable access, and permanently delete disabled
            accounts. Only admins can manage users.
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" className="bg-primary text-primary-foreground hover:bg-primary/90">
              <UserPlus className="mr-1.5 h-4 w-4" /> Add user
            </Button>
          </DialogTrigger>
          <CreateUserDialog onCreated={() => setOpen(false)} />
        </Dialog>
      </div>

      <div className="mt-4">
        <SettingsFeedback error={error} success={success} />
      </div>

      <div className="mt-5 rounded-md border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Username</TableHead>
              <TableHead>Profile</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="w-[80px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => (
              <TableRow key={user.id}>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <Avatar className="h-8 w-8">
                      <AvatarFallback className="bg-primary text-xs text-primary-foreground">
                        {user.initials}
                      </AvatarFallback>
                    </Avatar>
                    <Link
                      to="/admin/users/$userId"
                      params={{ userId: user.id }}
                      className="font-medium hover:text-primary hover:underline"
                    >
                      {user.fullName}
                    </Link>
                  </div>
                </TableCell>
                <TableCell className="font-mono text-xs">{user.username}</TableCell>
                <TableCell>
                  <Select
                    value={user.profileKey}
                    onValueChange={(value) => {
                      void handleProfileChange(user.id, value as AdminProfileKey);
                    }}
                    disabled={pendingProfileUserId === user.id || user.status === "disabled"}
                  >
                    <SelectTrigger className="h-8 w-[210px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {profileOptions.map((profile) => (
                        <SelectItem key={profile.key} value={profile.key}>
                          {profile.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Badge
                    variant={user.status === "active" ? "default" : "secondary"}
                    className={
                      user.status === "active"
                        ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                        : ""
                    }
                  >
                    {user.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {new Date(user.createdAt).toLocaleDateString()}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" asChild>
                      <Link
                        to="/admin/users/$userId"
                        params={{ userId: user.id }}
                        aria-label={`View ${user.fullName}`}
                      >
                        <Eye className="h-4 w-4" />
                      </Link>
                    </Button>
                    {!user.isBootstrapAdmin &&
                      session?.userId !== user.id &&
                      (user.status === "disabled" ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setDeleteCandidate({
                              id: user.id,
                              fullName: user.fullName,
                              username: user.username,
                            });
                          }}
                          disabled={pendingDeleteUserId === user.id}
                          className="text-destructive hover:text-destructive"
                          aria-label={`Permanently delete ${user.fullName}`}
                          title="Delete permanently"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            void handleDeactivateUser(user.id);
                          }}
                          disabled={pendingDeactivateUserId === user.id}
                          className="text-muted-foreground hover:text-destructive"
                          aria-label={`Disable ${user.fullName}`}
                          title="Disable user"
                        >
                          <UserX className="h-4 w-4" />
                        </Button>
                      ))}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <AlertDialog
        open={deleteCandidate !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen && !pendingDeleteUserId) setDeleteCandidate(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this user permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteCandidate
                ? `${deleteCandidate.fullName} (${deleteCandidate.username}) will lose their login account and personal settings. The username will become available again. Historical CRM and audit records will be kept. This action cannot be undone.`
                : "This action cannot be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pendingDeleteUserId !== null}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={pendingDeleteUserId !== null}
              onClick={(event) => {
                event.preventDefault();
                void handleDeleteUser();
              }}
            >
              {pendingDeleteUserId ? "Deleting..." : "Delete permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function CreateUserDialog({ onCreated }: { onCreated: () => void }) {
  const createUser = useAction(api.adminUsers.createUser);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState<AdminProfileKey>("sales_only");
  const [err, setErr] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setErr(null);
    if (!name.trim() || !username.trim() || password.length < 8) {
      setErr("Name, username and a password of at least 8 characters are required.");
      return;
    }

    setIsSubmitting(true);
    try {
      await createUser({
        fullName: name.trim(),
        username: username.trim(),
        password,
        profileKey: profile,
      });
      setName("");
      setUsername("");
      setPassword("");
      setProfile("sales_only");
      onCreated();
    } catch (actionError) {
      setErr(
        actionError instanceof ConvexError || actionError instanceof Error
          ? actionError.message
          : "Failed to create user.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-primary" /> Add a new user
        </DialogTitle>
        <DialogDescription>
          Create login credentials. The user can sign in at the team portal.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-3">
        {err && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {err}
          </div>
        )}
        <div className="space-y-1.5">
          <Label>Full name</Label>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Jane Doe"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Username</Label>
          <Input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="jane"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5" /> Temporary password
          </Label>
          <Input
            type="text"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="At least 8 characters"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Profile</Label>
          <Select value={profile} onValueChange={(value) => setProfile(value as AdminProfileKey)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {profileOptions.map((option) => (
                <SelectItem key={option.key} value={option.key}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-1 text-[11px] text-muted-foreground">
            The profile controls which modules and actions the user can access.
          </p>
        </div>
        <DialogFooter className="mt-2">
          <Button
            type="submit"
            disabled={isSubmitting}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            Create user
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
