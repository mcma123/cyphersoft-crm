import { useQuery } from "convex/react";
import { useConvexAuth } from "@convex-dev/auth/react";
import { StaticPermissionService } from "@/features/admin/infrastructure/static-permission-service";
import type {
  AdminActionKey,
  AdminModuleKey,
} from "@/features/admin/domain/permission-policy";
import { api } from "../../convex/_generated/api";

export type Profile =
  | "Sales Only"
  | "Sales + Development"
  | "Product / Stock Manager"
  | "Sales Manager"
  | "Admin";

export type ModuleKey = AdminModuleKey;
export type Action = AdminActionKey;

export type Session = {
  userId: string;
  username: string;
  name: string;
  initials: string;
  profile: Profile;
} | null;

const permissionService = new StaticPermissionService();
const fallbackProfile: Profile = "Sales Only";

export function useSession() {
  const auth = useConvexAuth();
  const viewer = useQuery(api.adminAuth.viewer, {});

  const isLoading = auth.isLoading || viewer === undefined;
  const session: Session = viewer
    ? {
        userId: viewer.id,
        username: viewer.username,
        name: viewer.fullName,
        initials: viewer.initials,
        profile: viewer.profileLabel,
      }
    : null;

  const profile = session?.profile ?? fallbackProfile;
  const profileKey = viewer?.profileKey ?? "sales_only";

  return {
    session,
    profile,
    profileKey,
    isLoading,
    isAuthenticated: auth.isAuthenticated,
    can: (mod: ModuleKey, action: Action = "view") =>
      !!viewer && permissionService.canAccess(profileKey, mod, action),
    isReadOnly: (mod: ModuleKey) =>
      !permissionService.canAccess(profileKey, mod, "edit") &&
      !permissionService.canAccess(profileKey, mod, "create") &&
      permissionService.canAccess(profileKey, mod, "view"),
  };
}
