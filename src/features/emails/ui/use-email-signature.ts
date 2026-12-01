import { useConvex, useMutation, useQuery } from "convex/react";
import { normalizeConvexStorageUrl } from "@/lib/convex-storage-url";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  SIGNATURE_CONTENT_TYPE,
  SIGNATURE_UPLOAD_MAX_DIMENSION,
  maxSignatureBytes,
  validateSignatureDimensions,
  type SignatureSource,
} from "../../../../convex/emailSignature.lib";
import type { ExportedSignature } from "./signature-pad";

const UPLOAD_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_UPLOAD_FILE_BYTES = 5 * 1024 * 1024;

/** Converts an uploaded image to a PNG whose longest side is at most 800px (keeps transparency). */
export async function imageFileToSignaturePng(file: File): Promise<ExportedSignature> {
  if (!UPLOAD_TYPES.includes(file.type)) throw new Error("Upload a PNG, JPEG, or WebP image.");
  if (file.size > MAX_UPLOAD_FILE_BYTES) throw new Error("The image must be 5 MB or smaller.");
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("That image could not be read. Try another file."));
      element.src = url;
    });
    const scale = Math.min(1, SIGNATURE_UPLOAD_MAX_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser could not process the image.");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, SIGNATURE_CONTENT_TYPE));
    if (!blob) throw new Error("Your browser could not process the image.");
    return { blob, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type EmailSignature = {
  url: string | null;
  enabled: boolean;
  width: number;
  height: number;
  source: SignatureSource;
  updatedAt: string;
};

// Convex wiring for the signed-in user's drawn or uploaded email signature (same upload flow as attachments).
export function useEmailSignature() {
  const convex = useConvex();
  const signature = useQuery(api.emailSignatures.getMySignature, {});
  const generateUploadUrl = useMutation(api.emailSignatures.generateSignatureUploadUrl);
  const saveMySignature = useMutation(api.emailSignatures.saveMySignature);
  const setSignatureEnabled = useMutation(api.emailSignatures.setSignatureEnabled);
  const removeMySignature = useMutation(api.emailSignatures.removeMySignature);

  async function saveSignature({ blob, width, height }: ExportedSignature, source: SignatureSource = "drawn") {
    const maxBytes = maxSignatureBytes(source);
    if (blob.size > maxBytes) {
      throw new Error(
        source === "uploaded"
          ? `The image is too detailed (${Math.round(blob.size / 1024)} KB after resizing). Use a simpler image under ${maxBytes / 1024} KB.`
          : `The signature is too large. Keep it under ${maxBytes / 1024} KB.`,
      );
    }
    const dimensionError = validateSignatureDimensions(width, height, source);
    if (dimensionError) throw new Error(dimensionError);
    const uploadUrl = await generateUploadUrl({});
    const response = await fetch(normalizeConvexStorageUrl(uploadUrl, convex.url), {
      method: "POST",
      headers: { "Content-Type": SIGNATURE_CONTENT_TYPE },
      body: blob,
    });
    if (!response.ok) throw new Error("The signature upload failed. Try again.");
    const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
    return saveMySignature({ storageId, width, height, ...(source === "uploaded" ? { source } : {}) });
  }

  return {
    isLoading: signature === undefined,
    signature: signature
      ? { ...signature, url: normalizeConvexStorageUrl(signature.url, convex.url) }
      : null,
    saveSignature,
    setEnabled: (enabled: boolean) => setSignatureEnabled({ enabled }),
    removeSignature: () => removeMySignature({}),
  };
}
