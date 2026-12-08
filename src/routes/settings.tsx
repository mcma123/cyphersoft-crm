import { addressLinesFromText } from "../../convex/companyProfile.lib";
import { DropdownSettingsPanel } from "@/features/dropdown-options/ui/dropdown-settings-panel";
import { CompanyAiSettingsPanel, MyAiModelPanel } from "@/features/assistant/ui/ai-settings-panels";
import { FathomConnectionPanel } from "@/features/conversations/ui/fathom-connection-panel";
import { MeetTranscriptsPanel } from "@/features/conversations/ui/meet-transcripts-panel";
import { PlaybookPanel } from "@/features/conversations/ui/playbook-panel";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  Settings,
  Sparkles,
  AudioLines,
  User,
  Building,
  Users,
  Bell,
  Lock,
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
import { Textarea } from "@/components/ui/textarea";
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
  head: () => ({ meta: [{ title: "Settings - Cyphersoft CRM" }] }),
  // ?section=conversations opens that section directly (linked from the Conversations page).
  validateSearch: (search: Record<string, unknown>): { section?: string } =>
    typeof search.section === "string" ? { section: search.section } : {},
  component: SettingsPage,
});

type SectionKey =
  | "profile"
  | "workspace"
  | "users"
  | "notifications"
  | "security"
  | "dropdowns"
  | "ai"
  | "conversations";

type CompanyProfileForm = {
  companyName: string;
  legalName: string;
  website: string;
  email: string;
  phone: string;
  /** Address, one line per row (saved as addressLines). */
  addressText: string;
  vatNumber: string;
  registrationNumber: string;
  bankAccountName: string;
  bankName: string;
  bankBranch: string;
  bankAccountNumber: string;
  paymentTerms: string;
  emailSenderDomain: string;
  systemSenderName: string;
  emailSignOff: string;
  currency: string;
  timeZone: string;
};

type CompanyProfileSettings = NonNullable<FunctionReturnType<typeof api.companyProfile.getCompanyProfileSettings>>;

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
  { key: "workspace", icon: Building, label: "Company profile", adminOnly: true },
  { key: "users", icon: Users, label: "User management", adminOnly: true },
  { key: "notifications", icon: Bell, label: "Notifications" },
  { key: "security", icon: Lock, label: "Security", adminOnly: true },
  { key: "dropdowns", icon: ListChecks, label: "Dropdown fields", managerOnly: true },
  { key: "ai", icon: Sparkles, label: "AI assistant" },
  { key: "conversations", icon: AudioLines, label: "Conversations" },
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
const defaultCompanyProfileForm: CompanyProfileForm = {
  companyName: "",
  legalName: "",
  website: "",
  email: "",
  phone: "",
  addressText: "",
  vatNumber: "",
  registrationNumber: "",
  bankAccountName: "",
  bankName: "",
  bankBranch: "",
  bankAccountNumber: "",
  paymentTerms: "",
  emailSenderDomain: "",
  systemSenderName: "",
  emailSignOff: "",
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
  const { section: requestedSection } = Route.useSearch();
  const [active, setActive] = useState<SectionKey>(
    requestedSection === "conversations" ? "conversations" : isAdmin ? "workspace" : "profile",
  );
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
              Profile, workspace, users, security, dropdown fields, and the AI assistant.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-4">
          <Card className="col-span-12 p-2 md:col-span-3">
            <nav className="space-y-0.5">
              {visibleSections.map((section) => (
                <button
                  key={section.key}
                  data-assistant-target={section.key === "profile" ? "settings-my-profile" : `settings-${section.key}`}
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
            {active === "workspace" && (
              <>
                <CompanyProfilePanel />
                <CompanyLogoPanel />
              </>
            )}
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
            {active === "ai" && (
              <>
                {isAdmin && <CompanyAiSettingsPanel />}
                <MyAiModelPanel />
              </>
            )}
            {active === "conversations" && (
              <>
                <MeetTranscriptsPanel />
                <FathomConnectionPanel />
                <PlaybookPanel />
              </>
            )}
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

function companyProfileFormFrom(settings: CompanyProfileSettings): CompanyProfileForm {
  return {
    companyName: settings.companyName,
    legalName: settings.legalName,
    website: settings.website,
    email: settings.email,
    phone: settings.phone,
    addressText: settings.addressLines.join("\n"),
    vatNumber: settings.vatNumber,
    registrationNumber: settings.registrationNumber,
    bankAccountName: settings.bankAccountName,
    bankName: settings.bankName,
    bankBranch: settings.bankBranch,
    bankAccountNumber: settings.bankAccountNumber,
    paymentTerms: settings.paymentTerms,
    emailSenderDomain: settings.emailSenderDomain,
    systemSenderName: settings.systemSenderName,
    emailSignOff: settings.emailSignOff,
    currency: settings.currency,
    timeZone: settings.timeZone,
  };
}

function mutationErrorMessage(mutationError: unknown, fallback: string) {
  return mutationError instanceof ConvexError && typeof mutationError.data === "string"
    ? mutationError.data
    : mutationError instanceof Error
      ? mutationError.message
      : fallback;
}

function ProfileField({
  id,
  label,
  value,
  onChange,
  placeholder,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

// Company profile: the identity printed on quotes, invoices, delivery notes and statements and
// used for email (convex/companyProfile.ts). Blank email-identity fields use the shown defaults.
function CompanyProfilePanel() {
  const settings = useQuery(api.companyProfile.getCompanyProfileSettings, {});
  const updateCompanyProfile = useMutation(api.companyProfile.updateCompanyProfile);
  const [form, setForm] = useState<CompanyProfileForm>(defaultCompanyProfileForm);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (settings) setForm(companyProfileFormFrom(settings));
  }, [settings]);

  const set = (key: keyof CompanyProfileForm) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  async function handleSave() {
    setError(null);
    setSuccess(null);
    setIsSaving(true);
    try {
      const { addressText, ...rest } = form;
      await updateCompanyProfile({ ...rest, addressLines: addressLinesFromText(addressText) });
      setSuccess("Company profile saved. New documents and emails use it straight away.");
    } catch (mutationError) {
      setError(mutationErrorMessage(mutationError, "Failed to save the company profile."));
    } finally {
      setIsSaving(false);
    }
  }

  function handleReset() {
    setError(null);
    setSuccess(null);
    setForm(settings ? companyProfileFormFrom(settings) : defaultCompanyProfileForm);
  }

  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold">Company profile</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Your company&apos;s identity on quotes, invoices, delivery notes, statements and emails.
      </p>

      <SettingsFeedback error={error} success={success} />

      <div className="space-y-6">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Company details</h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <ProfileField id="profile-company-name" label="Company name" value={form.companyName} onChange={set("companyName")} />
            <ProfileField
              id="profile-legal-name"
              label="Legal name"
              value={form.legalName}
              onChange={set("legalName")}
              placeholder="Registered name, if different"
            />
            <ProfileField
              id="profile-website"
              label="Website"
              value={form.website}
              onChange={set("website")}
              placeholder="https://example.com"
            />
            <ProfileField
              id="profile-email"
              label="Email"
              value={form.email}
              onChange={set("email")}
              placeholder="accounts@example.com"
            />
            <ProfileField id="profile-phone" label="Phone" value={form.phone} onChange={set("phone")} />
            <div className="space-y-1.5 md:row-span-2">
              <Label htmlFor="profile-address">Address</Label>
              <Textarea
                id="profile-address"
                rows={4}
                value={form.addressText}
                onChange={(event) => set("addressText")(event.target.value)}
                placeholder={"One line per row, e.g.\n1 Example Street\nSandton, Johannesburg\nGauteng 2196"}
              />
            </div>
            <ProfileField id="profile-vat" label="VAT number" value={form.vatNumber} onChange={set("vatNumber")} />
            <ProfileField
              id="profile-registration"
              label="Registration number"
              value={form.registrationNumber}
              onChange={set("registrationNumber")}
            />
          </div>
        </section>

        <section className="space-y-3 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Banking</h3>
          <p className="text-xs text-muted-foreground">
            Printed on quotes and invoices, including PDF downloads and email attachments. Blank details are left off.
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <ProfileField id="profile-bank-account-name" label="Account name" value={form.bankAccountName} onChange={set("bankAccountName")} />
            <ProfileField id="profile-bank-name" label="Bank" value={form.bankName} onChange={set("bankName")} />
            <ProfileField id="profile-bank-branch" label="Branch" value={form.bankBranch} onChange={set("bankBranch")} />
            <ProfileField id="profile-bank-account-number" label="Account number" value={form.bankAccountNumber} onChange={set("bankAccountNumber")} />
            <ProfileField
              id="profile-payment-terms"
              label="Payment terms"
              value={form.paymentTerms}
              onChange={set("paymentTerms")}
              placeholder="30 Days from Invoice"
            />
          </div>
        </section>

        <section className="space-y-3 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Email identity</h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <ProfileField
              id="profile-sender-domain"
              label="Sender domain"
              value={form.emailSenderDomain}
              onChange={set("emailSenderDomain")}
              placeholder={settings?.defaults.emailSenderDomain}
              hint="Users' personal sender addresses are name@this domain. It must be verified in Resend."
            />
            <ProfileField
              id="profile-system-sender"
              label="System sender name"
              value={form.systemSenderName}
              onChange={set("systemSenderName")}
              placeholder={settings?.defaults.systemSenderName}
              hint="Name on automated reminders, alerts and notices."
            />
            <ProfileField
              id="profile-sign-off"
              label="Email sign-off"
              value={form.emailSignOff}
              onChange={set("emailSignOff")}
              placeholder={settings?.defaults.emailSignOff}
              hint="Closing line of demo confirmation and reschedule emails."
            />
          </div>
        </section>

        <section className="space-y-3 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Workspace</h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Currency</Label>
              <Select value={form.currency} onValueChange={set("currency")}>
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
              <Select value={form.timeZone} onValueChange={set("timeZone")}>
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
        </section>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <SettingsUpdatedAt updatedAt={settings?.updatedAt} />
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleReset} disabled={isSaving}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void handleSave()} disabled={isSaving || !settings}>
            {isSaving ? "Saving..." : "Save changes"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

const LOGO_TYPES = ["image/png", "image/jpeg"];
const LOGO_MAX_BYTES = 1024 * 1024;

// Logo printed on documents (top right of invoices, quotes, delivery notes and statements).
function CompanyLogoPanel() {
  const settings = useQuery(api.companyProfile.getCompanyProfileSettings, {});
  const generateLogoUploadUrl = useMutation(api.companyProfile.generateLogoUploadUrl);
  const setCompanyLogo = useMutation(api.companyProfile.setCompanyLogo);
  const removeCompanyLogo = useMutation(api.companyProfile.removeCompanyLogo);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);

  async function upload(file: File) {
    setError(null);
    setSuccess(null);
    if (!LOGO_TYPES.includes(file.type)) {
      setError("The logo must be a PNG or JPEG image.");
      return;
    }
    if (file.size > LOGO_MAX_BYTES) {
      setError("The logo must be 1 MB or smaller.");
      return;
    }
    setBusy("upload");
    try {
      const uploadUrl = await generateLogoUploadUrl({});
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!response.ok) throw new Error("The logo could not be uploaded. Try again.");
      const { storageId } = (await response.json()) as { storageId: string };
      await setCompanyLogo({ storageId: storageId as never });
      setSuccess("Logo saved. It now appears on documents.");
    } catch (uploadError) {
      setError(mutationErrorMessage(uploadError, "The logo could not be uploaded."));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setError(null);
    setSuccess(null);
    setBusy("remove");
    try {
      await removeCompanyLogo({});
      setSuccess("Logo removed. Documents print without a logo.");
    } catch (removeError) {
      setError(mutationErrorMessage(removeError, "The logo could not be removed."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold">Logo</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Shown at the top of quotes, invoices, delivery notes and statements. PNG or JPEG, up to 1 MB.
      </p>

      <SettingsFeedback error={error} success={success} />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex h-24 w-56 items-center justify-center rounded-md border border-dashed border-border bg-muted/30 p-2">
          {settings?.logoUrl ? (
            <img src={settings.logoUrl} alt="Company logo" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-muted-foreground">No logo</span>
          )}
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm" disabled={busy !== null}>
            <label htmlFor="company-logo-file" className="cursor-pointer">
              {busy === "upload" ? "Uploading..." : settings?.logoUrl ? "Replace logo" : "Upload logo"}
            </label>
          </Button>
          <input
            id="company-logo-file"
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            disabled={busy !== null}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
          {settings?.logoUrl ? (
            <Button variant="outline" size="sm" onClick={() => void remove()} disabled={busy !== null}>
              {busy === "remove" ? "Removing..." : "Remove"}
            </Button>
          ) : null}
        </div>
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
