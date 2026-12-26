import {
  clearStoredTokens,
  getAccessToken,
  getRefreshToken,
  setStoredTokens,
} from "./storage";
import {
  AuthApiError,
  type AuthUser,
  type LoginPayload,
  type RegisterPayload,
  type TokenResponse,
} from "./types";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

const AUTH_PREFIX = `${API_BASE_URL}/api/v1/auth`;

let refreshInFlight: Promise<TokenResponse | null> | null = null;

/**
 * Parse FastAPI error payloads and format HTTP 429 responses cleanly using
 * the exposed ``Retry-After`` header when available.
 */
export async function parseApiErrorMessage(response: Response): Promise<string> {
  if (response.status === 429) {
    const retryAfterRaw = response.headers.get("Retry-After")?.trim();
    const retrySeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : NaN;
    if (Number.isFinite(retrySeconds) && retrySeconds > 0) {
      return `Too many requests — please wait ${retrySeconds}s and try again.`;
    }
    try {
      const body = (await response.json()) as { detail?: string };
      if (typeof body.detail === "string" && body.detail.trim()) {
        return body.detail;
      }
    } catch {
      // Fall through to generic 429 message.
    }
    return "Too many requests — please wait a moment and try again.";
  }

  try {
    const body = (await response.json()) as {
      detail?: string | Array<{ msg?: string }>;
    };
    if (typeof body.detail === "string" && body.detail.trim()) {
      return body.detail;
    }
    if (Array.isArray(body.detail) && body.detail.length > 0) {
      const first = body.detail[0]?.msg;
      if (first) return first;
    }
  } catch {
    // Fallback below when body isn't JSON.
  }
  return `Request failed with status ${response.status}.`;
}

async function postJson<T>(url: string, payload: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new AuthApiError(await parseApiErrorMessage(response), response.status);
  }
  return (await response.json()) as T;
}

export async function registerUser(
  payload: RegisterPayload
): Promise<TokenResponse> {
  const data = await postJson<TokenResponse>(`${AUTH_PREFIX}/register`, payload);
  setStoredTokens(data.access_token, data.refresh_token);
  return data;
}

export async function loginUser(payload: LoginPayload): Promise<TokenResponse> {
  const data = await postJson<TokenResponse>(`${AUTH_PREFIX}/login`, payload);
  setStoredTokens(data.access_token, data.refresh_token);
  return data;
}

export async function signInWithGoogle(idToken: string): Promise<TokenResponse> {
  const data = await postJson<TokenResponse>(`${AUTH_PREFIX}/google`, {
    id_token: idToken,
  });
  setStoredTokens(data.access_token, data.refresh_token);
  return data;
}

export async function refreshTokens(): Promise<TokenResponse | null> {
  if (!refreshInFlight) {
    const refreshToken = getRefreshToken();
    if (!refreshToken) return null;

    refreshInFlight = (async () => {
      try {
        const response = await fetch(`${AUTH_PREFIX}/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        if (!response.ok) {
          clearStoredTokens();
          return null;
        }
        const data = (await response.json()) as TokenResponse;
        setStoredTokens(data.access_token, data.refresh_token);
        return data;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }

  return refreshInFlight;
}

export async function authorizedFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const execute = (token: string | null) => {
    const headers = new Headers(init.headers);
    if (init.body instanceof FormData) {
      // Let the browser set multipart/form-data with its generated boundary.
      headers.delete("Content-Type");
    }
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return fetch(input, { ...init, headers });
  };

  const initialToken = getAccessToken();
  let response = await execute(initialToken);
  if (response.status !== 401) {
    return response;
  }

  // If another concurrent request already rotated tokens while this request was
  // in flight, retry with the newer access token instead of refreshing again.
  const latestToken = getAccessToken();
  if (latestToken && latestToken !== initialToken) {
    return execute(latestToken);
  }

  // Single-flight refresh lock shared by all simultaneous 401 callers.
  const refreshed = await refreshTokens();
  if (!refreshed) {
    return response;
  }

  response = await execute(refreshed.access_token);
  return response;
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const response = await authorizedFetch(`${AUTH_PREFIX}/me`, {
    method: "GET",
  });
  if (!response.ok) {
    throw new AuthApiError(await parseApiErrorMessage(response), response.status);
  }
  return (await response.json()) as AuthUser;
}

export async function logoutUser(allSessions = false): Promise<void> {
  const refreshToken = getRefreshToken();
  try {
    await fetch(`${AUTH_PREFIX}/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        refresh_token: refreshToken,
        all_sessions: allSessions,
      }),
    });
  } catch {
    // Always clear local session even if the backend is unreachable.
  } finally {
    clearStoredTokens();
  }
}
