#!/usr/bin/env node
// Blocks rulebook material from entering the repo.
//
// Modes:
//   node scripts/guard-rulebook.mjs          check staged changes (pre-commit)
//   node scripts/guard-rulebook.mjs --all    check every tracked file (CI)
//
// Checks:
//   1. Path check: nothing under reference/, no .pdf or .epub files.
//   2. Text check (only when reference/*.txt exists locally): any added line
//      that shares a run of SHINGLE words with the rulebook extract is
//      rejected, so rulebook prose cannot be pasted into tracked files.

import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SHINGLE = 10;
const all = process.argv.includes('--all');
const git = (cmd) => execSync(`git ${cmd}`, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const files = (all ? git('ls-files') : git('diff --cached --name-only --diff-filter=ACMR'))
  .split('\n')
  .map((f) => f.trim())
  .filter(Boolean);

const problems = [];

for (const f of files) {
  const lower = f.toLowerCase();
  if (lower.startsWith('reference/')) problems.push(`${f}: files under reference/ are local only`);
  if (lower.endsWith('.pdf') || lower.endsWith('.epub')) problems.push(`${f}: PDF/EPUB files are not allowed`);
}

const words = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

const refDir = 'reference';
const extracts = existsSync(refDir) ? readdirSync(refDir).filter((n) => n.toLowerCase().endsWith('.txt')) : [];

if (extracts.length > 0) {
  const shingles = new Set();
  for (const name of extracts) {
    const w = words(readFileSync(join(refDir, name), 'utf8'));
    for (let i = 0; i + SHINGLE <= w.length; i++) shingles.add(w.slice(i, i + SHINGLE).join(' '));
  }

  const textFiles = files.filter((f) => !f.toLowerCase().startsWith('reference/') && /\.(md|ts|tsx|js|mjs|json|html|css|txt|yml|yaml)$/i.test(f));
  for (const f of textFiles) {
    const added = all
      ? readFileSync(f, 'utf8')
      : git(`diff --cached -U0 -- "${f}"`)
          .split('\n')
          .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
          .map((l) => l.slice(1))
          .join('\n');
    const w = words(added);
    for (let i = 0; i + SHINGLE <= w.length; i++) {
      const s = w.slice(i, i + SHINGLE).join(' ');
      if (shingles.has(s)) {
        problems.push(`${f}: matches rulebook text ("${s}"). Describe the rule in your own words instead.`);
        break;
      }
    }
  }
} else if (!all) {
  console.log('guard-rulebook: no reference/*.txt extract found, text check skipped (path check still ran).');
}

if (problems.length > 0) {
  console.error('guard-rulebook: blocked\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log(`guard-rulebook: ok (${files.length} file(s) checked)`);
