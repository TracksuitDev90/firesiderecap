// Minimal RFC 4180 CSV reader/writer (quoted fields, embedded commas/newlines).

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  const s = String(text).replace(/^\uFEFF/, '');
  // Excel in many European locales saves "CSV" with semicolons; tell from the header line.
  const head = s.slice(0, Math.max(0, s.search(/\r|\n/)) || s.length);
  const n = (ch) => head.split(ch).length - 1;
  const semi = n(';') > n(',') && n(';') > n('\t');
  const isDelim = semi ? (c) => c === ';' : (c) => c === ',' || c === '\t';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (isDelim(c)) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

const esc = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const toCsv = (rows) => rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
