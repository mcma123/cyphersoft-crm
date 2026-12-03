import { useEffect, useMemo, useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { Check, ChevronsUpDown, Loader2, RefreshCw } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { cn } from "@/lib/utils";

function formatPrice(model: { inputPricePerMillion: number | null; outputPricePerMillion: number | null }) {
  if (model.inputPricePerMillion === null || model.outputPricePerMillion === null) return "price unknown";
  if (model.inputPricePerMillion === 0 && model.outputPricePerMillion === 0) return "free";
  return `$${model.inputPricePerMillion} in · $${model.outputPricePerMillion} out per 1M tokens`;
}

/**
 * Searchable OpenRouter model picker. Lists only models that can call tools (the assistant needs
 * tools to work in the CRM). Refreshes the cached list from OpenRouter when it is older than a day.
 */
export function ModelPicker({
  value,
  onChange,
  disabled,
  placeholder = "Choose a model",
}: {
  value: string | null;
  onChange: (modelId: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const catalog = useQuery(api.ai.models.listModels, {});
  const refreshModels = useAction(api.ai.models.refreshModels);
  const autoRefreshed = useRef(false);

  async function refresh() {
    setRefreshing(true);
    setError(null);
    try {
      await refreshModels({});
    } catch (refreshError) {
      setError(readableErrorMessage(refreshError, "Could not load models from OpenRouter."));
    } finally {
      setRefreshing(false);
    }
  }

  // Load the list from OpenRouter the first time the picker is opened with a missing or stale cache.
  useEffect(() => {
    if (open && catalog?.stale && !autoRefreshed.current) {
      autoRefreshed.current = true;
      void refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, catalog?.stale]);

  const selected = useMemo(
    () => catalog?.models.find((model) => model.id === value) ?? null,
    [catalog, value],
  );

  return (
    <div className="space-y-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="w-full justify-between font-normal"
          >
            <span className="truncate">
              {selected ? selected.name : value ?? placeholder}
              {selected && <span className="ml-2 text-xs text-muted-foreground">{selected.id}</span>}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[min(520px,90vw)] p-0" align="start">
          <Command
            filter={(itemValue, search) =>
              itemValue.toLowerCase().includes(search.toLowerCase().trim()) ? 1 : 0
            }
          >
            <div className="flex items-center gap-1 border-b pr-2">
              <div className="flex-1">
                <CommandInput placeholder="Search models, e.g. claude, gpt, gemini…" className="border-0" />
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                onClick={refresh}
                disabled={refreshing}
                aria-label="Reload models from OpenRouter"
                title="Reload models from OpenRouter"
              >
                <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
              </Button>
            </div>
            <CommandList className="max-h-80">
              {catalog === undefined || (refreshing && !catalog.models.length) ? (
                <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading models…
                </div>
              ) : (
                <>
                  <CommandEmpty>No models match. Try another name.</CommandEmpty>
                  <CommandGroup heading={`${catalog.models.length} models that support tools`}>
                    {catalog.models.map((model) => (
                      <CommandItem
                        key={model.id}
                        value={`${model.name} ${model.id}`}
                        onSelect={() => {
                          onChange(model.id);
                          setOpen(false);
                        }}
                      >
                        <Check
                          className={cn("mr-2 h-4 w-4", value === model.id ? "opacity-100" : "opacity-0")}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm">{model.name}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            {model.id} · {formatPrice(model)}
                          </div>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
