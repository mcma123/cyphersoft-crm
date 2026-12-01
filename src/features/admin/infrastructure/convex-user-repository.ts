import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";
import type { AdminUserStatus } from "@/features/admin/domain/admin-user";
import type {
  CreateAdminUserRecord,
  UserRepository,
} from "@/features/admin/ports/user-repository";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type AdminReadonlyDatabase,
  type AdminWritableDatabase,
  requireWritableDatabase,
} from "@/features/admin/infrastructure/convex-admin-database";
import { mapAdminUserDoc } from "@/features/admin/infrastructure/convex-admin-mappers";

function toUserId(value: string): Id<"users"> {
  return value as Id<"users">;
}

function optionalUserId(value: string | null) {
  return value ? toUserId(value) : undefined;
}

export class ConvexUserRepository implements UserRepository {
  constructor(
    private readonly database: AdminReadonlyDatabase | AdminWritableDatabase,
  ) {}

  async list() {
    const documents = await this.database.query("users").collect();
    return documents.map(mapAdminUserDoc);
  }

  async getById(userId: string) {
    const document = await this.database.get(toUserId(userId));
    return document ? mapAdminUserDoc(document) : null;
  }

  async getByUsername(username: string) {
    const document = await this.database
      .query("users")
      .withIndex("by_username", (query) => query.eq("username", username))
      .unique();

    return document ? mapAdminUserDoc(document) : null;
  }

  async create(user: CreateAdminUserRecord) {
    const database = requireWritableDatabase(this.database);
    const id = await database.insert("users", {
      fullName: user.fullName,
      username: user.username,
      passwordHash: user.passwordHash ?? undefined,
      status: user.status,
      profileKey: user.profileKey,
      initials: user.initials,
      createdAt: user.createdAt,
      createdByUserId: optionalUserId(user.createdByUserId),
      updatedAt: user.updatedAt ?? undefined,
      updatedByUserId: optionalUserId(user.updatedByUserId),
      lastLoginAt: user.lastLoginAt ?? undefined,
      isBootstrapAdmin: user.isBootstrapAdmin,
    });

    const created = await database.get(id);
    if (!created) {
      throw new Error("Failed to load newly created admin user.");
    }

    return mapAdminUserDoc(created);
  }

  async updateProfile(
    userId: string,
    profileKey: AdminProfileKey,
    updatedAt: string,
    updatedByUserId: string | null,
  ) {
    const database = requireWritableDatabase(this.database);
    const existing = await database.get(toUserId(userId));
    if (!existing) {
      return null;
    }

    await database.patch(toUserId(userId), {
      profileKey,
      updatedAt,
      updatedByUserId: optionalUserId(updatedByUserId),
    });

    const updated = await database.get(toUserId(userId));
    return updated ? mapAdminUserDoc(updated) : null;
  }

  async updateStatus(
    userId: string,
    status: AdminUserStatus,
    updatedAt: string,
    updatedByUserId: string | null,
  ) {
    const database = requireWritableDatabase(this.database);
    const existing = await database.get(toUserId(userId));
    if (!existing) {
      return null;
    }

    await database.patch(toUserId(userId), {
      status,
      updatedAt,
      updatedByUserId: optionalUserId(updatedByUserId),
    });

    const updated = await database.get(toUserId(userId));
    return updated ? mapAdminUserDoc(updated) : null;
  }

  async updateLastLoginAt(userId: string, lastLoginAt: string) {
    const database = requireWritableDatabase(this.database);
    const existing = await database.get(toUserId(userId));
    if (!existing) {
      return null;
    }

    await database.patch(toUserId(userId), {
      lastLoginAt,
    });

    const updated = await database.get(toUserId(userId));
    return updated ? mapAdminUserDoc(updated) : null;
  }
}
