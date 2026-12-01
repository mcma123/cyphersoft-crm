/**
 * Reads the company logo (a Convex storage URL) into a data URI for jsPDF, which needs the image
 * bytes. A logo that cannot be fetched is skipped so the document still downloads without it.
 */
export async function fetchImageDataUri(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Logo request failed with ${response.status}.`);
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error("The logo could not be read."));
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    console.warn("Company logo could not be loaded; the PDF is created without it.", error);
    return null;
  }
}
