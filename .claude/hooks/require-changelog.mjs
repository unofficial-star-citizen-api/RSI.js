// Claude Code PreToolUse hook: blocks `gh pr merge` into staging or main when the changelog is not up to date.
//
// Rules, for a pull request whose base is `staging` or `main`:
//   - the pull request must change CHANGELOG.md, unless it has the `skip-changelog` label;
//   - into `main` (a release), the newest CHANGELOG.md section must carry a release date, not `TBD`.
//
// Reads the hook payload on stdin and prints a permission decision. Anything else is allowed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PROTECTED_BRANCHES = ['staging', 'main'];
const SKIP_LABEL = 'skip-changelog';
/** gh pr merge flags that take a value, so their value is not mistaken for the pull request */
const FLAGS_WITH_VALUE = new Set(['--match-head-commit', '--subject', '-t', '--body', '-b', '--body-file', '-F', '--author-email', '-A', '--repo', '-R']);

function decide(permissionDecision, reason)
{
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason: reason 
    }
  }));
  process.exit(0);
}

/** Split a command line into words, keeping quoted strings together */
function tokenize(text)
{
  return [...text.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)].map(match => match[1] ?? match[2] ?? match[3]);
}

function gh(args)
{
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

let payload;
try
{
  payload = JSON.parse(readFileSync(0, 'utf8'));
}
catch
{
  process.exit(0);
}

const command = payload?.tool_input?.command;
if (typeof command !== 'string')
  process.exit(0);

// Every `gh pr merge` in the command, up to the next shell separator
const merges = [...command.matchAll(/\bgh\s+pr\s+merge\b([^;&|\n]*)/g)];
if (!merges.length)
  process.exit(0);

for (const [, rest] of merges)
{
  const words = tokenize(rest);
  let target;
  let repo;
  for (let i = 0; i < words.length; i++)
  {
    const word = words[i];
    if (word === '--repo' || word === '-R')
      repo = words[i + 1];
    if (FLAGS_WITH_VALUE.has(word))
    {
      i++;
      continue;
    }
    if (word.startsWith('--repo=') || word.startsWith('-R='))
      repo = word.slice(word.indexOf('=') + 1);
    if (!word.startsWith('-') && target === undefined)
      target = word;
  }

  const repoArgs = repo ? ['--repo', repo] : [];
  let pr;
  try
  {
    pr = JSON.parse(gh(['pr', 'view', ...(target ? [target] : []), ...repoArgs, '--json', 'number,baseRefName,headRefOid,files,labels']));
  }
  catch (error)
  {
    decide('ask', `Could not check the changelog of the pull request to merge (gh pr view failed: ${String(error.stderr || error.message).trim()}). Confirm CHANGELOG.md is up to date before merging.`);
  }

  if (!PROTECTED_BRANCHES.includes(pr.baseRefName))
    continue;

  if (pr.labels?.some(label => label.name === SKIP_LABEL))
    continue;

  const changesChangelog = (pr.files ?? []).some(file => file.path === 'CHANGELOG.md');
  if (!changesChangelog)
    decide('deny', `PR #${pr.number} merges into ${pr.baseRefName} but does not change CHANGELOG.md. Add an entry under the unreleased section (Keep a Changelog format) and push it, or add the "${SKIP_LABEL}" label if the change does not affect users.`);

  if (pr.baseRefName === 'main')
  {
    let changelog;
    try
    {
      changelog = gh(['api', '-H', 'Accept: application/vnd.github.raw', `repos/${repo ?? '{owner}/{repo}'}/contents/CHANGELOG.md?ref=${pr.headRefOid}`]);
    }
    catch (error)
    {
      decide('ask', `Could not read CHANGELOG.md of PR #${pr.number} (${String(error.stderr || error.message).trim()}). Check that the release section has a date before merging into main.`);
    }

    const heading = changelog.match(/^## \[([^\]]+)\](.*)$/m);
    if (!heading)
      decide('deny', `CHANGELOG.md of PR #${pr.number} has no "## [version] - date" section. Add the release section before merging into main.`);

    const [, version, suffix] = heading;
    if (/unreleased/i.test(version) || !/\d{4}-\d{2}-\d{2}/.test(suffix))
      decide('deny', `PR #${pr.number} releases to main, but the newest CHANGELOG.md section "## [${version}]${suffix}" has no release date. Replace it with "## [${version}] - YYYY-MM-DD" (today) and push before merging.`);
  }
}

process.exit(0);
