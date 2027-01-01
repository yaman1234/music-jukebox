"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { AccountInfo } from "@vibequeue/shared";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";
const TOKEN_KEY = "vq_account_token";

let account: AccountInfo | null = null;
let checked = false;
const listeners = new Set<() => void>();

function setAccount(next: AccountInfo | null): void {
  account = next;
  for (const listener of listeners) listener();
}

export function getAccountToken(): string | null {
  return typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY);
}

export function authHeaders(): Record<string, string> {
  const token = getAccountToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Calls the API as the signed-in user. A rejected session signs this device out. */
export async function accountFetch<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${SERVER_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...authHeaders(),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (res.status === 401 && !path.startsWith("/api/auth/")) {
    localStorage.removeItem(TOKEN_KEY);
    setAccount(null);
  }
  if (!res.ok || !data) throw new Error(data?.error ?? "Could not reach the server. Try again.");
  return data;
}

export async function authenticate(
  mode: "login" | "signup",
  input: { email: string; password: string; displayName?: string }
): Promise<void> {
  const data = await accountFetch<{ account: AccountInfo; token: string }>(
    `/api/auth/${mode}`,
    input
  );
  localStorage.setItem(TOKEN_KEY, data.token);
  checked = true;
  setAccount(data.account);
}

export async function signOut(): Promise<void> {
  try {
    await accountFetch("/api/auth/logout", {});
  } catch {
    // Offline: this device is still signed out below
  }
  localStorage.removeItem(TOKEN_KEY);
  setAccount(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The signed-in account, or null. Restores the saved session on first use. */
export function useAccount(): AccountInfo | null {
  useEffect(() => {
    if (checked || !getAccountToken()) return;
    checked = true;
    accountFetch<{ account: AccountInfo }>("/api/me")
      .then((data) => setAccount(data.account))
      .catch(() => {
        // Server waking up: allow another attempt on the next page
        checked = false;
      });
  }, []);

  return useSyncExternalStore(
    subscribe,
    () => account,
    () => null
  );
}
