// Bots by name, live or frozen at a git tag.
//
//   planner              the bot as it is in this checkout
//   planner@claude-v5    the bot called planner exactly as it was at tag
//                        claude-v5: its own code, helpers and all
//
// A tagged version is exported once from git into .league/<tag>/ (git
// ignored) and imported from there, so a frozen bot never drifts when shared
// code changes later. The game itself always runs on this checkout's engine;
// the bot only reads the view and returns one of the legal actions.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BotFactory } from '../bots/index.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const CACHE = join(ROOT, '.league');
/** Where each layout of the repo kept its bot registry, newest first. */
const REGISTRIES = ['src/bots/index.ts', 'src/bot/index.ts'];

export interface Spec {
  name: string;
  tag: string | null;
}

export function parseSpec(spec: string): Spec {
  const [name, tag, extra] = spec.split('@');
  if (!name || extra !== undefined || !/^[\w-]+$/.test(name) || (tag !== undefined && !/^[\w.-]+$/.test(tag))) throw new Error(`Bad bot spec ${spec}: use name or name@tag`);
  return { name, tag: tag ?? null };
}

/** Export the tagged tree if it is not cached yet. Run in the main thread before starting workers. */
export function prepare(specs: readonly string[]): void {
  for (const s of specs) {
    const { tag } = parseSpec(s);
    if (!tag) continue;
    const dir = join(CACHE, tag);
    if (existsSync(dir)) continue;
    const tar = spawnSync('git', ['archive', '--format=tar', tag, 'src', 'package.json'], { cwd: ROOT, maxBuffer: 1 << 30 });
    if (tar.status !== 0) throw new Error(`No such tag ${tag}: ${tar.stderr.toString().trim()}`);
    const tmp = `${dir}.tmp`;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    // Unpack from inside the folder: no drive-letter path for tar to misread.
    const x = spawnSync('tar', ['-x', '-f', '-'], { cwd: tmp, input: tar.stdout });
    if (x.status !== 0) throw new Error(`Could not unpack tag ${tag}: ${x.stderr.toString().trim()}`);
    renameSync(tmp, dir);
  }
}

const loaded = new Map<string, BotFactory>();

/** The bot factory for a spec. Tagged specs must have been prepared. */
export async function load(spec: string): Promise<BotFactory> {
  const hit = loaded.get(spec);
  if (hit) return hit;
  const { name, tag } = parseSpec(spec);
  const base = tag ? join(CACHE, tag) : ROOT;
  const registry = REGISTRIES.map((r) => join(base, r)).find((p) => existsSync(p));
  if (!registry) throw new Error(`No bot registry found for ${spec}${tag ? ' (run prepare first)' : ''}`);
  const { BOTS } = (await import(pathToFileURL(registry).href)) as { BOTS: Record<string, BotFactory> };
  const f = BOTS[name];
  if (!f) throw new Error(`No bot ${name}${tag ? ` at ${tag}` : ''}. Available: ${Object.keys(BOTS).join(', ')}`);
  loaded.set(spec, f);
  return f;
}
