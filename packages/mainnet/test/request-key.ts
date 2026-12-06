/** Stable key for a recorded request: GET -> URL; JSON-RPC POST -> method + params. */
export function requestKey(url: string, body?: string): string {
  const cleanUrl = url.replace(/([?&])apikey=[^&]+&?/, '$1').replace(/[?&]$/, '');
  if (!body) return `GET ${cleanUrl}`;
  try {
    const { method, params } = JSON.parse(body) as { method: string; params: unknown };
    return `RPC ${method} ${JSON.stringify(params)}`;
  } catch {
    return `POST ${cleanUrl} ${body}`;
  }
}
