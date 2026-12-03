import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

/**
 * Per-user quotas for the AI assistant. Each limit is keyed by user id.
 * - sendMessage: chat messages (including approvals, which also start a model reply).
 * - transcribe: voice recordings sent to speech-to-text.
 */
export const assistantRateLimiter = new RateLimiter(components.rateLimiter, {
  sendMessage: { kind: "token bucket", rate: 30, period: HOUR, capacity: 10 },
  transcribe: { kind: "token bucket", rate: 20, period: HOUR, capacity: 5 },
  refreshModels: { kind: "fixed window", rate: 6, period: 10 * MINUTE },
});

export const RATE_LIMIT_MESSAGE =
  "You've sent a lot of AI requests in a short time. Please wait a few minutes and try again.";
