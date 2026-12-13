// Replacement order matters. UUIDs and IPs contain digits, and a status code
// has to be kept intact or 502 and 404 collapse into the same group.
// HTTP codes are parked in a letter placeholder first so the generic number
// pass does not eat them (`:` is a word boundary, a letter is not).

function apply(message: string): string {
  let text = message.toLowerCase();
  text = text.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '<uuid>');
  text = text.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>');
  text = text.replace(/\b[0-9a-f]{16,}\b/g, '<hex>');
  text = text.replace(
    /((?:request[\s_-]?id|req[\s_-]?id|trace[\s_-]?id|correlation[\s_-]?id)[=:\s]+)[a-z0-9._-]{4,80}/g,
    '$1<id>',
  );
  text = text.replace(/\breq-[a-z0-9]{4,}\b/g, '<id>');

  // Standalone 3-digit codes are parked before the digit sweep. A code glued
  // to a unit (5000ms) is a measurement, not an HTTP status, so it must collapse.
  const mark = '\uE000';
  const codes: string[] = [];
  text = text.replace(/\b([1-5]\d{2})\b/g, (_match, code: string) => {
    codes.push(code);
    return mark;
  });
  text = text.replace(/\d+/g, '<n>');
  let codeIndex = 0;
  text = text.replace(new RegExp(mark, 'g'), () => `<http:${codes[codeIndex++]}>`);
  return text.replace(/\s+/g, ' ').trim();
}

export function fingerprintMessage(message: string): string {
  return apply(message).slice(0, 180);
}

export function fingerprintAccess(method: string, route: string, status: number): string {
  let path = route.split('?')[0].toLowerCase();
  path = path.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '<uuid>');
  path = path.replace(/\b[0-9a-f]{16,}\b/g, '<hex>');
  path = path.replace(/\/\d+\b/g, '/<n>');
  return `${method.toUpperCase()} ${path} -> ${status}`;
}
