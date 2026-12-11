import { useCallback, useEffect, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { WhatsAppTemplate } from "../../../../convex/whatsapp.lib";
import { readableErrorMessage } from "@/lib/archive-error-toast";

export type WhatsAppTemplateOption = WhatsAppTemplate & { sendable: boolean };

/** Templates of the connected WhatsApp number, loaded from Zernio (refresh on demand). */
export function useWhatsAppTemplates() {
  const settings = useQuery(api.whatsapp.getSettings, {});
  const listTemplates = useAction(api.zernio.listTemplates);
  const [templates, setTemplates] = useState<WhatsAppTemplateOption[] | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const accountId = settings?.account?.accountId ?? null;
  const ready = Boolean(settings?.apiKeyConfigured && accountId);

  const refresh = useCallback(async () => {
    if (!ready) {
      setTemplates([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setTemplates((await listTemplates({})) as WhatsAppTemplateOption[]);
    } catch (caught) {
      setError(readableErrorMessage(caught, "Could not load templates from Zernio."));
      setTemplates([]);
    } finally {
      setLoading(false);
    }
  }, [listTemplates, ready]);

  useEffect(() => {
    if (settings === undefined) return;
    void refresh();
  }, [settings === undefined, accountId, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  return { templates, error, loading, refresh, ready, settings };
}
