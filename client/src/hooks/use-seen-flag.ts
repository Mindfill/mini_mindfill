import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";

/**
 * Has this user already seen a one-time moment (a spotlight tour, a nudge)?
 *
 * Account-wide via `user_seen_flags` (docs/migrations/2026-12-05_user_seen_flags.sql,
 * RLS: own rows only), with localStorage in front of it so a repeat visit on
 * the same browser costs no request. If the table isn't there yet (migration
 * not run) or the read fails, it falls back to localStorage alone: worst case
 * a tour shows once more on a new device, never on every visit.
 *
 * `seen` is null while it's being checked: show nothing until it's false.
 * Flag names: short machine names only (see the migration's CHECK).
 */
export function useSeenFlag(flag: string | null): { seen: boolean | null; markSeen: () => void } {
    const { user } = useAuth();
    const userId = user?.id ?? null;
    const [seen, setSeen] = useState<boolean | null>(null);
    const key = userId && flag ? `techcess:seen:v1:${userId}:${flag}` : null;

    useEffect(() => {
        setSeen(null);
        if (!key || !userId || !flag) return;
        try {
            if (localStorage.getItem(key)) {
                setSeen(true);
                return;
            }
        } catch {
            // No storage at all: treat as seen rather than risk showing it on every visit.
            setSeen(true);
            return;
        }
        let cancelled = false;
        supabase
            .from("user_seen_flags")
            .select("flag")
            .eq("user_id", userId)
            .eq("flag", flag)
            .maybeSingle()
            .then(({ data, error }) => {
                if (cancelled) return;
                if (!error && data) {
                    try {
                        localStorage.setItem(key, "1");
                    } catch {
                        /* ignore */
                    }
                    setSeen(true);
                } else {
                    setSeen(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [key, userId, flag]);

    const markSeen = useCallback(() => {
        setSeen(true);
        if (!key || !userId || !flag) return;
        try {
            localStorage.setItem(key, "1");
        } catch {
            /* ignore */
        }
        // Best effort. ignoreDuplicates = ON CONFLICT DO NOTHING, so no UPDATE
        // policy is needed and a second device marking it again is harmless.
        supabase
            .from("user_seen_flags")
            .upsert({ user_id: userId, flag }, { onConflict: "user_id,flag", ignoreDuplicates: true })
            .then(({ error }) => {
                if (error) console.warn("[seen-flag] not saved to account:", error.message);
            });
    }, [key, userId, flag]);

    return { seen, markSeen };
}
