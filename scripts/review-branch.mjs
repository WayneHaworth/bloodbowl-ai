#!/usr/bin/env node
// The overseer's checklist for merging an AI's branch into main (decision
// 0015). Mechanical checks only; what needs judgement is listed, not
// decided.
//
//   node scripts/review-branch.mjs gpt/v5        review one branch
//   node scripts/review-branch.mjs --all         every claude/, gpt/, grok/ and
//                                                gemini/ branch ahead of main
//
// For each branch:
//   1. Ownership: files changed since it left main. Its own folder
//      (src/bots/<ai>/), its own baselines (eval/<ai>-*.json) and
//      LEADERBOARD.md are fine. Another AI's folder fails. Anything else is
//      a shared change: it needs a new docs/decisions/ note in the branch
//      and the overseer's judgement.
//   2. It merges into main without conflicts.
//   3. The merged result typechecks, passes every test and the rulebook
//      guard, and has no em or en dashes in changed text or commit messages.
//   4. If the engine or kit changed: the rules fingerprint of the merged
//      result must equal main's, or the change is a rule change and needs
//      judgement.
// A league change (src/league/league.ts) also needs the overseer to rerun
// the gate for the new champion before merging.

import { execSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const AIS = ['claude', 'gpt', 'gemini', 'grok'];
const git = (args, cwd = ROOT) => execSync(`git ${args}`, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
const run = (cmd, cwd) => spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', maxBuffer: 1 << 28 });
const DASHES = /[\u2013\u2014]/;

function branches() {
  const arg = process.argv[2];
  if (arg && arg !== '--all') return [arg];
  return git('branch --format=%(refname:short)')
    .split('\n')
    .filter((b) => AIS.some((ai) => b.startsWith(`${ai}/`)) && git(`rev-list --count main..${b}`) !== '0');
}

function review(branch) {
  const owner = branch.split('/')[0];
  const out = { branch, fail: [], judge: [], ok: [] };
  if (!AIS.includes(owner)) {
    out.fail.push(`branch name must start with claude/, gpt/, gemini/ or grok/`);
    return out;
  }
  const base = git(`merge-base main ${branch}`);
  const changed = git(`diff --name-only ${base} ${branch}`).split('\n').filter(Boolean);
  const commits = git(`log --format=%B ${base}..${branch}`);

  // 1. Ownership.
  const shared = [];
  for (const f of changed) {
    if (f.startsWith(`src/bots/${owner}/`) || f === 'LEADERBOARD.md' || (f.startsWith(`eval/${owner}-`) && f.endsWith('.json'))) continue;
    const other = AIS.find((ai) => ai !== owner && (f.startsWith(`src/bots/${ai}/`) || f.startsWith(`eval/${ai}-`)));
    if (other) out.fail.push(`touches ${other}'s area: ${f}`);
    else shared.push(f);
  }
  const decisions = git(`diff --name-only --diff-filter=A ${base} ${branch} -- docs/decisions`).split('\n').filter(Boolean);
  if (shared.length) {
    if (!decisions.length) out.fail.push(`shared change without a docs/decisions/ note: ${shared.join(', ')}`);
    else out.judge.push(`shared change (${decisions.join(', ')}): ${shared.join(', ')}`);
  } else if (!out.fail.length) out.ok.push(`only its own area (${changed.length} files)`);
  if (changed.includes('src/league/league.ts')) out.judge.push('league change: rerun the gate for the new champion before merging');

  // 2. Merges cleanly?
  const mt = spawnSync('git', ['merge-tree', '--write-tree', 'main', branch], { cwd: ROOT, encoding: 'utf8' });
  if (mt.status !== 0) {
    out.fail.push(`conflicts with main: rebase the branch on main first`);
    return out;
  }
  out.ok.push('merges cleanly');

  // 3. Checks on the merged result, in a scratch worktree inside the repo
  // (so node_modules is found by walking up).
  const dir = join(ROOT, '.review', branch.replace(/[^\w-]/g, '_'));
  rmSync(dir, { recursive: true, force: true });
  spawnSync('git', ['worktree', 'prune'], { cwd: ROOT });
  git(`worktree add --detach "${dir}" main`);
  // The overseer's own fingerprint script, run against a tree: a branch
  // cannot change the check it is judged by.
  const fp = () => run(`node --disable-warning=ExperimentalWarning "${join(ROOT, 'scripts/fingerprint.ts')}" "${dir}"`, ROOT).stdout.trim();
  const sharedGame = changed.some((f) => f.startsWith('src/engine/') || f.startsWith('src/bots/kit/'));
  try {
    const before = sharedGame ? fp() : '';
    git(`merge --no-ff --no-edit ${branch}`, dir);
    for (const [name, cmd] of [
      ['typecheck', 'npm run typecheck'],
      ['tests', 'npx vitest run'],
      ['rulebook guard', 'node scripts/guard-rulebook.mjs --all'],
    ]) {
      const r = run(cmd, dir);
      if (r.status === 0) out.ok.push(name);
      else out.fail.push(`${name} failed:\n${(r.stdout + r.stderr).split('\n').filter((l) => /error|fail|×|✗/i.test(l)).slice(0, 12).join('\n')}`);
    }
    const dashed = changed.filter((f) => existsSync(join(dir, f)) && /\.(ts|mjs|md|json|css|html)$/.test(f) && DASHES.test(readFileSync(join(dir, f), 'utf8')));
    if (dashed.length) out.fail.push(`em or en dashes in: ${dashed.join(', ')}`);
    else if (DASHES.test(commits)) out.fail.push('em or en dashes in commit messages');
    else out.ok.push('no dashes');

    // 4. Rules fingerprint, if shared game code changed.
    if (sharedGame) {
      const after = fp();
      if (before && before === after) out.ok.push('rules fingerprint unchanged');
      else out.judge.push(`rules fingerprint changed (${before} -> ${after}): a rule change, not a refactor`);
    }
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: ROOT });
  }
  return out;
}

let anyFail = false;
const list = branches();
if (!list.length) console.log('No AI branches ahead of main.');
for (const b of list) {
  const r = review(b);
  const verdict = r.fail.length ? 'FAIL' : r.judge.length ? 'NEEDS JUDGEMENT' : 'READY';
  anyFail ||= r.fail.length > 0;
  console.log(`\n== ${b}: ${verdict}`);
  for (const x of r.ok) console.log(`  ok    ${x}`);
  for (const x of r.judge) console.log(`  judge ${x}`);
  for (const x of r.fail) console.log(`  FAIL  ${x}`);
}
process.exitCode = anyFail ? 1 : 0;
