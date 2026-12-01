import type {
  SecuritySettings,
  WorkspaceSettings,
} from "@/features/admin/domain/admin-settings";

export type SaveWorkspaceSettings = Omit<WorkspaceSettings, "id">;
export type SaveSecuritySettings = Omit<SecuritySettings, "id">;

export interface SettingsRepository {
  getWorkspaceSettings(): Promise<WorkspaceSettings | null>;
  upsertWorkspaceSettings(
    settings: SaveWorkspaceSettings,
  ): Promise<WorkspaceSettings>;
  getSecuritySettings(): Promise<SecuritySettings | null>;
  upsertSecuritySettings(settings: SaveSecuritySettings): Promise<SecuritySettings>;
}
