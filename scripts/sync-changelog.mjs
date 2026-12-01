// Copies the root CHANGELOG.md into the docs directory, so the documentation site has a Changelog page.
//
// Usage: node scripts/sync-changelog.mjs   (run by `pnpm run docs` before TypeDoc)
//
// CHANGELOG.md stays the only file to edit: GitHub and npm show it from the repository root.
// docs/changelog.md is generated and ignored by git.
import { readFileSync, writeFileSync } from 'node:fs';

const source = 'CHANGELOG.md';
const target = 'docs/changelog.md';

const frontmatter = [
  '---',
  'title: Changelog',
  'slug: changelog',
  'group: Guides',
  'order: 99',
  '---',
  ''
].join('\n');

const changelog = readFileSync(source, 'utf8').replace(/\r\n/g, '\n');
writeFileSync(target, `${frontmatter}\n${changelog}`);

console.log(`Synced ${source} to ${target}`);
