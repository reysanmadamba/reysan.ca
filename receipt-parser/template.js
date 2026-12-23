// Fills TACADA's Credit Card Summary Report template: one row per receipt on Receipt Entries, from
// row 6 down with no gaps, and nothing else touched, so Sheet2 (the journal entry for accounting)
// keeps working off its own formulas. Excel recalculates it when the file opens.
import { crc32 } from './xlsx.js';

const TEMPLATE_URL = './credit-card-template.xlsx';
const SHEET = 'xl/worksheets/sheet2.xml'; // Receipt Entries
const FIRST_ROW = 6;
export const ROWS_PER_FILE = 70; // rows 6 to 75, what the template's formulas cover
const PINK = 'FFF8CBDA';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colNum = (letters) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

// ---------- reading and writing the .xlsx (a zip) ----------

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf) {
  const view = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('The template is not a valid Excel file');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = [];
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = dec.decode(new Uint8Array(buf, at + 46, nameLen));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = new Uint8Array(buf, start, size);
    files.push({ name, data: method === 8 ? await inflate(raw) : new Uint8Array(raw) });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function zip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, 0, 2], [12, 33, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]]
      .forEach(([o, v, n]) => (n === 4 ? local.setUint32(o, v, true) : local.setUint16(o, v, true)));
    const dir = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, 0, 2], [14, 33, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4]]
      .forEach(([o, v, n]) => (n === 4 ? dir.setUint32(o, v, true) : dir.setUint16(o, v, true)));
    parts.push(new Uint8Array(local.buffer), name, data);
    central.push(new Uint8Array(dir.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const dirSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, dirSize, 4], [16, offset, 4], [20, 0, 2]]
    .forEach(([o, v, n]) => (n === 4 ? end.setUint32(o, v, true) : end.setUint16(o, v, true)));
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- editing the sheet ----------

// The pink fill for rows not in Canadian dollars: a copy of each style used on a row, with the fill swapped.
function addPinkStyles(styles, ids) {
  let fillId;
  styles = styles.replace(/<fills count="(\d+)">([\s\S]*?)<\/fills>/, (m, n, inner) => {
    fillId = Number(n);
    return `<fills count="${fillId + 1}">${inner}<fill><patternFill patternType="solid"><fgColor rgb="${PINK}"/><bgColor indexed="64"/></patternFill></fill></fills>`;
  });
  const map = {};
  styles = styles.replace(/<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/, (m, n, inner) => {
    const xfs = inner.match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g);
    let next = Number(n);
    const added = ids.map((id) => {
      map[id] = next++;
      return xfs[id].replace(/fillId="\d+"/, `fillId="${fillId}"`).replace(/^<xf\b(?![^>]*applyFill)/, '<xf applyFill="1"');
    });
    return `<cellXfs count="${next}">${inner}${added.join('')}</cellXfs>`;
  });
  return { styles, map };
}

function cellXml(ref, style, value) {
  const s = style != null ? ` s="${style}"` : '';
  if (value === null || value === undefined || value === '') return `<c r="${ref}"${s}/>`;
  if (typeof value === 'number') return `<c r="${ref}"${s}><v>${value}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
}

// Sets cells in place, keeping each cell's own style unless one is given, and keeping cells in column order.
function setCells(sheet, updates) {
  const byRow = new Map();
  for (const u of updates) {
    const row = Number(u.ref.match(/\d+/)[0]);
    if (!byRow.has(row)) byRow.set(row, []);
    byRow.get(row).push(u);
  }
  const done = new Set();
  sheet = sheet.replace(/<row r="(\d+)"([^>]*?)(\/>|>([\s\S]*?)<\/row>)/g, (m, r, attrs, tail, inner) => {
    const row = Number(r);
    const ups = byRow.get(row);
    if (!ups) return m;
    done.add(row);
    const cells = new Map();
    for (const c of (inner || '').match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) cells.set(c.match(/r="([A-Z]+)\d+"/)[1], c);
    for (const u of ups) {
      const col = u.ref.match(/[A-Z]+/)[0];
      const old = cells.get(col);
      const style = u.style ?? (old && old.match(/\bs="(\d+)"/)?.[1]);
      cells.set(col, cellXml(u.ref, style, u.value));
    }
    const sorted = [...cells.entries()].sort((a, b) => colNum(a[0]) - colNum(b[0])).map(([, c]) => c).join('');
    return `<row r="${r}"${attrs.replace(/\sspans="[^"]*"/, '')}>${sorted}</row>`;
  });
  for (const [row, ups] of byRow) if (!done.has(row)) throw new Error(`Row ${row} is missing from the template`);
  return sheet;
}

// ---------- the report ----------

// rows: [{ vendor, division, gl, major, minor, total, gst, tip, currency }]; division: the code shown top left.
export async function buildCreditCardReport(rows, division, divisionName) {
  const res = await fetch(TEMPLATE_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error("Couldn't load the Credit Card Summary template");
  const files = await unzip(await res.arrayBuffer());
  const get = (name) => files.find((f) => f.name === name);
  const text = (name) => new TextDecoder().decode(get(name).data);
  const put = (name, s) => { get(name).data = new TextEncoder().encode(s); };

  let sheet = text(SHEET);
  const rowStyles = { A: 1, B: 9, C: 11, D: 11, E: 11, F: 11, G: 12, H: 13, I: 13, J: 11 };
  const pinkNeeded = rows.some((r) => r.currency !== 'CAD');
  let pink = {};
  if (pinkNeeded) {
    const out = addPinkStyles(text('xl/styles.xml'), [...new Set(Object.values(rowStyles))]);
    put('xl/styles.xml', out.styles);
    pink = out.map;
  }

  const updates = [
    { ref: 'A2', value: `Division ${division}${divisionName ? ` (${divisionName})` : ''}` },
    { ref: 'J3', style: 2, value: '' },
    { ref: 'J4', style: 2, value: 'Currency' },
  ];
  for (let i = 0; i < ROWS_PER_FILE; i++) {
    const row = FIRST_ROW + i;
    const r = rows[i];
    const style = (col) => (r && r.currency !== 'CAD' ? pink[rowStyles[col]] : rowStyles[col]);
    if (r && r.currency !== 'CAD') updates.push({ ref: `A${row}`, style: style('A'), value: i + 1 });
    updates.push(
      { ref: `B${row}`, style: style('B'), value: r?.vendor ?? '' },
      { ref: `C${row}`, style: style('C'), value: r?.division ?? '' },
      { ref: `D${row}`, style: style('D'), value: r?.gl ?? '' },
      { ref: `E${row}`, style: style('E'), value: r?.major ?? '' },
      { ref: `F${row}`, style: style('F'), value: r?.minor ?? '' },
      { ref: `G${row}`, style: style('G'), value: r ? r.total : '' },
      { ref: `H${row}`, style: style('H'), value: r ? r.gst : '' },
      { ref: `I${row}`, style: style('I'), value: r && r.tip ? r.tip : '' },
      { ref: `J${row}`, style: style('J'), value: r?.currency ?? '' },
    );
  }
  sheet = setCells(sheet, updates)
    .replace(/<dimension ref="[^"]*"\/>/, '<dimension ref="A1:J75"/>')
    .replace(/<autoFilter ref="B4:I75"/, '<autoFilter ref="B4:J75"')
    .replace('</cols>', '<col min="10" max="10" width="9.5" customWidth="1"/></cols>');
  put(SHEET, sheet);

  // Recalculate everything when Excel opens it, so Sheet2 and the totals show the new rows.
  let wb = text('xl/workbook.xml')
    .replace(/<calcPr\b([^>]*?)\/>/, (m, a) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`)
    .replace("'Receipt Entries'!$B$4:$I$75", "'Receipt Entries'!$B$4:$J$75")
    .replace("'Receipt Entries'!$A$1:$I$74", "'Receipt Entries'!$A$1:$J$75");
  put('xl/workbook.xml', wb);
  return zip(files);
}
