import { ConvexError } from "convex/values";
import { normalizeEmailContent } from "./emailDocument.lib";

/** Keep validation errors readable at the Convex API boundary. */
export function requireEmailContent(message: string, document?: string, maxLength?: number) {
  try {
    return normalizeEmailContent(message, document, maxLength);
  } catch (error) {
    throw new ConvexError(error instanceof Error ? error.message : "Invalid email formatting.");
  }
}
