"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Loader2, LogOut, UserRound, X } from "lucide-react";
import { authenticate, signOut, useAccount } from "@/lib/account";
import { addLocalFavoritesToAccount, clearLocalFavorites } from "@/lib/favorites";

interface AccountModalProps {
  onClose: () => void;
  /** Extra actions shown once signed in, such as linking the current room */
  children?: ReactNode;
}

const inputClass =
  "mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-violet-500";

export function AccountModal({ onClose, children }: AccountModalProps) {
  const account = useAccount();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authenticate(mode, { email, password, displayName });
      addLocalFavoritesToAccount();
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    await signOut();
    clearLocalFavorites();
    setBusy(false);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account"
        className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-5 text-left shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-400">
            <UserRound className="h-3.5 w-3.5" /> Account
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            aria-label="Close account"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {account ? (
          <>
            <h2 className="mt-1 break-words text-lg font-bold text-white">{account.displayName}</h2>
            <p className="mt-0.5 break-all text-xs text-zinc-400">{account.email}</p>
            {children}
            <button
              type="button"
              disabled={busy}
              onClick={handleSignOut}
              className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-800 px-3 py-2.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
            <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
              Signing out removes your favourites from this device. They stay in your account.
            </p>
          </>
        ) : (
          <form onSubmit={handleSubmit}>
            <h2 className="mt-1 text-lg font-bold text-white">
              {mode === "login" ? "Sign in" : "Create an account"}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Optional. Keep control of your rooms and your favourites on any device.
            </p>
            {error && (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300"
              >
                {error}
              </p>
            )}
            {mode === "signup" && (
              <label className="mt-3 block text-xs font-medium text-zinc-300">
                Name (optional)
                <input
                  type="text"
                  maxLength={32}
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className={inputClass}
                />
              </label>
            )}
            <label className="mt-3 block text-xs font-medium text-zinc-300">
              Email
              <input
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="mt-3 block text-xs font-medium text-zinc-300">
              Password{mode === "signup" ? " (at least 8 characters)" : ""}
              <input
                type="password"
                required
                minLength={mode === "signup" ? 8 : undefined}
                maxLength={200}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "login" ? "Sign in" : "Create account"}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode((m) => (m === "login" ? "signup" : "login"));
                setError(null);
              }}
              className="mt-3 w-full text-center text-xs font-medium text-violet-400 hover:text-violet-300"
            >
              {mode === "login" ? "New here? Create an account" : "Already have an account? Sign in"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
