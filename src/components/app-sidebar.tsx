import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import {
  LayoutDashboard,
  Crown,
  Users,
  Target,
  Handshake,
  Package,
  ListChecks,
  Calendar,
  Presentation,
  BarChart3,
  Settings,
  ShieldCheck,
  LogOut,
  Building2,
  Network,
  Crosshair,
  FileText,
  PhoneCall,
  Boxes,
  History,
  BrainCircuit,
  Mail,
  MessageCircle,
  ClipboardList,
  UserSearch,
  AudioLines,
  Megaphone,
  Workflow,
  MessagesSquare,
  type LucideIcon,
} from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useSession } from "@/lib/use-session";
import type { ModuleKey } from "@/lib/use-session";
import { api } from "../../convex/_generated/api";
import { PRODUCT_NAME } from "@/lib/brand";

type NavItem = { title: string; url: string; icon: LucideIcon; mod: ModuleKey };

const SALES: NavItem[] = [
  { title: "Owner Portal", url: "/owner", icon: Crown, mod: "owner" },
  { title: "Dashboard", url: "/", icon: LayoutDashboard, mod: "dashboard" },
  { title: "Deals (Kanban)", url: "/deals", icon: Handshake, mod: "deals" },
  { title: "Forecast", url: "/forecast", icon: Crosshair, mod: "forecast" },
  // Dev Work (/dev-work) is hidden from the sidebar while it is being developed; its route
  // still works.
  { title: "Leads", url: "/leads", icon: Target, mod: "leads" },
  { title: "Activity", url: "/activity", icon: PhoneCall, mod: "activity" },
  { title: "Tracker", url: "/tracker", icon: ClipboardList, mod: "tracker" },
  { title: "Products", url: "/products", icon: Package, mod: "products" },
  { title: "Quotes", url: "/quotes", icon: FileText, mod: "quotes" },
  { title: "Messages", url: "/messages", icon: MessagesSquare, mod: "messages" },
  { title: "Emails", url: "/emails", icon: Mail, mod: "emails" },
  { title: "WhatsApp", url: "/whatsapp", icon: MessageCircle, mod: "whatsapp" },
  { title: "Stock Report", url: "/stock", icon: Boxes, mod: "stock" },
  { title: "Reports", url: "/reports", icon: BarChart3, mod: "reports" },
  {
    title: "Lead Intelligence",
    url: "/lead-intelligence/google-analytics",
    icon: BrainCircuit,
    mod: "lead-intelligence",
  },
  {
    title: "Lead Hunter",
    url: "/lead-hunter/b2b-lead-finder",
    icon: UserSearch,
    mod: "lead-hunter",
  },
  { title: "Conversations", url: "/conversations", icon: AudioLines, mod: "conversations" },
  { title: "Social Media", url: "/social", icon: Megaphone, mod: "social" },
  { title: "Automations", url: "/automations", icon: Workflow, mod: "automations" },
];

const ORGANIZATION_MGMT: NavItem[] = [
  { title: "Organizations", url: "/organizations", icon: Building2, mod: "organizations" },
  { title: "Organogram", url: "/organogram", icon: Network, mod: "organogram" },
  { title: "Contacts", url: "/contacts", icon: Users, mod: "contacts" },
  { title: "Tasks", url: "/tasks", icon: ListChecks, mod: "tasks" },
  { title: "Demos", url: "/demos", icon: Presentation, mod: "demos" },
  { title: "Calendar", url: "/calendar", icon: Calendar, mod: "calendar" },
];

const SYSTEM: NavItem[] = [
  { title: "Settings", url: "/settings", icon: Settings, mod: "settings" },
  { title: "Admin", url: "/admin", icon: ShieldCheck, mod: "admin" },
  { title: "Audit Logs", url: "/audit-logs", icon: History, mod: "audit-logs" },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const navigate = useNavigate();
  const { signOut } = useAuthActions();
  const recordSignOut = useMutation(api.adminAuth.signOutAudit);
  const { session, can, isReadOnly } = useSession();
  const isActive = (url: string) =>
    url === "/" ? pathname === "/" : pathname === url || pathname.startsWith(url + "/");

  // Unread WhatsApp > Responses chats for this user (the server decides whose chats count).
  const whatsappUnread = useQuery(api.whatsappInbox.unreadTotal, can("whatsapp") ? {} : "skip") ?? 0;
  const chatUnread = useQuery(api.chat.unreadTotal, can("messages") ? {} : "skip");
  const badges: Partial<Record<ModuleKey, number>> = {
    whatsapp: whatsappUnread,
    messages: chatUnread ? chatUnread.unread + chatUnread.mentions : 0,
  };

  const filter = (items: NavItem[]) => items.filter((i) => can(i.mod));
  const sales = filter(SALES);
  const organizationMgmt = filter(ORGANIZATION_MGMT);
  const system = filter(SYSTEM);

  const renderGroup = (label: string, items: NavItem[]) =>
    items.length === 0 ? null : (
      <SidebarGroup>
        {!collapsed && (
          <SidebarGroupLabel className="text-sidebar-foreground/60 px-3">{label}</SidebarGroupLabel>
        )}
        <SidebarGroupContent>
          <SidebarMenu>
            {items.map((item) => {
              const ro = isReadOnly(item.mod);
              return (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    tooltip={item.title + (ro ? " (read-only)" : "")}
                    isActive={isActive(item.url)}
                    className="data-[active=true]:bg-sidebar-primary data-[active=true]:text-sidebar-primary-foreground data-[active=true]:font-semibold hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  >
                    <Link to={item.url}>
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                      {badges[item.mod] && !collapsed ? (
                        <span
                          className="ml-auto rounded-full bg-emerald-600 px-1.5 text-[10px] font-semibold leading-4 text-white"
                          aria-label={`${badges[item.mod]} unread`}
                        >
                          {badges[item.mod]! > 99 ? "99+" : badges[item.mod]}
                        </span>
                      ) : null}
                      {ro && !collapsed && (
                        <span className="ml-auto text-[9px] uppercase tracking-wider text-sidebar-foreground/50">
                          read
                        </span>
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    );

  const handleSignOut = async () => {
    await recordSignOut({});
    await signOut();
    navigate({ to: "/login" });
  };

  return (
    <Sidebar collapsible="icon" className="border-r-0">
      <SidebarHeader className="border-b border-sidebar-border/60">
        <Link to="/" className="flex items-center gap-2.5 px-2 py-1.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground font-bold">
            CS
          </div>
          {!collapsed && (
            <div className="flex flex-col leading-tight">
              <span className="text-sm font-semibold text-sidebar-foreground">
                {PRODUCT_NAME}
              </span>
              <span className="text-[11px] text-sidebar-foreground/70">Sales Workspace</span>
            </div>
          )}
        </Link>
      </SidebarHeader>

      <SidebarContent className="px-1">
        {renderGroup("Sales", sales)}
        {renderGroup("Organization Management", organizationMgmt)}
        {renderGroup("System", system)}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border/60">
        <div className="flex items-center gap-2 px-1 py-1">
          <Avatar className="h-8 w-8 border border-sidebar-border/70">
            <AvatarFallback className="bg-sidebar-primary text-sidebar-primary-foreground text-xs font-semibold">
              {session?.initials ?? "?"}
            </AvatarFallback>
          </Avatar>
          {!collapsed && (
            <div className="flex flex-col leading-tight min-w-0 flex-1">
              <span className="truncate text-xs font-medium text-sidebar-foreground">
                {session?.name ?? "Not signed in"}
              </span>
              <span className="truncate text-[11px] text-sidebar-foreground/70">
                {session?.profile ?? "Guest"}
              </span>
            </div>
          )}
          {!collapsed && (
            <button
              onClick={() => {
                void handleSignOut();
              }}
              title="Sign out"
              className="rounded-md p-1.5 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
