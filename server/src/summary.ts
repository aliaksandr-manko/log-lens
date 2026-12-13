import { explainStatus } from './statuses.js';
import { formatUtc } from './time.js';

export interface SummaryGroup {
  fingerprint: string;
  level: string;
  count: number;
  firstTs: string | null;
  lastTs: string | null;
  example: string;
}

export interface SummaryStatus {
  code: number;
  count: number;
}

export interface SummaryInput {
  sessionName: string;
  caseNumber?: string;
  sources: string[];
  firstTs: string | null;
  lastTs: string | null;
  byLevel: Record<string, number>;
  groups: SummaryGroup[];
  statuses: SummaryStatus[];
  exampleRequest: { requestId: string; count: number } | null;
}

const LEVEL_ORDER = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'unknown'];

function statusCount(statuses: SummaryStatus[], code: number): number {
  return statuses.find((row) => row.code === code)?.count ?? 0;
}

function blob(groups: SummaryGroup[]): string {
  return groups.map((group) => group.fingerprint).join('\n');
}

export function observations(groups: SummaryGroup[], statuses: SummaryStatus[]): string[] {
  const notes: string[] = [];
  const text = blob(groups);
  const has502 = statusCount(statuses, 502) > 0;
  const has504 = statusCount(statuses, 504) > 0;
  const timeout = /timeout|timed out/.test(text);
  const pool = /pool exhausted|too many connections|connection slots/.test(text);

  if ((has502 || has504) && timeout && pool) {
    notes.push('The 502/504 lines sit next to pool exhaustion and connection timeouts. I would treat that as the upstream database, or the app pool in front of it, rather than a bad client request. Check pool size, DB connections, and whether a deploy lines up with the first error.');
  } else if ((has502 || has504) && timeout) {
    notes.push('The gateway timeouts line up with timeout messages in the app log. The status is the proxy giving up. The timeout message is the thing to chase.');
  } else if (pool) {
    notes.push('Pool exhaustion shows up in the top groups. Check how many connections were in use against the pool limit, and whether the holders were stuck.');
  }

  if (statusCount(statuses, 401) >= 3) {
    notes.push('There is a separate cluster of 401s. That is usually an expired or wrong token, not the same fault as a 5xx burst. Pull one of those request ids on its own before folding it into the outage.');
  }
  if (statusCount(statuses, 429) >= 2) {
    notes.push('429s mean a caller was told to slow down. Note them so they are not mistaken for the main error.');
  }
  if (statusCount(statuses, 404) >= 3) {
    notes.push('404s on their own are often a bad id or a route the client invented. Confirm the path before escalating them as a server fault.');
  }
  if (notes.length === 0) {
    notes.push('No single pattern stood out from the status codes and the top messages. Start with the largest group and one request id.');
  }
  return notes;
}

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').slice(0, 160);
}

function levelSummary(byLevel: Record<string, number>): string {
  const parts = LEVEL_ORDER.filter((level) => (byLevel[level] ?? 0) > 0).map((level) => `${level} ${byLevel[level]}`);
  const total = Object.values(byLevel).reduce((sum, count) => sum + count, 0);
  if (parts.length === 0) return String(total);
  return `${total} (${parts.join(', ')})`;
}

export function buildSummary(input: SummaryInput): { markdown: string; filename: string } {
  const caseNumber = (input.caseNumber ?? '').replace(/[\r\n#]/g, '').trim().slice(0, 40);
  const title = caseNumber ? `# Escalation: case ${caseNumber}` : '# Escalation summary';
  const lines: string[] = [title, ''];
  lines.push(`- Session: ${input.sessionName}`);
  if (input.firstTs || input.lastTs) {
    lines.push(`- Window: ${formatUtc(input.firstTs)} → ${formatUtc(input.lastTs)}`);
  } else {
    lines.push('- Window: timestamps were not parsed');
  }
  lines.push(`- Lines: ${levelSummary(input.byLevel)}`);
  if (input.sources.length > 0) lines.push(`- Files: ${input.sources.join(', ')}`);
  lines.push('');

  lines.push('## Top groups', '');
  const top = input.groups.slice(0, 5);
  if (top.length === 0) {
    lines.push('No error or warning groups in this session.', '');
  } else {
    top.forEach((group, index) => {
      lines.push(`${index + 1}. **${group.count}×** \`${cell(group.fingerprint)}\` (${group.level})`);
      lines.push(`   - ${formatUtc(group.firstTs)} → ${formatUtc(group.lastTs)}`);
      lines.push(`   - Example: ${cell(group.example)}`);
    });
    lines.push('');
  }

  const notable = input.statuses.filter((row) => row.code >= 400);
  if (notable.length > 0) {
    lines.push(
      '## HTTP statuses',
      '',
      'Counts are log lines. A proxy line and an app line for the same call are both counted.',
      '',
      '| Status | Count | Meaning |',
      '| --- | ---: | --- |',
    );
    for (const row of notable) {
      const info = explainStatus(row.code);
      lines.push(`| ${row.code} ${cell(info.title)} | ${row.count} | ${cell(info.meaning)} |`);
    }
    lines.push('');
  }

  lines.push('## What it looks like', '');
  for (const note of observations(input.groups, input.statuses)) {
    lines.push(note, '');
  }

  if (input.exampleRequest) {
    lines.push('## Example request', '');
    lines.push(`\`${input.exampleRequest.requestId}\` is on ${input.exampleRequest.count} lines. Pull that one end to end before asking engineering to guess.`, '');
  }

  lines.push('## For the ticket', '');
  lines.push('- **Impact:**');
  lines.push('- **When the customer first saw it:**');
  lines.push('- **Workaround:**');
  lines.push('- **Ask of engineering:**');
  lines.push('');

  const slug = caseNumber.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const filename = slug ? `case-${slug}.md` : 'escalation.md';
  return { markdown: lines.join('\n'), filename };
}
