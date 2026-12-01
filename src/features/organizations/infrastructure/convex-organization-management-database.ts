import type {
  DatabaseReader,
  DatabaseWriter,
} from "../../../../convex/_generated/server";

export type OrganizationManagementReadonlyDatabase = Pick<DatabaseReader, "get" | "query">;
export type OrganizationManagementWritableDatabase = OrganizationManagementReadonlyDatabase &
  Pick<DatabaseWriter, "insert" | "patch" | "delete">;

export function requireOrganizationManagementWritableDatabase(
  database: OrganizationManagementReadonlyDatabase | OrganizationManagementWritableDatabase,
) {
  if (!("insert" in database) || !("patch" in database) || !("delete" in database)) {
    throw new Error("This organization management repository operation requires a Convex mutation context.");
  }

  return database;
}
