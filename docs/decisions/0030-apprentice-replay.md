# 0030. Read-only rewind in Apprentice

Wayne missed the beginning of a long scoring pass. Ten actions did not
cover the approach. Let him jump to the start of GPT's latest turn, tap
any match log entry or use the arrow keys. Left and right step through
actions. Up and down navigate between turn starts.

Keep a separate display index over the existing match history. Manual
steps pause playback, including the bot, even at the last frame. Back
to live or Escape returns to the original decision. Rewinding never
truncates a replay, replays an input, or changes an undo checkpoint.
This only affects the separate Apprentice build.
