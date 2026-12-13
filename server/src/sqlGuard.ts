const MAX_SQL = 10_000;

const WRITE_WORD = /\b(insert|update|delete|drop|alter|create|attach|detach|pragma|vacuum|reindex|begin|commit|rollback)\b/i;

export class SqlRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SqlRejected';
  }
}

function endOfQuoted(sql: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < sql.length) {
    if (sql[index] === quote && sql[index + 1] === quote) {
      index += 2;
      continue;
    }
    if (sql[index] === quote) return index + 1;
    index += 1;
  }
  return sql.length;
}

// Strings are copied through so "drop" inside a literal is not treated as SQL,
// and so "--" inside a literal is not treated as a comment.
function stripComments(sql: string): string {
  let out = '';
  let index = 0;
  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];
    if (char === "'" || char === '"') {
      const end = endOfQuoted(sql, index, char);
      out += sql.slice(index, end);
      index = end;
      continue;
    }
    if (char === '-' && next === '-') {
      while (index < sql.length && sql[index] !== '\n') index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      const end = sql.indexOf('*/', index + 2);
      index = end === -1 ? sql.length : end + 2;
      out += ' ';
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

function maskLiterals(sql: string): string {
  return sql.replace(/'(?:''|[^'])*'/g, "''").replace(/"(?:""|[^"])*"/g, '""');
}

export function prepareReadOnly(input: string): { sql: string; usesSession: boolean } {
  if (input.length > MAX_SQL) throw new SqlRejected('Query is too long.');

  const cleaned = stripComments(input).trim().replace(/;+\s*$/g, '');
  if (!cleaned) throw new SqlRejected('Query is empty.');

  const masked = maskLiterals(cleaned);
  if (masked.includes(';')) throw new SqlRejected('Only one statement is allowed.');
  if (!/^(select|with)\b/i.test(cleaned)) throw new SqlRejected('Only a single SELECT is allowed.');
  if (WRITE_WORD.test(masked)) throw new SqlRejected('Only a single SELECT is allowed.');

  const usesSession = /\$session\b/.test(masked);
  const sql = /\blimit\b/i.test(masked) ? cleaned : `${cleaned}\nLIMIT 201`;
  return { sql, usesSession };
}
