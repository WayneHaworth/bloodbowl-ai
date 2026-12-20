# 0021. Coach the position in the viewer

Proposed on gpt/tabletop. Wayne wants to learn while playing and to discuss
a position in chat without having to transcribe every square.

A local guide refreshes on position changes. It uses the GPT v6 planner
on the public bot view and legal choices. Tutor hides the answer until
asked. A shared drawing model projects advice and manual marks onto either
pitch. Minimise to play with the marks, which expire on the next decision.

Position & chat shows a limited text snapshot. A person or an assistant
with browser access can read it and return a diagram bound to its revision.
The viewer accepts only the drawing vocabulary, never moves, scripts or a
reply from another position. There is no background network service, chat
credential, polling timer or unattended Codex session.

This proposes viewer behaviour only. No league or engine changes. The
branch includes gpt-v6 for its planner. Review the league proposal separately
on gpt/v6. Tests cover the diagram boundary and guidance.
