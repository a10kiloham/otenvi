/**
 * When the app looks for a newer version of itself (pure).
 *
 * A newer version is published to Expo and fetched by the app. Left to itself the app only looks when
 * it is started from nothing, and then uses what it fetched on the start after that; iOS keeps the app
 * alive for days, so a published fix could sit unused. The app therefore also looks each time it comes
 * back to the front (`hooks/useAppUpdate.ts`), and offers to restart once the new version is on the phone.
 */

/** Looking is one small request, but there is no point repeating it within this time. */
export const CHECK_GAP_MS = 2 * 60_000;

/** Whether enough time has passed since the last look (`lastAt` null: never looked). */
export function dueForCheck(now: number, lastAt: number | null, gap = CHECK_GAP_MS): boolean {
  return lastAt === null || now - lastAt >= gap;
}

/** Each downloaded version is offered once: asking again every time the app is opened would nag. */
export function shouldOffer(pending: boolean, updateId: string | null | undefined, offered: string | null): boolean {
  return pending && (updateId ?? 'pending') !== offered;
}
