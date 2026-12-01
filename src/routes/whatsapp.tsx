import { createFileRoute } from "@tanstack/react-router";
import { parseWhatsAppSearch } from "@/features/whatsapp/application/whatsapp-navigation";
import { WhatsAppPage } from "@/features/whatsapp/ui/whatsapp-page";

export const Route = createFileRoute("/whatsapp")({
  validateSearch: parseWhatsAppSearch,
  head: () => ({ meta: [{ title: "WhatsApp | Cyphersoft CRM" }] }),
  component: WhatsAppPage,
});
