# AI design

Goal: average club-player strength, played in a human shape. Two layers.

## Core: plays well, in a human shape

The core produces a **ranked list of candidate plans** for the whole turn.

- **Heat maps:** tackle zones, threat range (who can reach where this turn
  and next), safe squares, pass lanes.
- **Probability helpers:** chance of each roll succeeding given modifiers and
  skills; chance of a whole action sequence succeeding, including rerolls.
- **Pathfinding with odds:** cheapest path by risk, not distance, accounting
  for dodges and going for it.
- **Intention vocabulary:** named, reusable goals a human would recognise:
  cage up, blitz the carrier, screen, stall, foul, surf, cage break, score.
- **Orchestrator:** commits to an intention for several turns instead of
  re-deciding from scratch each turn. Changes plan only when the situation
  changes enough (this is a big part of looking human).
- **Turn planner:** orders actions safest first (the classic "risk ordering"
  habit), computes expected value over dice outcomes, and checks what the
  opponent can punish next turn before committing.

One planner owns the whole turn. No per-player AIs.

**Fair play:** the bot only ever sees `botView(state)`, which hides the dice
(decision 0012). Lookahead uses odds or the bot's own dice, never the game's.

## Style layer (Phase 7)

Picks from the core's candidates rather than always taking the top one.

- **Difficulty temperature:** softmax over candidate scores.
- **Human-shaped mistakes:** forgetting a reroll was used, mis-ordering a
  risky action first, overlooking a far-away threat. Mistakes a person makes,
  not random noise.
- **Personalities:** risk appetite, violence, patience.
- **Pacing:** think time that scales with how hard the decision is.

## Evaluation and tuning

- Baselines (Phase 2): random bot, greedy bot.
- Node tournament harness plays thousands of games headless.
- Phase 6: evolutionary tuner over evaluation weights via self-play.

## Prior art

- Justesen et al., "Blood Bowl: A New Board Game Challenge and Competition
  for AI" (CoG 2019); the botbowl framework and tutorials.
- Justesen et al., "Playing Multi-Action Adversarial Games: Online
  Evolutionary Planning versus Tree Search" (2017).
- Pezzotti, "MimicBot" (2021).
- Jervis Fantasy Football (cmelchior.github.io/jervis-ffb).
- Maia chess (human-like play by rating band), for the style layer.
