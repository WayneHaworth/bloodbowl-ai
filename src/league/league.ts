// Who is in the league, and which seeds are for what. Shared by every AI:
// change it only by agreement (see AGENTS.md).

/**
 * The opponents every change is gated against: each AI's current frozen
 * champion, plus a fixed baseline. Update a member when its owner freezes a
 * new champion (a new tag), and record the new baseline in eval/.
 */
export const LEAGUE = ['planner@claude-beam', 'gemini@gemini-v3', 'gpt_v6@gpt-v6', 'kip@grok-v15', 'intent@claude-beam'];

/** Seeds for development and gating. */
export const DEV_SEED = 5000;

/**
 * Seeds for the leaderboard only. Nobody tunes or gates on these, so the
 * leaderboard shows strength that was not fitted to the seeds it is
 * measured on.
 */
export const HOLDOUT_SEED = 900_000;
