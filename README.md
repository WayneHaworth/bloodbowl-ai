# bloodbowl-ai

A Blood Bowl AI that aims to play at the strength of an average club player,
and to play in a way that looks human: committing to plans, taking sensible
risks, and occasionally making the kind of mistake a person would make.

The end goal is a three.js / WebGPU game on top of this engine, for playing
great matches against the AI and against other people.

It is built on its own headless TypeScript rules engine (Second Season rules,
Sevens format first, with an 11s toggle). A browser viewer for playing against
the bot and watching replays is deployed to GitHub Pages on every push to
`main`.

**Status:** see [docs/STATUS.md](docs/STATUS.md).

## Getting started

```powershell
npm install      # also installs the pre-commit guard
npm test         # engine tests
npm run dev      # viewer at http://localhost:5173
```

## Docs

| Doc | What it covers |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Front door for any AI working on the repo |
| [docs/STATUS.md](docs/STATUS.md) | Current phase, done, next, known issues |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Engine, bot and viewer structure |
| [docs/AI.md](docs/AI.md) | How the bot thinks: core planner and style layer |
| [docs/RULES.md](docs/RULES.md) | Rules coverage, in our own words, with page references |
| [docs/decisions/](docs/decisions/) | One short note per decision |

## Disclaimer

This is an unofficial, non-commercial fan project. Blood Bowl is a trademark
of Games Workshop Limited, used here without permission and with no challenge
to its status intended. This project is not affiliated with or endorsed by
Games Workshop. It contains no rulebook text, artwork or logos: rules are
described in our own words, and you need your own copy of the rulebook to
check them. If you are a rights holder with a concern, please open an issue.

## Licence

Code is MIT licensed (see [LICENSE](LICENSE)). The licence covers this
project's own code and documentation only.
