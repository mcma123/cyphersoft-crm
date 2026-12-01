import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Route as ProductsRoute } from "@/routes/products";
import {
  BarChart3,
  CheckSquare,
  Filter,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { ConvexError } from "convex/values";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency } from "@/core/utils/money";
import { useProductsPage } from "@/features/products/ui/use-products-page";
import {
  DEFAULT_PRODUCT_SORT,
  PRODUCT_SORT_OPTIONS,
  sortProducts,
} from "@/features/products/application/product-sort";
import { SortMenu } from "@/components/sort-menu";
import { useStoredListSort } from "@/hooks/use-stored-list-sort";
import { useSession } from "@/lib/use-session";
import { toast } from "sonner";
import { DropdownOptionSelect } from "@/features/dropdown-options/ui/dropdown-option-select";
import { isNegotiatedPriceCategory } from "../../../../convex/productPricing.lib";

// "Customised App" products have no catalog price; it is negotiated and set on each quote.
function productPriceLabel(product: { category: string; price: number }) {
  return isNegotiatedPriceCategory(product.category) ? "Set on quote" : formatCurrency(product.price);
}

const stockModeOptions = ["Tracked", "Unlimited", "On request", "Out of stock"] as const;
const statusOptions = ["Active", "Draft", "Archived"] as const;

type ProductRow = ReturnType<typeof useProductsPage>["products"][number];
type ProductFormValues = {
  sku: string;
  name: string;
  category: string;
  price: string;
  stockMode: string;
  stockQuantity: string;
  lowStockThreshold: string;
  status: string;
  description: string;
};

export function ProductsPage() {
  const { can, isReadOnly } = useSession();
  const canView = can("products");
  const {
    featuredProducts,
    lowStockProducts,
    summary,
    products,
    createProduct,
    updateProduct,
    deleteProduct,
    deleteProducts,
  } = useProductsPage(canView);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const routeSearch = ProductsRoute.useSearch();
  const navigate = useNavigate();
  const [selectedProduct, setSelectedProduct] = useState<ProductRow | null>(null);
  // `?product=<id>` opens that product once the catalog has loaded.
  const [pendingProductId, setPendingProductId] = useState<string | null>(null);
  useEffect(() => {
    if (routeSearch.product) setPendingProductId(routeSearch.product);
  }, [routeSearch.product]);
  useEffect(() => {
    if (!pendingProductId) return;
    const product = products.find((item) => item.id === pendingProductId);
    if (!product) return;
    setSelectedProduct(product);
    setPendingProductId(null);
  }, [pendingProductId, products]);
  const [deletingProduct, setDeletingProduct] = useState<ProductRow | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [productSort, setProductSort] = useStoredListSort(
    "cyphersoft:products:sort:v1",
    PRODUCT_SORT_OPTIONS,
    DEFAULT_PRODUCT_SORT,
  );
  const sortedProducts = useMemo(() => sortProducts(products, productSort), [products, productSort]);
  const selectedIds = products
    .filter((product) => selectedProductIds.has(product.id))
    .map((product) => product.id);

  function toggleProduct(productId: string) {
    setSelectedProductIds((current) => {
      const next = new Set(current);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }

  function cancelSelection() {
    setSelectionMode(false);
    setSelectedProductIds(new Set());
  }

  async function handleBulkDelete() {
    if (!selectedIds.length) return;
    setIsBulkDeleting(true);
    try {
      const result = await deleteProducts(selectedIds);
      toast.success("Products deleted", { description: `${result.deleted} removed.` });
      cancelSelection();
      setBulkDeleteOpen(false);
    } catch (error) {
      toast.error("Delete failed", {
        description: normalizeError(error, "Failed to delete the selected products.").message,
      });
    } finally {
      setIsBulkDeleting(false);
    }
  }

  if (!canView) {
    return <NoAccess moduleName="Products" />;
  }

  const canEdit = can("products", "edit");
  const canCreate = can("products", "create");
  const canDelete = can("products", "delete");

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">Products</h1>
                {isReadOnly("products") ? <Badge variant="outline">Read-only</Badge> : null}
              </div>
              <p className="text-sm text-muted-foreground">Packages and services your company sells.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canDelete ? (
              selectionMode ? (
                <>
                  <Button
                    variant="destructive"
                    size="sm"
                    className="gap-1.5"
                    disabled={!selectedIds.length || isBulkDeleting}
                    onClick={() => setBulkDeleteOpen(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete ({selectedIds.length})
                  </Button>
                  <Button variant="ghost" size="sm" className="gap-1.5" onClick={cancelSelection}>
                    <X className="h-3.5 w-3.5" /> Cancel
                  </Button>
                </>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  disabled={!products.length}
                  onClick={() => setSelectionMode(true)}
                >
                  <CheckSquare className="h-3.5 w-3.5" /> Select products
                </Button>
              )
            ) : null}
            <SortMenu options={PRODUCT_SORT_OPTIONS} value={productSort} onChange={setProductSort} />
            <Button variant="outline" size="sm" className="gap-1.5">
              <Filter className="h-3.5 w-3.5" /> Filter
            </Button>
            <Button size="sm" className="gap-1.5" onClick={() => setIsCreateOpen(true)} disabled={!canCreate}>
              <Plus className="h-3.5 w-3.5" /> New product
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.35fr_0.95fr]">
          <Card className="p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Featured products</div>
                <div className="mt-1 text-sm text-muted-foreground">Highest-priority catalog items in your current list.</div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-right">
                <MetricCard label="Products" value={`${summary.totalProducts}`} />
                <MetricCard label="Low stock" value={`${summary.lowStockCount}`} />
                <MetricCard label="Out" value={`${summary.outOfStockCount}`} />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {featuredProducts.map((product) => (
                <Card
                  key={product.id}
                  className="cursor-pointer p-4 transition hover:shadow-md"
                  onClick={() => setSelectedProduct(product)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Badge variant="secondary" className="text-[10px]">
                        {product.category}
                      </Badge>
                      <div className="mt-2 font-semibold">{product.name}</div>
                      <div className="text-xs font-mono text-muted-foreground">{product.sku}</div>
                    </div>
                    <div className="text-right text-lg font-bold text-primary">{productPriceLabel(product)}</div>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
                    <span>{renderStockLabel(product)}</span>
                    <Badge className={statusBadgeClass(product.status)}>{product.status}</Badge>
                  </div>
                </Card>
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <BarChart3 className="h-4 w-4" />
                  Low Stock Overview
                </div>
                <div className="mt-1 text-sm text-muted-foreground">
                  Products that are low or out of stock.
                </div>
              </div>
              <div className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
                {summary.trackedProducts} tracked
              </div>
            </div>
            <div className="mt-5 space-y-4">
              {lowStockProducts.length > 0 ? (
                lowStockProducts.map((product) => {
                  const severity = stockSeverity(product);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      className="block w-full text-left"
                      onClick={() => setSelectedProduct(product)}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{product.name}</div>
                          <div className="text-xs text-muted-foreground">{renderStockLabel(product)}</div>
                        </div>
                        <Badge className={stockBadgeClass(product)}>{stockStateLabel(product)}</Badge>
                      </div>
                      <div className="h-2 rounded-full bg-muted">
                        <div
                          className={`h-2 rounded-full ${severity >= 100 ? "bg-red-500" : "bg-amber-500"}`}
                          style={{ width: `${Math.max(12, severity)}%` }}
                        />
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  No low-stock or out-of-stock products right now.
                </div>
              )}
            </div>
          </Card>
        </div>

        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                {selectionMode ? (
                  <TableHead className="w-12">
                    <Checkbox
                      checked={
                        products.length > 0 && selectedIds.length === products.length
                          ? true
                          : selectedIds.length
                            ? "indeterminate"
                            : false
                      }
                      onCheckedChange={(checked) =>
                        setSelectedProductIds(
                          checked ? new Set(products.map((product) => product.id)) : new Set(),
                        )
                      }
                      aria-label="Select all products"
                    />
                  </TableHead>
                ) : null}
                <TableHead>SKU</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Stock</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedProducts.map((product) => (
                <TableRow
                  key={product.id}
                  className={`cursor-pointer ${selectedProductIds.has(product.id) ? "bg-primary/10" : ""}`}
                  onClick={() =>
                    selectionMode ? toggleProduct(product.id) : setSelectedProduct(product)
                  }
                >
                  {selectionMode ? (
                    <TableCell onClick={(event) => event.stopPropagation()}>
                      <Checkbox
                        checked={selectedProductIds.has(product.id)}
                        onCheckedChange={() => toggleProduct(product.id)}
                        aria-label={`Select ${product.name}`}
                      />
                    </TableCell>
                  ) : null}
                  <TableCell className="font-mono text-xs">{product.sku}</TableCell>
                  <TableCell className="font-medium">{product.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{product.category}</Badge>
                  </TableCell>
                  <TableCell className="font-medium">{productPriceLabel(product)}</TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <span className="text-sm">{renderStockLabel(product)}</span>
                      <Badge variant="outline" className={`w-fit ${stockBadgeClass(product)}`}>
                        {stockStateLabel(product)}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge className={statusBadgeClass(product.status)}>{product.status}</Badge>
                  </TableCell>
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <ProductActionsMenu
                      product={product}
                      canEdit={canEdit}
                      canDelete={canDelete}
                      onEdit={() => setSelectedProduct(product)}
                      onDelete={() => setDeletingProduct(product)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>

        <ProductDialog
          open={isCreateOpen}
          title="New product"
          description="Add a product or service to the Convex product catalog."
          onOpenChange={setIsCreateOpen}
          onSubmit={async (values) => {
            try {
              await createProduct(values);
              toast.success("Product created", {
                description: `${values.name.trim()} was saved to the Convex database.`,
              });
              setIsCreateOpen(false);
            } catch (error) {
              throw normalizeError(error, "Failed to create product.");
            }
          }}
        />

        <ProductDetailsSheet
          product={selectedProduct}
          open={!!selectedProduct}
          canEdit={canEdit}
          canDelete={canDelete}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedProduct(null);
              if (routeSearch.product) void navigate({ to: "/products", search: {}, replace: true });
            }
          }}
          onDelete={(product) => {
            setDeletingProduct(product);
          }}
          onSubmit={async (values) => {
            if (!selectedProduct) {
              return;
            }

            try {
              await updateProduct(selectedProduct.id, values);
              toast.success("Product updated", {
                description: `${values.name.trim()} was updated.`,
              });
              setSelectedProduct(null);
            } catch (error) {
              throw normalizeError(error, "Failed to update product.");
            }
          }}
        />

        <AlertDialog
          open={bulkDeleteOpen}
          onOpenChange={(open) => {
            if (!open && !isBulkDeleting) setBulkDeleteOpen(false);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete selected products?</AlertDialogTitle>
              <AlertDialogDescription>
                {`${selectedIds.length} product${selectedIds.length === 1 ? "" : "s"} will be permanently removed from the catalog.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isBulkDeleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={isBulkDeleting || !selectedIds.length}
                onClick={(event) => {
                  event.preventDefault();
                  void handleBulkDelete();
                }}
              >
                {isBulkDeleting ? "Deleting..." : "Delete products"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={!!deletingProduct}
          onOpenChange={(open) => {
            if (!open) {
              setDeletingProduct(null);
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete product?</AlertDialogTitle>
              <AlertDialogDescription>
                {deletingProduct
                  ? `${deletingProduct.name} will be removed from the Convex database.`
                  : "This product will be removed from the Convex database."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  if (!deletingProduct) {
                    return;
                  }

                  void deleteProduct(deletingProduct.id)
                    .then(() => {
                      toast.success("Product deleted", {
                        description: `${deletingProduct.name} was removed.`,
                      });
                      if (selectedProduct?.id === deletingProduct.id) {
                        setSelectedProduct(null);
                      }
                      setDeletingProduct(null);
                    })
                    .catch((error) => {
                      toast.error("Delete failed", {
                        description: normalizeError(error, "Failed to delete product.").message,
                      });
                    });
                }}
              >
                Delete product
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AppShell>
  );
}

function ProductActionsMenu({
  product,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
}: {
  product: ProductRow;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>{product.name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onEdit} disabled={!canEdit}>
          <Pencil className="h-4 w-4" />
          Edit product
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onDelete}
          disabled={!canDelete}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
          Delete product
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ProductDialog({
  open,
  title,
  description,
  product,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  title: string;
  description: string;
  product?: ProductRow | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: ProductFormValues) => Promise<void>;
}) {
  const [values, setValues] = useState<ProductFormValues>(getInitialValues(product));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setValues(getInitialValues(product));
      setErrors({});
    }
  }, [open, product]);

  const setField = (name: keyof ProductFormValues, value: string) => {
    setValues((current) => {
      const next = { ...current, [name]: value };
      if (name === "stockMode" && value !== "Tracked") {
        next.stockQuantity = "0";
        next.lowStockThreshold = "0";
      }
      return next;
    });
    if (errors[name]) {
      setErrors((current) => ({ ...current, [name]: "" }));
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (!values.sku.trim()) nextErrors.sku = "SKU is required.";
    if (!values.name.trim()) nextErrors.name = "Name is required.";
    if (!values.category.trim()) nextErrors.category = "Category is required.";
    const negotiatedPrice = isNegotiatedPriceCategory(values.category);
    if (
      !negotiatedPrice &&
      (!values.price.trim() || Number.isNaN(Number(values.price)) || Number(values.price) < 0)
    ) {
      nextErrors.price = "Price must be 0 or greater.";
    }

    if (values.stockMode === "Tracked") {
      if (Number.isNaN(Number(values.stockQuantity)) || Number(values.stockQuantity) < 0) {
        nextErrors.stockQuantity = "Stock quantity must be 0 or greater.";
      }
      if (Number.isNaN(Number(values.lowStockThreshold)) || Number(values.lowStockThreshold) < 0) {
        nextErrors.lowStockThreshold = "Threshold must be 0 or greater.";
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    // Negotiated-price products store no catalog price; quotes carry the agreed price.
    await onSubmit(negotiatedPrice ? { ...values, price: "0" } : values);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <ProductForm values={values} errors={errors} setField={setField} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">{product ? "Save changes" : "Create product"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProductDetailsSheet({
  product,
  open,
  canEdit,
  canDelete,
  onOpenChange,
  onDelete,
  onSubmit,
}: {
  product: ProductRow | null;
  open: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: (product: ProductRow) => void;
  onSubmit: (values: ProductFormValues) => Promise<void>;
}) {
  const [values, setValues] = useState<ProductFormValues>(getInitialValues(product));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setValues(getInitialValues(product));
      setErrors({});
    }
  }, [open, product]);

  if (!product) {
    return null;
  }

  const setField = (name: keyof ProductFormValues, value: string) => {
    setValues((current) => {
      const next = { ...current, [name]: value };
      if (name === "stockMode" && value !== "Tracked") {
        next.stockQuantity = "0";
        next.lowStockThreshold = "0";
      }
      return next;
    });
    if (errors[name]) {
      setErrors((current) => ({ ...current, [name]: "" }));
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (!values.sku.trim()) nextErrors.sku = "SKU is required.";
    if (!values.name.trim()) nextErrors.name = "Name is required.";
    if (!values.category.trim()) nextErrors.category = "Category is required.";
    const negotiatedPrice = isNegotiatedPriceCategory(values.category);
    if (
      !negotiatedPrice &&
      (!values.price.trim() || Number.isNaN(Number(values.price)) || Number(values.price) < 0)
    ) {
      nextErrors.price = "Price must be 0 or greater.";
    }

    if (values.stockMode === "Tracked") {
      if (Number.isNaN(Number(values.stockQuantity)) || Number(values.stockQuantity) < 0) {
        nextErrors.stockQuantity = "Stock quantity must be 0 or greater.";
      }
      if (Number.isNaN(Number(values.lowStockThreshold)) || Number(values.lowStockThreshold) < 0) {
        nextErrors.lowStockThreshold = "Threshold must be 0 or greater.";
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    // Negotiated-price products store no catalog price; quotes carry the agreed price.
    await onSubmit(negotiatedPrice ? { ...values, price: "0" } : values);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-[560px]">
        <SheetHeader>
          <div className="text-xs font-semibold uppercase text-muted-foreground">Product details</div>
          <SheetTitle className="text-xl font-semibold">{product.name}</SheetTitle>
        </SheetHeader>

        <div className="mt-6 flex items-center gap-2">
          <Badge variant="outline">{product.category}</Badge>
          <Badge className={statusBadgeClass(product.status)}>{product.status}</Badge>
          <Badge variant="outline" className={stockBadgeClass(product)}>
            {stockStateLabel(product)}
          </Badge>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <ProductForm values={values} errors={errors} setField={setField} disabled={!canEdit} />
          <div className="flex items-center justify-between pt-2">
            <Button
              type="button"
              variant="outline"
              className="gap-2 text-destructive hover:text-destructive"
              onClick={() => onDelete(product)}
              disabled={!canDelete}
            >
              <Trash2 className="h-4 w-4" />
              Delete product
            </Button>
            <Button type="submit" disabled={!canEdit}>
              Save changes
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function ProductForm({
  values,
  errors,
  setField,
  disabled = false,
}: {
  values: ProductFormValues;
  errors: Record<string, string>;
  setField: (name: keyof ProductFormValues, value: string) => void;
  disabled?: boolean;
}) {
  const trackedStock = values.stockMode === "Tracked";

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="SKU" htmlFor="sku" error={errors.sku}>
        <Input id="sku" value={values.sku} onChange={(event) => setField("sku", event.target.value)} disabled={disabled} />
      </Field>
      <Field label="Product name" htmlFor="name" error={errors.name}>
        <Input id="name" value={values.name} onChange={(event) => setField("name", event.target.value)} disabled={disabled} />
      </Field>
      <Field label="Category" htmlFor="category" error={errors.category}>
        <DropdownOptionSelect
          field="productCategory"
          id="category"
          value={values.category}
          onChange={(value) => setField("category", value)}
          placeholder="Select a category"
          disabled={disabled}
        />
      </Field>
      <Field label="Price (ZAR)" htmlFor="price" error={errors.price}>
        {isNegotiatedPriceCategory(values.category) ? (
          <div id="price" className="flex h-9 items-center rounded-md border border-dashed px-3 text-sm text-muted-foreground">
            Price is set on each quote
          </div>
        ) : (
          <Input
            id="price"
            type="number"
            min="0"
            step="0.01"
            value={values.price}
            onChange={(event) => setField("price", event.target.value)}
            disabled={disabled}
          />
        )}
      </Field>
      <Field label="Stock mode" htmlFor="stockMode">
        <Select value={values.stockMode} onValueChange={(value) => setField("stockMode", value)} disabled={disabled}>
          <SelectTrigger id="stockMode">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {stockModeOptions.map((mode) => (
              <SelectItem key={mode} value={mode}>
                {mode}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Status" htmlFor="status">
        <Select value={values.status} onValueChange={(value) => setField("status", value)} disabled={disabled}>
          <SelectTrigger id="status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statusOptions.map((status) => (
              <SelectItem key={status} value={status}>
                {status}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Stock left" htmlFor="stockQuantity" error={errors.stockQuantity}>
        <Input
          id="stockQuantity"
          type="number"
          min="0"
          value={values.stockQuantity}
          onChange={(event) => setField("stockQuantity", event.target.value)}
          disabled={disabled || !trackedStock}
        />
      </Field>
      <Field label="Low-stock threshold" htmlFor="lowStockThreshold" error={errors.lowStockThreshold}>
        <Input
          id="lowStockThreshold"
          type="number"
          min="0"
          value={values.lowStockThreshold}
          onChange={(event) => setField("lowStockThreshold", event.target.value)}
          disabled={disabled || !trackedStock}
        />
      </Field>
      <div className="md:col-span-2">
        <Field label="Description" htmlFor="description">
          <Textarea
            id="description"
            rows={4}
            value={values.description}
            onChange={(event) => setField("description", event.target.value)}
            disabled={disabled}
          />
        </Field>
      </div>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-background px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 text-base font-semibold">{value}</div>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
  error,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  error?: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function getInitialValues(product?: ProductRow | null): ProductFormValues {
  return {
    sku: product?.sku ?? "",
    name: product?.name ?? "",
    category: product?.category ?? "",
    price: product ? `${product.price}` : "",
    stockMode: product?.stockMode ?? "Tracked",
    stockQuantity: product ? `${product.stockQuantity}` : "0",
    lowStockThreshold: product ? `${product.lowStockThreshold}` : "5",
    status: product?.status ?? "Active",
    description: product?.description ?? "",
  };
}

function renderStockLabel(product: ProductRow) {
  if (product.stockMode === "Tracked") {
    return `${product.stockQuantity} left`;
  }
  if (product.stockMode === "Unlimited") {
    return "Unlimited";
  }
  if (product.stockMode === "On request") {
    return "On request";
  }
  return "Out of stock";
}

function stockStateLabel(product: ProductRow) {
  if (product.stockMode === "Out of stock") {
    return "Out of stock";
  }
  if (product.stockMode === "Unlimited") {
    return "Unlimited";
  }
  if (product.stockMode === "On request") {
    return "On request";
  }
  if (product.stockQuantity <= 0) {
    return "Out of stock";
  }
  if (product.stockQuantity <= product.lowStockThreshold) {
    return "Low stock";
  }
  return "In stock";
}

function stockSeverity(product: ProductRow) {
  if (product.stockMode === "Out of stock" || (product.stockMode === "Tracked" && product.stockQuantity <= 0)) {
    return 100;
  }
  if (product.stockMode !== "Tracked") {
    return 0;
  }

  const threshold = Math.max(product.lowStockThreshold, 1);
  const ratio = 1 - product.stockQuantity / threshold;
  return Math.min(100, Math.max(20, Math.round(ratio * 100)));
}

function stockBadgeClass(product: ProductRow) {
  const state = stockStateLabel(product);
  if (state === "Out of stock") {
    return "border-red-200 bg-red-100 text-red-700";
  }
  if (state === "Low stock") {
    return "border-amber-200 bg-amber-100 text-amber-700";
  }
  if (state === "In stock") {
    return "border-emerald-200 bg-emerald-100 text-emerald-700";
  }
  return "border-slate-200 bg-slate-100 text-slate-700";
}

function statusBadgeClass(status: string) {
  if (status === "Active") {
    return "bg-emerald-100 text-emerald-700 hover:bg-emerald-100";
  }
  if (status === "Draft") {
    return "bg-amber-100 text-amber-700 hover:bg-amber-100";
  }
  return "bg-slate-100 text-slate-600 hover:bg-slate-100";
}

function normalizeError(error: unknown, fallbackMessage: string) {
  if (error instanceof ConvexError) {
    return new Error(String(error.data));
  }
  if (error instanceof Error && error.message) {
    return error;
  }
  return new Error(fallbackMessage);
}
