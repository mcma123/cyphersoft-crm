import { users as seedUsers } from "./mock-data";

// ---------- Profiles & Permissions ----------

export type Profile =
  | "Sales Only"
  | "Sales + Development"
  | "Product / Stock Manager"
  | "Sales Manager"
  | "Admin";

export const ALL_PROFILES: Profile[] = [
  "Sales Only",
  "Sales + Development",
  "Product / Stock Manager",
  "Sales Manager",
  "Admin",
];

export type ModuleKey =
  | "dashboard"
  | "organizations"
  | "organization-contacts"
  | "organogram"
  | "contacts"
  | "leads"
  | "qualified-leads"
  | "deals"
  | "forecast"
  | "quotes"
  | "activity"
  | "demos"
  | "tasks"
  | "calendar"
  | "products"
  | "stock"
  | "reports"
  | "lead-intelligence"
  | "lead-hunter"
  | "conversations"
  | "social"
  | "automations"
  | "messages"
  | "dev-work"
  | "emails"
  | "whatsapp"
  | "settings"
  | "admin"
  | "audit-logs"
  | "owner";

export type Action =
  | "view"
  | "create"
  | "edit"
  | "delete"
  | "export"
  | "assign"
  | "approve"
  | "manage_settings";

type ModulePerms = Partial<Record<Action, boolean>>;
type ProfileMatrix = Partial<Record<ModuleKey, ModulePerms>>;

const FULL: ModulePerms = {
  view: true, create: true, edit: true, delete: true,
  export: true, assign: true, approve: true, manage_settings: true,
};
const READ: ModulePerms = { view: true, export: true };
const RW: ModulePerms = { view: true, create: true, edit: true, export: true };

const salesCore: ProfileMatrix = {
  dashboard: { view: true },
  organizations: { ...RW, assign: true },
  "organization-contacts": RW,
  organogram: { view: true },
  contacts: RW,
  leads: { ...RW, delete: true, assign: true },
  "qualified-leads": RW,
  deals: { ...RW, delete: true },
  forecast: { view: true, edit: true },
  quotes: { ...RW, delete: true, approve: false },
  activity: RW,
  demos: RW,
  tasks: { ...RW, delete: true },
  calendar: { view: true, create: true, edit: true },
  products: READ,
  reports: { view: true },
  "lead-intelligence": { view: true },
  "lead-hunter": { view: true, create: true },
  conversations: { view: true, edit: true },
  automations: { view: true, create: true, edit: true },
  messages: { view: true, create: true, edit: true },
  emails: RW,
  whatsapp: RW,
  settings: { view: true },
};

export const PERMISSIONS: Record<Profile, ProfileMatrix> = {
  "Sales Only": salesCore,

  "Sales + Development": {
    ...salesCore,
    "dev-work": RW,
  },

  "Product / Stock Manager": {
    dashboard: { view: true },
    products: FULL,
    stock: FULL,
    reports: { view: true, export: true },
    "lead-intelligence": { view: true },
    "lead-hunter": { view: true, create: true },
    automations: { view: true, create: true, edit: true },
    messages: { view: true, create: true, edit: true },
    emails: { view: true },
    whatsapp: { view: true },
    settings: { view: true },
    activity: RW,
    // read-only sales demand context:
    deals: READ,
    forecast: READ,
    leads: READ,
    organizations: READ,
  },

  "Sales Manager": {
    ...salesCore,
    leads: FULL,
    deals: FULL,
    quotes: { ...FULL, approve: true },
    reports: RW,
    products: { ...RW, delete: true },
    stock: RW,
    forecast: { view: true, edit: true, approve: true },
    activity: RW,
    social: FULL,
  },

  Admin: Object.fromEntries(
    [
      "dashboard","organizations","organization-contacts","organogram","contacts","leads",
      "qualified-leads","deals","forecast","quotes","activity","demos","tasks",
      "calendar","products","stock","reports","dev-work",
      "lead-intelligence","lead-hunter","conversations","social","automations","messages","emails","whatsapp",
      "settings","admin","audit-logs","owner",
    ].map((k) => [k, FULL]),
  ) as ProfileMatrix,
};

export function can(profile: Profile, mod: ModuleKey, action: Action = "view"): boolean {
  return PERMISSIONS[profile]?.[mod]?.[action] === true;
}

export function isReadOnly(profile: Profile, mod: ModuleKey): boolean {
  return can(profile, mod, "view") && !can(profile, mod, "edit") && !can(profile, mod, "create");
}

// ---------- Users & sessions ----------

export type StoredUser = {
  id: string;
  name: string;
  username: string;
  password: string;
  profile: Profile;
  initials: string;
  createdAt: string;
};

const USERS_KEY = "cyphersoft.users.v2";
const SESSION_KEY = "cyphersoft.session.v2";
const AUDIT_KEY = "cyphersoft.audit.v2";

function seed(): StoredUser[] {
  const profileFor = (role: string, idx: number): Profile => {
    if (role === "Admin") return "Admin";
    if (role === "Sales Manager") return "Sales Manager";
    // Spread other reps across the remaining profiles for demo coverage
    const pool: Profile[] = ["Sales Only", "Sales + Development", "Product / Stock Manager"];
    return pool[idx % pool.length];
  };
  return seedUsers.map((u, i) => ({
    id: u.id,
    name: u.name,
    username: u.name.toLowerCase().split(" ")[0],
    password: "password",
    profile: profileFor(u.role, i),
    initials: u.initials,
    createdAt: new Date(Date.now() - i * 86400000).toISOString(),
  }));
}

export function getUsers(): StoredUser[] {
  if (typeof window === "undefined") return seed();
  const raw = localStorage.getItem(USERS_KEY);
  if (!raw) {
    const s = seed();
    localStorage.setItem(USERS_KEY, JSON.stringify(s));
    return s;
  }
  try {
    const parsed = JSON.parse(raw) as StoredUser[];
    // Migrate old shape that used `role` -> `profile`
    const migrated = parsed.map((u: any) => {
      if (u.profile) return u as StoredUser;
      const role = u.role as string | undefined;
      const profile: Profile =
        role === "Admin" ? "Admin"
        : role === "Sales Manager" ? "Sales Manager"
        : "Sales Only";
      return { ...u, profile } as StoredUser;
    });
    return migrated;
  } catch { return seed(); }
}

export function saveUsers(list: StoredUser[]) {
  localStorage.setItem(USERS_KEY, JSON.stringify(list));
  window.dispatchEvent(new Event("cyphersoft.users.changed"));
}

export function addUser(input: Omit<StoredUser, "id" | "initials" | "createdAt">) {
  const list = getUsers();
  const initials = input.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  const user: StoredUser = {
    ...input,
    id: "u" + Math.random().toString(36).slice(2, 8),
    initials,
    createdAt: new Date().toISOString(),
  };
  saveUsers([...list, user]);
  logEvent("user.created", `${user.name} (${user.profile})`);
  return user;
}

export function deleteUser(id: string) {
  const u = getUsers().find((x) => x.id === id);
  saveUsers(getUsers().filter((u) => u.id !== id));
  if (u) logEvent("user.deleted", u.name);
}

export function updateUserProfile(id: string, profile: Profile) {
  const list = getUsers().map((u) => (u.id === id ? { ...u, profile } : u));
  saveUsers(list);
  const u = list.find((x) => x.id === id);
  if (u) logEvent("user.profile_changed", `${u.name} → ${profile}`);
}

export type Session =
  | { userId: string; username: string; name: string; initials: string; profile: Profile }
  | null;

export function getSession(): Session {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as any;
    if (s && s.profile) return s as Session;
    // Migrate legacy session
    const u = getUsers().find((x) => x.id === s?.userId);
    return u ? { userId: u.id, username: u.username, name: u.name, initials: u.initials, profile: u.profile } : null;
  } catch { return null; }
}

export function signIn(
  username: string,
  password: string,
  requireAdmin = false,
): { ok: true; session: Session } | { ok: false; error: string } {
  const user = getUsers().find((u) => u.username.toLowerCase() === username.toLowerCase());
  if (!user || user.password !== password) return { ok: false, error: "Invalid username or password." };
  if (requireAdmin && user.profile !== "Admin") {
    return { ok: false, error: "This portal is for administrators only." };
  }
  const session: Session = {
    userId: user.id, username: user.username, name: user.name,
    initials: user.initials, profile: user.profile,
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  window.dispatchEvent(new Event("cyphersoft.session.changed"));
  logEvent("auth.signin", user.name);
  return { ok: true, session };
}

export function signOut() {
  const s = getSession();
  localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event("cyphersoft.session.changed"));
  if (s) logEvent("auth.signout", s.name);
}

// ---------- Audit log ----------

export type AuditEvent = {
  id: string;
  ts: string;
  actor: string;
  type: string;
  detail: string;
};

export function logEvent(type: string, detail: string) {
  if (typeof window === "undefined") return;
  const list = getEvents();
  const actor = getSession()?.name ?? "system";
  const ev: AuditEvent = {
    id: "e" + Math.random().toString(36).slice(2, 9),
    ts: new Date().toISOString(),
    actor, type, detail,
  };
  const next = [ev, ...list].slice(0, 500);
  localStorage.setItem(AUDIT_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event("cyphersoft.audit.changed"));
}

export function getEvents(): AuditEvent[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(AUDIT_KEY) ?? "[]"); } catch { return []; }
}
