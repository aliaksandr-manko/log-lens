export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const base = import.meta.env.VITE_API_URL ?? '';
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError(0, 'Can’t reach the API. If you are on the Vite dev server, the API should be on port 3001.');
  }

  if (!response.ok) {
    let message = response.statusText || 'Request failed.';
    try {
      const body = await response.json() as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // The body was not JSON. The status text is enough.
    }
    throw new ApiError(response.status, message);
  }

  return response.json() as Promise<T>;
}

export function queryString(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function utcInputToIso(value: string): string | undefined {
  if (!value) return undefined;
  return value.length === 16 ? `${value}:00.000Z` : `${value}Z`;
}
