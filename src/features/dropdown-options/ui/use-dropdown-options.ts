import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { DropdownField } from "../../../../convex/dropdownOptions.lib";
import { readableErrorMessage } from "@/lib/archive-error-toast";

/** A managed dropdown's current options (Settings > Dropdown fields); undefined while loading. */
export function useDropdownOptions(field: DropdownField, enabled = true) {
  return useQuery(api.dropdownOptions.listOptions, enabled ? { field } : "skip");
}

/** Adds an option and returns its stored spelling; toasts and rethrows on failure. */
export function useAddDropdownOption(field: DropdownField) {
  const addOption = useMutation(api.dropdownOptions.addOption);
  return async (name: string) => {
    try {
      return await addOption({ field, name });
    } catch (error) {
      toast.error("Couldn't add the option", { description: readableErrorMessage(error, "Please try again.") });
      throw error;
    }
  };
}
