import { useConvex, useMutation, useQuery } from "convex/react";
import { normalizeConvexStorageUrl } from "@/lib/convex-storage-url";
import { api } from "../../convex/_generated/api";
import { validateEmailAttachmentFile } from "../../convex/bulkEmail.lib";

export type EmailAttachment = {
  id: string;
  name: string;
  contentType: string;
  size: number;
  kind: "price_list" | "general";
  uploadedByName: string;
  updatedAt: string;
};

// Shared Convex file-storage wiring for email attachments and the reusable price list.
export function useEmailAttachments(enabled = true) {
  const convex = useConvex();
  const priceListResult = useQuery(api.emailAttachments.getPriceList, enabled ? {} : "skip");
  const generateUploadUrl = useMutation(api.emailAttachments.generateUploadUrl);
  const saveUploadedAttachment = useMutation(api.emailAttachments.saveUploadedAttachment);
  const discardAttachmentMutation = useMutation(api.emailAttachments.discardAttachment);
  const removePriceListMutation = useMutation(api.emailAttachments.removePriceList);

  async function upload(file: File, kind: EmailAttachment["kind"]): Promise<EmailAttachment> {
    const error = validateEmailAttachmentFile({
      name: file.name,
      size: file.size,
      contentType: file.type,
    });
    if (error) throw new Error(error);
    const uploadUrl = await generateUploadUrl({});
    const response = await fetch(normalizeConvexStorageUrl(uploadUrl, convex.url), {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!response.ok) throw new Error("The file upload failed. Try again.");
    const { storageId } = (await response.json()) as { storageId: string };
    return (await saveUploadedAttachment({
      storageId: storageId as never,
      name: file.name,
      kind,
    })) as EmailAttachment;
  }

  return {
    isLoading: enabled && priceListResult === undefined,
    priceList: (priceListResult?.priceList ?? null) as EmailAttachment | null,
    priceListUrl: normalizeConvexStorageUrl(priceListResult?.downloadUrl ?? null, convex.url),
    canManagePriceList: priceListResult?.canManage ?? false,
    uploadAttachment: (file: File) => upload(file, "general"),
    uploadPriceList: (file: File) => upload(file, "price_list"),
    discardAttachment: (attachmentId: string) =>
      discardAttachmentMutation({ attachmentId: attachmentId as never }),
    removePriceList: () => removePriceListMutation({}),
  };
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
