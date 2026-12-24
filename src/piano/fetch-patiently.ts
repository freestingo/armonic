type Options = { signal?: AbortSignal; attempts?: number; pause?: number };

/**
 * Fetches a file, and tries again if the connection drops. That happens to every download
 * in progress when a laptop or phone changes networks.
 */
export async function fetchPatiently(
  url: string,
  { signal, attempts = 3, pause = 400 }: Options = {},
): Promise<ArrayBuffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) {
        throw new Error(`${url} answered with status ${response.status}`);
      }
      return await response.arrayBuffer();
    } catch (error) {
      if (attempt === attempts || signal?.aborted) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, pause * attempt));
    }
  }
}
