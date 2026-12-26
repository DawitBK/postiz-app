// The dependency gate: fails on every high or critical advisory in anything that ships, except the ones named in
// audit-exceptions.json. An exception covers one advisory in one package at one version, up to and including its
// review date (UTC); from the next day the finding fails again. Anything this script cannot read fails the check.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BLOCKING = ['high', 'critical'];
const FIELDS = ['id', 'package', 'version', 'reason', 'reviewBy'];

export function judge(report, exceptions, today) {
  if (report?.error || !report?.advisories || !report?.metadata?.vulnerabilities) {
    throw new Error(`the audit gave no usable report: ${JSON.stringify(report?.error ?? report).slice(0, 300)}`);
  }
  for (const entry of exceptions) {
    const missing = FIELDS.filter((field) => typeof entry[field] !== 'string' || !entry[field].trim());
    if (missing.length || !/^\d{4}-\d{2}-\d{2}$/.test(entry.reviewBy)) {
      throw new Error(`bad exception (needs ${FIELDS.join(', ')}, date as YYYY-MM-DD): ${JSON.stringify(entry)}`);
    }
  }

  const failed = [];
  const accepted = [];
  const found = Object.values(report.advisories).filter((a) => BLOCKING.includes(a.severity));
  for (const advisory of found) {
    const id = advisory.github_advisory_id;
    const versions = [...new Set((advisory.findings ?? []).map((f) => f.version))];
    for (const version of versions.length ? versions : ['unknown']) {
      const name = `${advisory.severity} ${advisory.module_name}@${version} ${id}`;
      const entry = exceptions.find((e) => e.id === id && e.package === advisory.module_name && e.version === version);
      if (!entry) failed.push(name);
      else if (today > entry.reviewBy) failed.push(`${name} (exception ran out after ${entry.reviewBy})`);
      else accepted.push(`${name} (accepted until ${entry.reviewBy})`);
    }
  }

  // the totals must not say there is more than the list shows
  const counted = BLOCKING.reduce((sum, level) => sum + (report.metadata.vulnerabilities[level] ?? 0), 0);
  if (counted > 0 && found.length === 0) {
    failed.push(`${counted} high or critical finding(s) counted but not listed`);
  }
  return { failed, accepted };
}

function run() {
  const audit = spawnSync('pnpm', ['audit', '--prod', '--json'], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    shell: process.platform === 'win32',
    windowsHide: true,
  });
  // pnpm exits 1 both for findings and for errors; the report itself tells them apart
  if (audit.error || ![0, 1].includes(audit.status)) {
    throw new Error(`pnpm audit did not run: ${audit.error?.message ?? audit.stderr}`);
  }
  const exceptions = JSON.parse(readFileSync(new URL('./audit-exceptions.json', import.meta.url), 'utf8'));
  const { failed, accepted } = judge(JSON.parse(audit.stdout), exceptions, new Date().toISOString().slice(0, 10));

  for (const line of accepted) console.log(`accepted  ${line}`);
  for (const line of failed) console.error(`FAIL      ${line}`);
  console.log(`dependency audit: ${failed.length} failing, ${accepted.length} accepted`);
  process.exitCode = failed.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) run();
