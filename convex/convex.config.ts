import { defineApp } from "convex/server";
import resend from "@convex-dev/resend/convex.config.js";
import agent from "@convex-dev/agent/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import workpool from "@convex-dev/workpool/convex.config.js";

const app = defineApp();
app.use(resend);
// AI assistant: conversation threads, messages and streaming (see convex/ai/).
app.use(agent);
// Per-user quotas for the AI assistant.
app.use(rateLimiter);
// Conversations: AI summaries and playbook scoring, a few at a time so screens stay responsive.
app.use(workpool, { name: "conversationWorkpool" });

export default app;
