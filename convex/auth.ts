import { ConvexCredentials } from "@convex-dev/auth/providers/ConvexCredentials";
import { convexAuth, retrieveAccount } from "@convex-dev/auth/server";
import { Scrypt } from "lucia";
import { internal } from "./_generated/api";
import { appendAdminAuditEvent } from "./adminAudit.lib";

const passwordHasher = new Scrypt();

const INVALID_CREDENTIALS_MESSAGE = "Invalid username or password.";
const TOO_MANY_ATTEMPTS_MESSAGE = "Too many failed sign-in attempts. Please try again later.";
const INACTIVE_ACCOUNT_MESSAGE = "This account is not active.";
const ADMIN_ONLY_MESSAGE = "This portal is for administrators only.";

function requireString(value: unknown, fieldName: string) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Missing ${fieldName}.`);
  }

  return value.trim();
}

function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

function toAuditDetail(error: unknown) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return INVALID_CREDENTIALS_MESSAGE;
}

function toUserFacingAuthError(error: unknown) {
  if (error instanceof Error) {
    if (error.message === "InvalidAccountId" || error.message === "InvalidSecret") {
      return new Error(INVALID_CREDENTIALS_MESSAGE);
    }

    if (error.message === "TooManyFailedAttempts") {
      return new Error(TOO_MANY_ATTEMPTS_MESSAGE);
    }

    return error;
  }

  return new Error(INVALID_CREDENTIALS_MESSAGE);
}

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    ConvexCredentials({
      id: "credentials",
      async authorize(credentials, ctx) {
        const username = normalizeUsername(requireString(credentials.username, "username"));
        const password = requireString(credentials.password, "password");
        const requestedPortal = credentials.requestedPortal === "admin" ? "admin" : "team";

        try {
          const { user } = await retrieveAccount(ctx, {
            provider: "credentials",
            account: {
              id: username,
              secret: password,
            },
          });

          if (user.status !== "active") {
            throw new Error(INACTIVE_ACCOUNT_MESSAGE);
          }

          if (requestedPortal === "admin" && user.profileKey !== "admin") {
            throw new Error(ADMIN_ONLY_MESSAGE);
          }

          return { userId: user._id };
        } catch (error) {
          const userFacingError = toUserFacingAuthError(error);

          await ctx.runMutation(internal.adminAuth.recordFailedSignIn, {
            username,
            detail: toAuditDetail(userFacingError),
            requestedPortal,
          });

          throw userFacingError;
        }
      },
      crypto: {
        async hashSecret(secret: string) {
          return passwordHasher.hash(secret);
        },
        async verifySecret(secret: string, hash: string) {
          return passwordHasher.verify(hash, secret);
        },
      },
    }),
  ],
  callbacks: {
    async beforeSessionCreation(ctx, { userId }) {
      const user = await ctx.db.get(userId);
      if (!user) {
        throw new Error("User not found.");
      }
      if (user.status !== "active") {
        throw new Error(INACTIVE_ACCOUNT_MESSAGE);
      }
      const now = new Date().toISOString();
      await ctx.db.patch(userId, {
        lastLoginAt: now,
        updatedAt: now,
        updatedByUserId: userId,
      });
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: user._id,
        actorDisplayName: user.fullName,
        eventType: "auth.signin",
        aggregateType: "user",
        aggregateId: user._id,
        detail: `${user.fullName} signed in.`,
        data: {
          username: user.username,
          profileKey: user.profileKey,
        },
        metadata: null,
      });
    },
  },
});
