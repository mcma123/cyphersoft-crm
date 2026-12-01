import { v } from "convex/values";

// Args for multi-field bulk update mutations: `[{ field, value }]` (see bulkUpdate.lib.ts).
export const bulkFieldUpdatesValidator = v.array(v.object({ field: v.string(), value: v.string() }));
