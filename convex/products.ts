import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { canViewProductCatalog } from "./productAccess.lib";
import type { Doc } from "./_generated/dataModel";
import { appendAdminAuditEvent } from "./adminAudit.lib";

const MAX_PRODUCT_DELETE_BATCH = 100;

const productStatuses = ["Active", "Draft", "Archived"] as const;
const stockModes = ["Tracked", "Unlimited", "On request", "Out of stock"] as const;

type ProductStatus = (typeof productStatuses)[number];
type StockMode = (typeof stockModes)[number];

const seedProducts = [
  {
    sku: "MTINY-KIT-01",
    name: "mTiny Robot Kit - Learn Coding Through Play - Ages 4-7",
    category: "mTiny / Foundation Phase",
    priceZar: 6290,
    stockMode: "Tracked",
    stockQuantity: 4,
    lowStockThreshold: 6,
    status: "Active",
    description: "Core classroom robot kit for early coding and play-based STEM lessons.",
  },
  {
    sku: "MTINY-GUIDE-01",
    name: "mTiny Curriculum: Teacher's Guide",
    category: "mTiny",
    priceZar: 470,
    stockMode: "Tracked",
    stockQuantity: 18,
    lowStockThreshold: 10,
    status: "Active",
    description: "Teacher guide with lesson plans and classroom activity support.",
  },
  {
    sku: "MTINY-START-01",
    name: "mTiny - Getting started guide",
    category: "mTiny",
    priceZar: 170,
    stockMode: "Tracked",
    stockQuantity: 0,
    lowStockThreshold: 5,
    status: "Active",
    description: "Getting started guide for new mTiny implementations.",
  },
  {
    sku: "MTINY-MARKERS-01",
    name: "mTiny Colour Markers - Refill Pack for Coding Maps",
    category: "mTiny / Foundation Phase",
    priceZar: 300,
    stockMode: "Tracked",
    stockQuantity: 7,
    lowStockThreshold: 8,
    status: "Active",
    description: "Replacement marker set for map-based coding activities.",
  },
  {
    sku: "MTINY-MAP-01",
    name: "mTiny Adventure Map Pack - World and Treasure - Ages 4-7",
    category: "mTiny / Foundation Phase",
    priceZar: 3270,
    stockMode: "Tracked",
    stockQuantity: 3,
    lowStockThreshold: 5,
    status: "Active",
    description: "Adventure map pack for guided exploration and treasure-hunt lessons.",
  },
  {
    sku: "CUBROID-KIT-01",
    name: "Cubroid Coding Blocks Kit - Build Robots - Ages 6+",
    category: "Cubroid / Foundation / Intermediate",
    priceZar: 9200,
    stockMode: "Unlimited",
    stockQuantity: 0,
    lowStockThreshold: 0,
    status: "Active",
    description: "Premium build-and-code robotics kit for primary and intermediate phases.",
  },
  {
    sku: "CUROAI-KIT-01",
    name: "CUROAI Starter Kit for Kids - Build and Code Your Own AI Toy - Ages 10+",
    category: "Cubroid / Foundation / Intermediate",
    priceZar: 6500,
    stockMode: "Tracked",
    stockQuantity: 2,
    lowStockThreshold: 4,
    status: "Active",
    description: "Starter AI robotics kit for older learners and coding clubs.",
  },
  {
    sku: "MBOT-CAM-01",
    name: "AI Camera",
    category: "mBot 2 / Intermediate / Senior",
    priceZar: 3200,
    stockMode: "On request",
    stockQuantity: 0,
    lowStockThreshold: 0,
    status: "Active",
    description: "Vision add-on module supplied on request for mBot classrooms.",
  },
  {
    sku: "MBOT2-KIT-01",
    name: "mBot2 Robot Kit - Advanced Coding and AI - Ages 10+",
    category: "mBot 2 / Intermediate / Senior",
    priceZar: 4590,
    stockMode: "Tracked",
    stockQuantity: 14,
    lowStockThreshold: 6,
    status: "Active",
    description: "Advanced robot kit for AI, automation, and senior coding pathways.",
  },
  {
    sku: "ARDUINO-IOT-01",
    name: "Arduino IoT Kit - Learn Smart Tech and Cloud Coding",
    category: "Senior / University",
    priceZar: 4200,
    stockMode: "Tracked",
    stockQuantity: 1,
    lowStockThreshold: 3,
    status: "Draft",
    description: "IoT kit for connected device lessons and cloud-based coding projects.",
  },
] as const;

// Shared with the app-shell global search (productAccess.lib.ts).
const canViewProducts = canViewProductCatalog;

function canWriteProducts(profileKey: string) {
  return ["product_stock_manager", "sales_manager", "admin"].includes(profileKey);
}

function canDeleteProducts(profileKey: string) {
  return ["product_stock_manager", "sales_manager", "admin"].includes(profileKey);
}

async function requireProductViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }

  if (user.status !== "active") {
    throw new ConvexError("This account is not active.");
  }

  if (!canViewProducts(user.profileKey)) {
    throw new ConvexError("You do not have access to Products.");
  }

  return user;
}

async function requireProductEditor(ctx: MutationCtx) {
  const user = await requireProductViewer(ctx);
  if (!canWriteProducts(user.profileKey)) {
    throw new ConvexError("You do not have permission to change products.");
  }

  return user;
}

async function requireProductDeleter(ctx: MutationCtx) {
  const user = await requireProductViewer(ctx);
  if (!canDeleteProducts(user.profileKey)) {
    throw new ConvexError("You do not have permission to delete products.");
  }

  return user;
}

function normalizeRequiredText(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  return normalized;
}

function normalizeOptionalText(value: string | undefined) {
  return value?.trim() ?? "";
}

function normalizeCurrency(value: string | undefined) {
  const normalized = value?.trim() ?? "";
  return normalized || "ZAR";
}

function normalizeNonNegativeNumber(value: number | undefined, field: string) {
  if (value === undefined) {
    return 0;
  }

  if (!Number.isFinite(value) || value < 0) {
    throw new ConvexError(`${field} must be 0 or greater.`);
  }

  return Math.round(value);
}

function normalizePrice(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    throw new ConvexError("Price must be 0 or greater.");
  }

  return value;
}

function normalizeStatus(value: string | undefined): ProductStatus {
  return productStatuses.includes(value as ProductStatus) ? (value as ProductStatus) : "Active";
}

function normalizeStockMode(value: string | undefined): StockMode {
  return stockModes.includes(value as StockMode) ? (value as StockMode) : "Tracked";
}

function mapProduct(document: {
  _id: string;
  sku: string;
  name: string;
  category: string;
  priceZar: number;
  currency: string;
  stockMode: StockMode;
  stockQuantity: number;
  lowStockThreshold: number;
  status: ProductStatus;
  description: string;
  createdAt?: string;
  updatedAt: string;
}) {
  return {
    id: document._id,
    sku: document.sku,
    name: document.name,
    category: document.category,
    price: document.priceZar,
    currency: document.currency,
    stockMode: document.stockMode,
    stockQuantity: document.stockQuantity,
    lowStockThreshold: document.lowStockThreshold,
    status: document.status,
    description: document.description,
    createdAt: document.createdAt ?? null,
    updatedAt: document.updatedAt,
  };
}

function computeStockState(product: ReturnType<typeof mapProduct>) {
  if (product.stockMode === "Out of stock") {
    return "out" as const;
  }

  if (product.stockMode !== "Tracked") {
    return "ok" as const;
  }

  if (product.stockQuantity <= 0) {
    return "out" as const;
  }

  if (product.stockQuantity <= product.lowStockThreshold) {
    return "low" as const;
  }

  return "ok" as const;
}

export const ensureSeedData = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireProductEditor(ctx);
    const existing = await ctx.db.query("crm_products").take(1);
    if (existing.length > 0) {
      return { seeded: false };
    }

    for (const product of seedProducts) {
      const now = new Date().toISOString();
      await ctx.db.insert("crm_products", {
        sku: product.sku,
        name: product.name,
        category: product.category,
        priceZar: product.priceZar,
        currency: "ZAR",
        stockMode: product.stockMode as StockMode,
        stockQuantity: product.stockQuantity,
        lowStockThreshold: product.lowStockThreshold,
        status: product.status as ProductStatus,
        description: product.description,
        createdAt: now,
        updatedAt: now,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
    }

    return { seeded: true };
  },
});

export const getCatalog = query({
  args: {},
  handler: async (ctx) => {
    await requireProductViewer(ctx);
    const products = (await ctx.db.query("crm_products").collect())
      .map(mapProduct)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

    const lowStockProducts = products
      .map((product) => ({
        ...product,
        stockState: computeStockState(product),
      }))
      .filter((product) => product.stockState !== "ok")
      .sort((left, right) => {
        if (left.stockState === right.stockState) {
          return left.stockQuantity - right.stockQuantity;
        }
        return left.stockState === "out" ? -1 : 1;
      });

    return {
      products,
      featuredProducts: products.slice(0, 3),
      lowStockProducts: lowStockProducts.slice(0, 6),
      summary: {
        totalProducts: products.length,
        lowStockCount: lowStockProducts.filter((product) => product.stockState === "low").length,
        outOfStockCount: lowStockProducts.filter((product) => product.stockState === "out").length,
        trackedProducts: products.filter((product) => product.stockMode === "Tracked").length,
      },
    };
  },
});

export const getStockReport = query({
  args: {},
  handler: async (ctx) => {
    await requireProductViewer(ctx);
    const products = (await ctx.db.query("crm_products").collect()).map(mapProduct);
    const rows = products
      .map((product) => ({
        ...product,
        stockState: computeStockState(product),
        inventoryValue: product.stockMode === "Tracked" ? product.stockQuantity * product.price : 0,
      }))
      .sort((left, right) => {
        const severity = { out: 0, low: 1, ok: 2 } as const;
        const stateDifference = severity[left.stockState] - severity[right.stockState];
        return stateDifference || left.name.localeCompare(right.name);
      });

    const trackedRows = rows.filter((product) => product.stockMode === "Tracked");
    const latestUpdate = rows.reduce(
      (latest, product) => (product.updatedAt > latest ? product.updatedAt : latest),
      "",
    );

    return {
      rows,
      summary: {
        totalProducts: rows.length,
        activeProducts: rows.filter((product) => product.status === "Active").length,
        trackedProducts: trackedRows.length,
        trackedUnits: trackedRows.reduce((total, product) => total + product.stockQuantity, 0),
        lowStockCount: rows.filter((product) => product.stockState === "low").length,
        outOfStockCount: rows.filter((product) => product.stockState === "out").length,
        nonTrackedCount: rows.filter((product) => product.stockMode !== "Tracked").length,
        inventoryValue: rows.reduce((total, product) => total + product.inventoryValue, 0),
        updatedAt: latestUpdate,
      },
    };
  },
});

export const createProduct = mutation({
  args: {
    sku: v.string(),
    name: v.string(),
    category: v.string(),
    priceZar: v.number(),
    currency: v.optional(v.string()),
    stockMode: v.string(),
    stockQuantity: v.optional(v.number()),
    lowStockThreshold: v.optional(v.number()),
    status: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireProductEditor(ctx);
    const now = new Date().toISOString();
    const stockMode = normalizeStockMode(args.stockMode);
    const stockQuantity =
      stockMode === "Tracked"
        ? normalizeNonNegativeNumber(args.stockQuantity, "Stock quantity")
        : 0;
    const lowStockThreshold =
      stockMode === "Tracked"
        ? normalizeNonNegativeNumber(args.lowStockThreshold, "Low stock threshold")
        : 0;

    const id = await ctx.db.insert("crm_products", {
      sku: normalizeRequiredText(args.sku, "SKU"),
      name: normalizeRequiredText(args.name, "Product name"),
      category: normalizeRequiredText(args.category, "Category"),
      priceZar: normalizePrice(args.priceZar),
      currency: normalizeCurrency(args.currency),
      stockMode,
      stockQuantity,
      lowStockThreshold,
      status: normalizeStatus(args.status),
      description: normalizeOptionalText(args.description),
      createdAt: now,
      updatedAt: now,
      createdByUserId: viewer._id,
      updatedByUserId: viewer._id,
    });

    return { id };
  },
});

export const updateProduct = mutation({
  args: {
    productId: v.id("crm_products"),
    sku: v.string(),
    name: v.string(),
    category: v.string(),
    priceZar: v.number(),
    currency: v.optional(v.string()),
    stockMode: v.string(),
    stockQuantity: v.optional(v.number()),
    lowStockThreshold: v.optional(v.number()),
    status: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireProductEditor(ctx);
    const existing = await ctx.db.get(args.productId);
    if (!existing) {
      throw new ConvexError("Product not found.");
    }

    const stockMode = normalizeStockMode(args.stockMode);
    await ctx.db.patch(args.productId, {
      sku: normalizeRequiredText(args.sku, "SKU"),
      name: normalizeRequiredText(args.name, "Product name"),
      category: normalizeRequiredText(args.category, "Category"),
      priceZar: normalizePrice(args.priceZar),
      currency: normalizeCurrency(args.currency),
      stockMode,
      stockQuantity:
        stockMode === "Tracked"
          ? normalizeNonNegativeNumber(args.stockQuantity, "Stock quantity")
          : 0,
      lowStockThreshold:
        stockMode === "Tracked"
          ? normalizeNonNegativeNumber(args.lowStockThreshold, "Low stock threshold")
          : 0,
      status: normalizeStatus(args.status),
      description: normalizeOptionalText(args.description),
      updatedAt: new Date().toISOString(),
      updatedByUserId: viewer._id,
    });

    return { id: args.productId };
  },
});

export const deleteProduct = mutation({
  args: {
    productId: v.id("crm_products"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireProductDeleter(ctx);
    const existing = await ctx.db.get(args.productId);
    if (!existing) {
      throw new ConvexError("Product not found.");
    }

    await removeProduct(ctx, viewer, existing);
    return { id: args.productId };
  },
});

async function removeProduct(
  ctx: MutationCtx,
  viewer: Pick<Doc<"users">, "_id" | "fullName">,
  product: Doc<"crm_products">,
) {
  await ctx.db.delete(product._id);
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "product.deleted",
    aggregateType: "product",
    aggregateId: product._id,
    detail: `Deleted product ${product.name} (${product.sku}).`,
  });
}

export const deleteProducts = mutation({
  args: { productIds: v.array(v.id("crm_products")) },
  handler: async (ctx, args) => {
    const viewer = await requireProductDeleter(ctx);
    const productIds = Array.from(new Set(args.productIds));
    if (!productIds.length) throw new ConvexError("Select at least one product.");
    if (productIds.length > MAX_PRODUCT_DELETE_BATCH) {
      throw new ConvexError(`Product batches are limited to ${MAX_PRODUCT_DELETE_BATCH} records.`);
    }
    const products = await Promise.all(productIds.map((productId) => ctx.db.get(productId)));
    if (products.some((product) => !product)) throw new ConvexError("One or more products were not found.");
    for (const product of products as Doc<"crm_products">[]) await removeProduct(ctx, viewer, product);
    return { deleted: products.length };
  },
});
