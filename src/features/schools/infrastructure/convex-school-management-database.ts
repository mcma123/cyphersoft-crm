import type {
  DatabaseReader,
  DatabaseWriter,
} from "../../../../convex/_generated/server";

export type SchoolManagementReadonlyDatabase = Pick<DatabaseReader, "get" | "query">;
export type SchoolManagementWritableDatabase = SchoolManagementReadonlyDatabase &
  Pick<DatabaseWriter, "insert" | "patch" | "delete">;

export function requireSchoolManagementWritableDatabase(
  database: SchoolManagementReadonlyDatabase | SchoolManagementWritableDatabase,
) {
  if (!("insert" in database) || !("patch" in database) || !("delete" in database)) {
    throw new Error("This school management repository operation requires a Convex mutation context.");
  }

  return database;
}
