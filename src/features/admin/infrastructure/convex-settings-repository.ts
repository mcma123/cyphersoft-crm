import type {
  SaveSecuritySettings,
  SaveWorkspaceSettings,
  SettingsRepository,
} from "@/features/admin/ports/settings-repository";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type AdminReadonlyDatabase,
  type AdminWritableDatabase,
  requireWritableDatabase,
} from "@/features/admin/infrastructure/convex-admin-database";
import {
  mapSecuritySettingsDoc,
  mapWorkspaceSettingsDoc,
} from "@/features/admin/infrastructure/convex-admin-mappers";

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

export class ConvexSettingsRepository implements SettingsRepository {
  constructor(
    private readonly database: AdminReadonlyDatabase | AdminWritableDatabase,
  ) {}

  async getWorkspaceSettings() {
    const documents = await this.database.query("workspace_settings").take(1);
    const document = documents[0];
    return document ? mapWorkspaceSettingsDoc(document) : null;
  }

  async upsertWorkspaceSettings(settings: SaveWorkspaceSettings) {
    const database = requireWritableDatabase(this.database);
    const existing = await this.getWorkspaceSettings();

    if (existing) {
      await database.patch(existing.id as Id<"workspace_settings">, {
        companyName: settings.companyName,
        website: settings.website,
        currency: settings.currency,
        timeZone: settings.timeZone,
        updatedAt: settings.updatedAt,
        updatedByUserId: optionalUserId(settings.updatedByUserId),
      });

      const updated = await database.get(existing.id as Id<"workspace_settings">);
      if (!updated) {
        throw new Error("Failed to load updated workspace settings.");
      }

      return mapWorkspaceSettingsDoc(updated);
    }

    const id = await database.insert("workspace_settings", {
      companyName: settings.companyName,
      website: settings.website,
      currency: settings.currency,
      timeZone: settings.timeZone,
      updatedAt: settings.updatedAt,
      updatedByUserId: optionalUserId(settings.updatedByUserId),
    });
    const created = await database.get(id);

    if (!created) {
      throw new Error("Failed to load newly created workspace settings.");
    }

    return mapWorkspaceSettingsDoc(created);
  }

  async getSecuritySettings() {
    const documents = await this.database.query("security_settings").take(1);
    const document = documents[0];
    return document ? mapSecuritySettingsDoc(document) : null;
  }

  async upsertSecuritySettings(settings: SaveSecuritySettings) {
    const database = requireWritableDatabase(this.database);
    const existing = await this.getSecuritySettings();

    if (existing) {
      await database.patch(existing.id as Id<"security_settings">, {
        requireStrongPasswords: settings.requireStrongPasswords,
        requireTwoFactorAuth: settings.requireTwoFactorAuth,
        autoSignOutMinutes: settings.autoSignOutMinutes,
        updatedAt: settings.updatedAt,
        updatedByUserId: optionalUserId(settings.updatedByUserId),
      });

      const updated = await database.get(existing.id as Id<"security_settings">);
      if (!updated) {
        throw new Error("Failed to load updated security settings.");
      }

      return mapSecuritySettingsDoc(updated);
    }

    const id = await database.insert("security_settings", {
      requireStrongPasswords: settings.requireStrongPasswords,
      requireTwoFactorAuth: settings.requireTwoFactorAuth,
      autoSignOutMinutes: settings.autoSignOutMinutes,
      updatedAt: settings.updatedAt,
      updatedByUserId: optionalUserId(settings.updatedByUserId),
    });
    const created = await database.get(id);

    if (!created) {
      throw new Error("Failed to load newly created security settings.");
    }

    return mapSecuritySettingsDoc(created);
  }
}
