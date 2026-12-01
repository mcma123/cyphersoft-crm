// Quote allocation: a Sales Manager or Admin may create/edit a quote on behalf of a team member,
// or allocate it to the Web Shop. Salespeople always own their own quotes.
// Dependency-free so it runs under `node --experimental-strip-types`; callers pass role checks
// (`isQuoteReviewer`, `isAssignableOwner`).

export const WEB_SHOP_OWNER_NAME = "Web Shop";
export const WEB_SHOP_CHANNEL = "webshop" as const;
export const ALLOCATION_NOT_ALLOWED = "Choose a team member from the list, or Web Shop.";

export type QuoteAllocation<UserId extends string = string> =
  | { kind: "user"; userId: UserId }
  | { kind: "webshop" };

type AllocationUser<UserId extends string> = { _id: UserId; fullName: string };

export type ResolvedQuoteAllocation<UserId extends string> = {
  ownerName: string;
  createdByUserId: UserId;
  salesChannel: typeof WEB_SHOP_CHANNEL | undefined;
};

/**
 * Resolves who a quote belongs to. `allocatedUser` is the loaded user for `{kind: "user"}`.
 * Without an allocation (or for non-reviewers) the actor owns the quote.
 * Web Shop quotes keep the acting reviewer as `createdByUserId` (a user id is required).
 */
export function resolveQuoteAllocation<UserId extends string>(input: {
  actor: AllocationUser<UserId>;
  /** Only Sales Managers and Admins may allocate. */
  actorCanAllocate: boolean;
  allocation?: QuoteAllocation<UserId> | null;
  allocatedUser?: AllocationUser<UserId> | null;
  /** The allocated user is an active, assignable CRM user. */
  allocatedUserEligible?: boolean;
}): ResolvedQuoteAllocation<UserId> {
  const { actor, allocation } = input;
  const self = { ownerName: actor.fullName, createdByUserId: actor._id, salesChannel: undefined };
  if (!allocation || !input.actorCanAllocate) return self;
  if (allocation.kind === "webshop") {
    return { ownerName: WEB_SHOP_OWNER_NAME, createdByUserId: actor._id, salesChannel: WEB_SHOP_CHANNEL };
  }
  if (allocation.userId === actor._id) return self;
  const user = input.allocatedUser;
  if (!user || user._id !== allocation.userId || !input.allocatedUserEligible) {
    throw new Error(ALLOCATION_NOT_ALLOWED);
  }
  return { ownerName: user.fullName, createdByUserId: user._id, salesChannel: undefined };
}
