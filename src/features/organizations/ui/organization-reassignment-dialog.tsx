import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, Search, UserRoundCheck } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export type AssignableOrganizationOwner = {
  id: string;
  fullName: string;
  username: string;
  initials: string;
  isCurrentUser: boolean;
};

type OrganizationReassignmentDialogProps = {
  open: boolean;
  selectedCount: number;
  owners: AssignableOrganizationOwner[];
  isLoading: boolean;
  isSubmitting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (owner: AssignableOrganizationOwner) => Promise<void>;
};

export function OrganizationReassignmentDialog({
  open,
  selectedCount,
  owners,
  isLoading,
  isSubmitting,
  onOpenChange,
  onConfirm,
}: OrganizationReassignmentDialogProps) {
  const [search, setSearch] = useState("");
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setSearch("");
      setSelectedOwnerId(null);
    }
  }, [open]);

  const filteredOwners = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return owners;
    return owners.filter((owner) =>
      `${owner.fullName} ${owner.username}`.toLowerCase().includes(needle),
    );
  }, [owners, search]);
  const selectedOwner = owners.find((owner) => owner.id === selectedOwnerId) ?? null;
  const currentUser = owners.find((owner) => owner.isCurrentUser) ?? null;

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !isSubmitting && onOpenChange(nextOpen)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reassign {selectedCount} selected organizations</DialogTitle>
          <DialogDescription>
            Choose one organization owner. Every selected organization, including selections from other pages,
            will be assigned to that person.
          </DialogDescription>
        </DialogHeader>

        {currentUser ? (
          <Button
            type="button"
            variant="secondary"
            className="justify-start gap-2"
            disabled={isSubmitting}
            onClick={() => setSelectedOwnerId(currentUser.id)}
          >
            <UserRoundCheck className="h-4 w-4" /> Assign to me ({currentUser.fullName})
          </Button>
        ) : null}

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            className="pl-9"
            placeholder="Search organization owners"
            onChange={(event) => setSearch(event.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border p-1">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading organization owners…
            </div>
          ) : filteredOwners.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No eligible organization owners found.
            </p>
          ) : (
            filteredOwners.map((owner) => {
              const selected = owner.id === selectedOwnerId;
              return (
                <button
                  key={owner.id}
                  type="button"
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors hover:bg-accent ${
                    selected ? "bg-accent" : ""
                  }`}
                  onClick={() => setSelectedOwnerId(owner.id)}
                  disabled={isSubmitting}
                >
                  <Avatar className="h-8 w-8">
                    <AvatarFallback>{owner.initials}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {owner.fullName} {owner.isCurrentUser ? "(You)" : ""}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      @{owner.username}
                    </span>
                  </span>
                  {selected ? <Check className="h-4 w-4 text-primary" /> : null}
                </button>
              );
            })
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!selectedOwner || isSubmitting}
            onClick={() => selectedOwner && void onConfirm(selectedOwner)}
          >
            {isSubmitting ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Reassigning…
              </span>
            ) : (
              `Reassign ${selectedCount} organizations`
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
