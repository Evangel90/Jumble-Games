/**
 * The online move clock. Every round gives 30 s on screen; at zero this browser sends your move
 * (your highlighted choice, or a random one), so the round never waits on a present player.
 *
 * The contract's own window is longer: it opens while the last reveal is still playing, and it is only
 * a safety net for a player whose browser is gone (after it, anyone may call `advance`).
 */
export const CHOOSE_S = 30
/** A move must be sent this long before the contract's deadline to be sure of landing in time. */
const SEND_MARGIN_S = 20
/** Seconds on the clock for a round whose contract deadline is `deadline` (unix seconds). */
export const onlineClock = (deadline: number) => Math.max(3, Math.min(CHOOSE_S, deadline - Date.now() / 1000 - SEND_MARGIN_S))
/** Can a move sent now still land before the contract's deadline? (One Sepolia block is 12 s.) */
export const canStillSend = (deadline: number) => deadline - Date.now() / 1000 > 14

/** What a player reads when the clock beat them: never the contract's own error. */
export const TIME_UP = "Time's up. Your move reached the chain too late, so one was drawn for you."
/**
 * The clock ran out before you locked in. `kept`: what you had selected was sealed as it stood.
 * `picked`: you hadn't chosen (or not everything), so the rest was chosen for you.
 */
export type TimedOut = false | 'kept' | 'picked'
/** What the screen says about it. */
export const timeUpText = (t: TimedOut) =>
  t === 'kept' ? 'Your selection was sealed, just as you left it.' : 'You had not chosen, so a move was picked for you.'
/** Did this move fail only because it arrived after the round closed? */
export const isLate = (e: unknown) =>
  /NotPlaying|PlayingClosed|NotPicking|PickingClosed/.test(String((e as { reason?: string })?.reason ?? '') + String((e as Error)?.message ?? ''))
