// Uploads one file to Convex storage for a Team Messages attachment (the message send checks it again).
import { useConvex, useMutation } from "convex/react";
import { normalizeConvexStorageUrl } from "@/lib/convex-storage-url";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { validateChatFile } from "../../../../convex/chat.lib";

export type UploadedFile = {
  storageId: Id<"_storage">;
  name: string;
  size: number;
  contentType: string;
};

export function useChatUpload() {
  const convex = useConvex();
  const generateUploadUrl = useMutation(api.chat.generateUploadUrl);
  return async function upload(file: File): Promise<UploadedFile> {
    const error = validateChatFile({ name: file.name, size: file.size });
    if (error) throw new Error(error);
    const uploadUrl = await generateUploadUrl({});
    const response = await fetch(normalizeConvexStorageUrl(uploadUrl, convex.url), {
      method: "POST",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    if (!response.ok) throw new Error(`"${file.name}" didn't upload. Try again.`);
    const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
    return { storageId, name: file.name, size: file.size, contentType: file.type };
  };
}
