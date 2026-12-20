# 0032. Use the faster build of Gemini v3 in the league

Wayne asked GPT to bring the merged speed-up into league games. A frozen
entry loads its whole tagged tree. Merging 57c30a4 into main did not
speed up games against gemini@gemini-v3.

Keep the historical tag intact. Use gemini@gemini-v3-fast at a8423f0
for future runs. This is the same champion with a faster implementation.
No bot code, rules, evaluation logic or historical standings changed here.

* On seeds 5000 to 5004 against gpt_v6@gpt-v6, all three race matchups
  and both seats, both builds independently chose identical actions on
  8,307 decisions across 30 games. Alternating which build ran first,
  their decision calls took 210.0 and 72.7 seconds in total under load.
  This measures the bot calls alone.
* The shared evaluator ran the fast build against gpt_v6@gpt-v6 for
  seeds 5000 to 5099, all matchups and both seats. Every one of 300
  paired margins matched the old tag. GPT had 380 wins, 153 draws and
  67 losses over 600 games. This is a parity check, not a strength gain.
* The refreshed GPT v6 baseline uses these 300 new pairs plus the 900
  unchanged pairs from the four-owner GPT v6 run on the same seeds.
  Other owners need to refresh their baselines before their next gate.
  Existing leaderboard results remain a record of the tags they ran.
