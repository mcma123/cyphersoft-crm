import type {
  DatabaseReader,
  DatabaseWriter,
} from "../../../../convex/_generated/server";

export type AdminReadonlyDatabase = Pick<DatabaseReader, "get" | "query">;
export type AdminWritableDatabase = AdminReadonlyDatabase &
  Pick<DatabaseWriter, "insert" | "patch">;

export function requireWritableDatabase(
  database: AdminReadonlyDatabase | AdminWritableDatabase,
) {
  if (!("insert" in database) || !("patch" in database)) {
    throw new Error("This admin repository operation requires a Convex mutation context.");
  }

  return database;
}
