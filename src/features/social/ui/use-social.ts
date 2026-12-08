import { useCallback } from "react";
import { useAction, useConvex, useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { mediaTypeForMime, type SocialMediaItem } from "../../../../convex/social.lib";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { normalizeConvexStorageUrl } from "@/lib/convex-storage-url";

export function socialError(error: unknown, fallback: string) {
  return readableErrorMessage(error, fallback);
}

/** PUT with upload progress (fetch can't report it). Rejects on network/CORS errors. */
function putWithProgress(url: string, file: File, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", file.type);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error(`HTTP ${request.status}`)));
    request.onerror = () => reject(new Error("network"));
    request.send(file);
  });
}

/**
 * Uploads one file for a post: straight from the browser to Zernio's storage; if the browser isn't
 * allowed to (CORS), through Convex instead (up to 100 MB).
 */
export function useSocialMediaUpload() {
  const convex = useConvex();
  const createUpload = useAction(api.socialActions.createMediaUpload);
  const completeUpload = useAction(api.socialActions.completeMediaUpload);
  const relayUpload = useAction(api.socialActions.relayMediaUpload);
  const generateUploadUrl = useMutation(api.social.generateMediaUploadUrl);

  return useCallback(
    async (file: File, onProgress: (fraction: number) => void): Promise<SocialMediaItem> => {
      const type = mediaTypeForMime(file.type);
      if (!type) throw new Error("Use an image, a video or a PDF.");
      const upload = await createUpload({ filename: file.name, contentType: file.type, size: file.size });
      try {
        await putWithProgress(upload.uploadUrl, file, onProgress);
        const done = await completeUpload({ uploadId: upload.uploadId });
        return { url: done.url, type, filename: file.name, size: file.size };
      } catch (error) {
        if (error instanceof Error && error.message !== "network") throw error;
        if (file.size > 100 * 1024 * 1024) {
          throw new Error("Your browser couldn't upload this large file directly. Use a file under 100 MB.");
        }
        const uploadUrl = await generateUploadUrl({});
        const response = await fetch(normalizeConvexStorageUrl(uploadUrl, convex.url), {
          method: "POST",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!response.ok) throw new Error("Upload failed.");
        const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
        onProgress(0.9);
        const relayed = await relayUpload({ storageId, filename: file.name, contentType: file.type });
        return { url: relayed.url, type, filename: file.name, size: file.size };
      }
    },
    [completeUpload, convex.url, createUpload, generateUploadUrl, relayUpload],
  );
}

export function useSocialPostActions() {
  const cancel = useAction(api.socialActions.cancelPost);
  const retry = useAction(api.socialActions.retryPost);
  const refresh = useAction(api.socialActions.refreshPost);
  const duplicate = useMutation(api.social.duplicatePost);
  const remove = useMutation(api.social.deletePost);

  const run = useCallback(async (work: () => Promise<unknown>, success: string, failure: string) => {
    try {
      await work();
      toast.success(success);
      return true;
    } catch (error) {
      toast.error(socialError(error, failure));
      return false;
    }
  }, []);

  return {
    cancel: (postId: Id<"social_posts">) => run(() => cancel({ postId }), "Scheduled post cancelled. It's back in drafts.", "Couldn't cancel the post."),
    retry: (postId: Id<"social_posts">) => run(() => retry({ postId }), "Retrying the failed platforms.", "Couldn't retry the post."),
    refresh: (postId: Id<"social_posts">) => run(() => refresh({ postId }), "Status updated.", "Couldn't refresh the status."),
    duplicate: (postId: Id<"social_posts">) => run(() => duplicate({ postId }), "Copied to a new draft.", "Couldn't copy the post."),
    remove: (postId: Id<"social_posts">) => run(() => remove({ postId }), "Post deleted.", "Couldn't delete the post."),
  };
}
