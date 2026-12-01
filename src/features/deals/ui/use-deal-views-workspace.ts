import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { normalizeAddedPeriod } from "../../../../convex/addedPeriod.lib";
import {
  createDefaultDealViewConfiguration,
  normalizeDealViewConfiguration,
  sameDealViewConfiguration,
  type DealViewConfiguration,
} from "../application/deal-views";
import type { DealFilter, DealFilterColumn } from "../application/filter-deals";
import { readStoredDealColumns } from "./use-visible-deal-columns";

export type DealViewSaveState = "idle" | "saving" | "saved" | "error";

export type SavedDealView = {
  id: string;
  name: string;
  configuration: DealViewConfiguration;
  totalDeals: number | undefined;
  isOpen: boolean;
  position: number;
  updatedAt: string;
};

// Saved views save manually: edits inside a view stay as a draft (shown as unsaved changes) until
// the user chooses Save or Save as new view, so building on a view never changes it by accident.
export function useDealViewsWorkspace(enabled: boolean) {
  const rawViews = useQuery(api.dealViews.list, enabled ? {} : "skip");
  const rawCounts = useQuery(api.dealViews.getCounts, enabled ? {} : "skip");
  const createMutation = useMutation(api.dealViews.create);
  const updateMutation = useMutation(api.dealViews.update);
  const renameMutation = useMutation(api.dealViews.rename);
  const setOpenMutation = useMutation(api.dealViews.setOpen);
  const removeMutation = useMutation(api.dealViews.remove);

  const countsByViewId = useMemo(
    () => new Map((rawCounts?.views ?? []).map((item) => [String(item.viewId), item.totalDeals])),
    [rawCounts],
  );

  const savedViews = useMemo<SavedDealView[]>(
    () =>
      (rawViews ?? []).map((view) => ({
        id: String(view._id),
        name: view.name,
        configuration: normalizeDealViewConfiguration({
          filters: view.filters as DealFilter[],
          searchText: view.searchText,
          displayMode: view.displayMode,
          visibleColumns: view.visibleColumns as DealFilterColumn[],
          sort: view.sort,
          addedPeriod: normalizeAddedPeriod(view.addedPeriod),
        }),
        totalDeals: countsByViewId.get(String(view._id)),
        isOpen: view.isOpen,
        position: view.position,
        updatedAt: view.updatedAt,
      })),
    [countsByViewId, rawViews],
  );

  const [temporaryConfiguration, setTemporaryConfiguration] = useState(
    createDefaultDealViewConfiguration,
  );
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DealViewConfiguration>>({});
  const [saveStates, setSaveStates] = useState<Record<string, DealViewSaveState>>({});
  const locallyCreatedIds = useRef(new Set<string>());

  useEffect(() => {
    setTemporaryConfiguration((current) => ({
      ...current,
      visibleColumns: readStoredDealColumns(),
    }));
  }, []);

  useEffect(() => {
    for (const view of savedViews) locallyCreatedIds.current.delete(view.id);
    setDrafts((current) => {
      const next = { ...current };
      for (const view of savedViews) {
        if (!next[view.id]) next[view.id] = view.configuration;
      }
      for (const id of Object.keys(next)) {
        if (!savedViews.some((view) => view.id === id) && id !== activeViewId) delete next[id];
      }
      return next;
    });
  }, [activeViewId, savedViews]);

  useEffect(() => {
    if (
      activeViewId &&
      rawViews !== undefined &&
      !locallyCreatedIds.current.has(activeViewId) &&
      !savedViews.some((view) => view.id === activeViewId)
    ) {
      setActiveViewId(null);
    }
  }, [activeViewId, rawViews, savedViews]);

  const activeSavedView = savedViews.find((view) => view.id === activeViewId) ?? null;
  const activeConfiguration = activeViewId
    ? (drafts[activeViewId] ??
      activeSavedView?.configuration ??
      createDefaultDealViewConfiguration())
    : temporaryConfiguration;

  // Views whose draft differs from the stored configuration.
  const dirtyViewIds = useMemo(
    () =>
      new Set(
        savedViews
          .filter((view) => drafts[view.id] && !sameDealViewConfiguration(drafts[view.id], view.configuration))
          .map((view) => view.id),
      ),
    [drafts, savedViews],
  );
  const activeIsDirty = activeViewId ? dirtyViewIds.has(activeViewId) : false;

  const updateActiveConfiguration = useCallback(
    (
      update:
        | Partial<DealViewConfiguration>
        | ((current: DealViewConfiguration) => DealViewConfiguration),
    ) => {
      const next = normalizeDealViewConfiguration(
        typeof update === "function"
          ? update(activeConfiguration)
          : { ...activeConfiguration, ...update },
      );
      if (!activeViewId) {
        setTemporaryConfiguration(next);
        return;
      }
      setDrafts((current) => ({ ...current, [activeViewId]: next }));
      setSaveStates((current) => ({ ...current, [activeViewId]: "idle" }));
    },
    [activeConfiguration, activeViewId],
  );

  /** Save: stores the active view's draft over the view. */
  const saveActiveView = useCallback(async () => {
    if (!activeViewId) return;
    const viewId = activeViewId;
    const configuration = normalizeDealViewConfiguration(activeConfiguration);
    setSaveStates((current) => ({ ...current, [viewId]: "saving" }));
    try {
      await updateMutation({ viewId: viewId as never, ...configuration });
      setSaveStates((current) => ({ ...current, [viewId]: "saved" }));
    } catch (error) {
      setSaveStates((current) => ({ ...current, [viewId]: "error" }));
      throw error;
    }
  }, [activeConfiguration, activeViewId, updateMutation]);

  /** Discard: puts the active view back to what is stored. */
  const discardActiveChanges = useCallback(() => {
    if (!activeViewId || !activeSavedView) return;
    const viewId = activeViewId;
    setDrafts((current) => ({ ...current, [viewId]: activeSavedView.configuration }));
    setSaveStates((current) => ({ ...current, [viewId]: "idle" }));
  }, [activeSavedView, activeViewId]);

  const createView = useCallback(
    async (name: string, configuration = createDefaultDealViewConfiguration()) => {
      const normalized = normalizeDealViewConfiguration(configuration);
      const result = await createMutation({ name, ...normalized });
      const viewId = String(result.viewId);
      locallyCreatedIds.current.add(viewId);
      setDrafts((current) => ({ ...current, [viewId]: normalized }));
      setSaveStates((current) => ({ ...current, [viewId]: "saved" }));
      setActiveViewId(viewId);
      return viewId;
    },
    [createMutation],
  );

  /**
   * Save as new view: stores the current configuration (the view plus any unsaved changes) as a
   * new view and leaves the original exactly as it was stored.
   */
  const saveActiveViewAsNew = useCallback(
    async (name: string) => {
      const originalId = activeViewId;
      const original = activeSavedView;
      const viewId = await createView(name, activeConfiguration);
      if (originalId && original) {
        setDrafts((current) => ({ ...current, [originalId]: original.configuration }));
      }
      return viewId;
    },
    [activeConfiguration, activeSavedView, activeViewId, createView],
  );

  const closeView = useCallback(
    async (viewId: string) => {
      await setOpenMutation({ viewId: viewId as never, isOpen: false });
      if (activeViewId === viewId) setActiveViewId(null);
    },
    [activeViewId, setOpenMutation],
  );

  const reopenView = useCallback(
    async (viewId: string) => {
      await setOpenMutation({ viewId: viewId as never, isOpen: true });
      setActiveViewId(viewId);
    },
    [setOpenMutation],
  );

  const deleteView = useCallback(
    async (viewId: string) => {
      locallyCreatedIds.current.delete(viewId);
      await removeMutation({ viewId: viewId as never });
      setDrafts((current) => {
        const next = { ...current };
        delete next[viewId];
        return next;
      });
      if (activeViewId === viewId) setActiveViewId(null);
    },
    [activeViewId, removeMutation],
  );

  return {
    savedViews,
    totalDealCount: rawCounts?.totalDeals,
    isLoading: rawViews === undefined,
    activeViewId,
    activeSavedView,
    activeConfiguration,
    activeSaveState: activeViewId ? (saveStates[activeViewId] ?? "idle") : "idle",
    activeIsDirty,
    dirtyViewIds,
    activateView: setActiveViewId,
    updateActiveConfiguration,
    createView,
    saveActiveView,
    saveActiveViewAsNew,
    discardActiveChanges,
    renameView: (viewId: string, name: string) => renameMutation({ viewId: viewId as never, name }),
    closeView,
    reopenView,
    deleteView,
  };
}

export type DealViewsWorkspace = ReturnType<typeof useDealViewsWorkspace>;
