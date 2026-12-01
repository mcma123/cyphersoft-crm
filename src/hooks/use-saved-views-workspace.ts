import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import {
  sameSavedViewConfiguration,
  type SavedViewConfiguration,
  type SavedViewModule,
} from "../../convex/savedViews.lib";

// Generic private saved-views workspace (same behaviour as Leads views): a temporary "All" workspace,
// named views that save manually (edits stay a draft until Save or Save as new view), close/reopen
// tabs, rename and delete.

export type SavedViewSaveState = "idle" | "saving" | "saved" | "error";

export type SavedViewItem<TConfig> = {
  id: string;
  name: string;
  configuration: TConfig;
  isOpen: boolean;
  position: number;
  updatedAt: string;
};

export function useSavedViewsWorkspace<TConfig extends SavedViewConfiguration>(options: {
  module: SavedViewModule;
  enabled: boolean;
  createDefault: () => TConfig;
  normalize: (value: Partial<SavedViewConfiguration> | null | undefined) => TConfig;
}) {
  const { module, enabled, createDefault, normalize } = options;
  const rawViews = useQuery(api.savedViews.list, enabled ? { module } : "skip");
  const createMutation = useMutation(api.savedViews.create);
  const updateMutation = useMutation(api.savedViews.update);
  const renameMutation = useMutation(api.savedViews.rename);
  const setOpenMutation = useMutation(api.savedViews.setOpen);
  const removeMutation = useMutation(api.savedViews.remove);
  const normalizeRef = useRef(normalize);
  normalizeRef.current = normalize;

  const savedViews = useMemo<SavedViewItem<TConfig>[]>(
    () =>
      (rawViews ?? []).map((view) => ({
        id: String(view._id),
        name: view.name,
        configuration: normalizeRef.current(view),
        isOpen: view.isOpen,
        position: view.position,
        updatedAt: view.updatedAt,
      })),
    [rawViews],
  );

  const [temporaryConfiguration, setTemporaryConfiguration] = useState<TConfig>(createDefault);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, TConfig>>({});
  const [saveStates, setSaveStates] = useState<Record<string, SavedViewSaveState>>({});
  const locallyCreatedIds = useRef(new Set<string>());

  useEffect(() => {
    for (const view of savedViews) locallyCreatedIds.current.delete(view.id);
    setDrafts((current) => {
      const next = { ...current };
      for (const view of savedViews) if (!next[view.id]) next[view.id] = view.configuration;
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
  const activeConfiguration: TConfig = activeViewId
    ? (drafts[activeViewId] ?? activeSavedView?.configuration ?? createDefault())
    : temporaryConfiguration;

  // Views whose draft differs from the stored configuration.
  const dirtyViewIds = useMemo(
    () =>
      new Set(
        savedViews
          .filter((view) => drafts[view.id] && !sameSavedViewConfiguration(drafts[view.id], view.configuration))
          .map((view) => view.id),
      ),
    [drafts, savedViews],
  );
  const activeIsDirty = activeViewId ? dirtyViewIds.has(activeViewId) : false;

  const updateActiveConfiguration = useCallback(
    (update: Partial<TConfig> | ((current: TConfig) => TConfig)) => {
      const next = normalizeRef.current(
        typeof update === "function" ? update(activeConfiguration) : { ...activeConfiguration, ...update },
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
    setSaveStates((current) => ({ ...current, [viewId]: "saving" }));
    try {
      await updateMutation({ viewId: viewId as never, ...toPayload(normalizeRef.current(activeConfiguration)) });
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
    async (name: string, configuration?: TConfig) => {
      const normalized = normalizeRef.current(configuration ?? createDefault());
      const result = await createMutation({ module, name, ...toPayload(normalized) });
      const viewId = String(result.viewId);
      locallyCreatedIds.current.add(viewId);
      setDrafts((current) => ({ ...current, [viewId]: normalized }));
      setSaveStates((current) => ({ ...current, [viewId]: "saved" }));
      setActiveViewId(viewId);
      return viewId;
    },
    [createDefault, createMutation, module],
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
    isLoading: enabled && rawViews === undefined,
    activeViewId,
    activeSavedView,
    activeConfiguration,
    activeSaveState: activeViewId ? (saveStates[activeViewId] ?? "idle") : ("idle" as SavedViewSaveState),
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

function toPayload(configuration: SavedViewConfiguration) {
  return {
    filters: configuration.filters.map((filter) => ({ column: filter.column, value: filter.value })),
    searchText: configuration.searchText,
    displayMode: configuration.displayMode,
    visibleColumns: [...configuration.visibleColumns],
    pageSize: configuration.pageSize,
    options: { ...configuration.options },
  };
}

export type SavedViewsWorkspace<TConfig extends SavedViewConfiguration = SavedViewConfiguration> = ReturnType<
  typeof useSavedViewsWorkspace<TConfig>
>;
