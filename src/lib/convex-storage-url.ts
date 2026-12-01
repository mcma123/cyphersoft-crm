/** Match self-hosted storage transport to the active client's HTTPS connection. */
export function normalizeConvexStorageUrl(url: string, deploymentUrl: string): string;
export function normalizeConvexStorageUrl(url: string | null, deploymentUrl: string): string | null;
export function normalizeConvexStorageUrl(
  url: string | null | undefined,
  deploymentUrl: string,
): string | null | undefined;
export function normalizeConvexStorageUrl(
  url: string | null | undefined,
  deploymentUrl: string,
): string | null | undefined {
  if (!url) return url;
  try {
    const storage = new URL(url);
    const deployment = new URL(deploymentUrl);
    if (
      storage.protocol === "http:" &&
      deployment.protocol === "https:" &&
      storage.host === deployment.host
    ) {
      // Replace only the scheme: signed paths and query strings must stay byte-for-byte intact.
      return url.replace(/^http:/i, "https:");
    }
  } catch {
    // Leave malformed URLs to the caller's existing upload/download error handling.
  }
  return url;
}
