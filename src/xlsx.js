// Minimal .xlsx reader: every worksheet that has data → rows of strings.
// An .xlsx file is a zip of XML; the zip's deflate entries are inflated with the
// browser's own DecompressionStream, so there's no library to ship.

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('this browser can’t open .xlsx files. Save the sheet as CSV instead');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read the zip's central directory; entries are inflated on demand. */
function unzip(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('it isn’t a valid .xlsx file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries = new Map();
  for (let n = 0; n < count && p + 46 <= u8.length; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const nameLen = dv.getUint16(p + 28, true);
    entries.set(dec.decode(u8.subarray(p + 46, p + 46 + nameLen)), {
      method: dv.getUint16(p + 10, true),
      size: dv.getUint32(p + 20, true),
      local: dv.getUint32(p + 42, true),
    });
    p += 46 + nameLen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return async (name) => {
    const e = entries.get(name);
    if (!e) return null;
    const start = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
    const raw = u8.subarray(start, start + e.size);
    if (e.method === 0) return dec.decode(raw);
    if (e.method === 8) return dec.decode(await inflateRaw(raw));
    throw new Error('it uses a compression this reader doesn’t support');
  };
}

const parseXml = (s) => new DOMParser().parseFromString(s, 'application/xml');
// Namespace-agnostic: some writers prefix every tag (<x:row>).
const byTag = (el, tag) => Array.from(el.getElementsByTagNameNS('*', tag));

/** "AB12" → 27 */
function colIndex(ref) {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

/** Numbers come out of Excel as floats ("107.00000000001"): round to 2 places. */
export function formatNumber(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  if (Number.isInteger(n)) return Math.abs(n) < 1e15 ? String(n) : s;
  return String(Math.round(n * 100) / 100);
}

function parseSheet(doc, shared) {
  const rows = [];
  for (const row of byTag(doc, 'row')) {
    const r = Number(row.getAttribute('r')) - 1;
    const out = [];
    let next = 0;
    for (const c of byTag(row, 'c')) {
      const ref = c.getAttribute('r');
      const i = ref ? colIndex(ref) : next;
      next = i + 1;
      const t = c.getAttribute('t');
      const v = byTag(c, 'v')[0]?.textContent ?? '';
      let val;
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = byTag(c, 't').map((x) => x.textContent).join('');
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (t === 'e') val = ''; // #N/A, #DIV/0!
      else if (t === 'str') val = v;
      else val = formatNumber(v);
      if (i >= 0) out[i] = val;
    }
    const cells = Array.from(out, (x) => x ?? '');
    if (Number.isInteger(r) && r >= 0 && r < 1e6) rows[r] = cells;
    else rows.push(cells);
  }
  return Array.from(rows, (r) => r || []).filter((r) => r.some((v) => String(v).trim()));
}

/** → [{ name: sheet name, rows: string[][] }] for every sheet with data. */
export async function readXlsx(buf) {
  const read = unzip(buf);
  const shared = [];
  const ss = await read('xl/sharedStrings.xml');
  if (ss) {
    for (const si of byTag(parseXml(ss), 'si')) {
      // Rich text is split into runs; phonetic hints (<rPh>) aren't part of the value.
      shared.push(byTag(si, 't').filter((t) => t.parentNode?.localName !== 'rPh').map((t) => t.textContent).join(''));
    }
  }
  const wbText = await read('xl/workbook.xml');
  if (!wbText) throw new Error('it isn’t a valid .xlsx file');
  const relsText = await read('xl/_rels/workbook.xml.rels');
  const targets = new Map(
    relsText ? byTag(parseXml(relsText), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]) : [],
  );
  const sheets = [];
  const list = byTag(parseXml(wbText), 'sheet');
  for (const [n, sh] of list.entries()) {
    const rid = sh.getAttribute('r:id')
      || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let target = targets.get(rid) || `worksheets/sheet${n + 1}.xml`;
    target = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const text = await read(target);
    if (!text) continue;
    const rows = parseSheet(parseXml(text), shared);
    if (rows.length) sheets.push({ name: sh.getAttribute('name') || `Sheet ${n + 1}`, rows });
  }
  return sheets;
}
