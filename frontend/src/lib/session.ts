// Session layer — the ONLY place that touches auth state. beginSession() after
// login/signup, endSession() on every sign-out (clears the react-query cache so
// one account's data never leaks into the next login on this browser).
import { useQuery } from "@tanstack/react-query";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import type { LoginRequest, RegisterRequest, Role, UserPublic } from "@/lib/types";

export const ME_KEY = ["me"] as const;

async function fetchMe(): Promise<UserPublic | null> {
  try {
    return await apiGet<UserPublic>("/auth/me");
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export function useMe() {
  return useQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 60_000, retry: false });
}

/** Swap the cached identity after login/signup and drop any stale per-user cache. */
export async function beginSession(user: UserPublic): Promise<void> {
  queryClient.clear();
  queryClient.setQueryData(ME_KEY, user);
}

export async function login(payload: LoginRequest): Promise<UserPublic> {
  const user = await apiPost<UserPublic>("/auth/login", payload);
  await beginSession(user);
  return user;
}

export async function register(payload: RegisterRequest): Promise<UserPublic> {
  const user = await apiPost<UserPublic>("/auth/register", payload);
  await beginSession(user);
  return user;
}

/** Sign out server-side (clears the httpOnly cookie) and wipe the client cache. */
export async function endSession(): Promise<void> {
  try {
    await apiPost("/auth/logout");
  } finally {
    queryClient.clear();
  }
}

export function homeFor(role: Role | string): string {
  return role === "doctor" ? "/doctor" : "/patient";
}
