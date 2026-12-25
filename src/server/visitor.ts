/**
 * The name of whoever sent a request. Tailscale adds it, and removes any that a visitor made up:
 * https://tailscale.com/kb/1312/serve#identity-headers
 */
export function visitorName(headers: Headers): string | undefined {
  const name = headers.get("tailscale-user-name")?.trim();
  return name ? decodeWords(name) : undefined;
}

/** Names with special letters arrive like this: =?utf-8?q?Zo=C3=AB?= */
function decodeWords(text: string): string {
  return text
    .replace(/\?=\s+=\?utf-8\?q\?/gi, "")
    .replace(/=\?utf-8\?q\?(.*?)\?=/gi, (whole, word: string) => {
      const encoded = word
        .replaceAll("%", "%25")
        .replaceAll("_", " ")
        .replace(/=([0-9A-F]{2})/gi, "%$1");
      try {
        return decodeURIComponent(encoded);
      } catch {
        return whole;
      }
    });
}
