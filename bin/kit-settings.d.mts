// The part of kit-settings.mjs that bin/sync.ts calls, typed for its --strict check. Not copied into any repo.
export function completeKitSettings(
    root: string,
    options?: { check?: boolean },
):
    | { ok: true; changed: boolean; renamed: [string, string][]; removed: string[]; added: string[] }
    | { ok: false; error: string; skipped?: true };
