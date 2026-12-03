// PLA-100 Product Definition Studio · model and data checks.
// Run from the app folder: node tests/verify.mjs [--step <path to PLA-100-00-00_Gesamtbaugruppe.step>]
// Without --step it looks for the hub clone next to this repo (../xallace.github.io/models/...).
// Tests the app's own data links and rules, not conformity with ISO 16792 or STEP AP242.
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..');
const require = createRequire(import.meta.url);
const M = require(path.join(APP, 'model.js'));

let pass = 0, fail = 0, skip = 0;
const check = (name, ok, detail = '') => {
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' · ' + detail : ''}`);
};
const skipped = (name, why) => { skip++; console.log(`SKIP  ${name} · ${why}`); };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message); } };

// ---------- data ----------
const scriptValue = (file, name) => {
  const text = readFileSync(path.join(APP, file), 'utf8');
  const start = text.indexOf(`window.${name} = `);
  if (start < 0) throw new Error(`${file}: window.${name} not found`);
  const body = text.slice(start + `window.${name} = `.length).trim().replace(/;\s*$/, '');
  return JSON.parse(body);
};
const cat = scriptValue('data/catalog.js', 'PLA_CATALOG');
const mesh = gunzipSync(Buffer.from(scriptValue('data/mesh.js', 'PLA_MESH_GZ_B64'), 'base64'));
const { FACE, PART } = M.indexCatalog(cat);

check('catalog: 21 positions, 174 solids, 1,887 faces', cat.parts.length === 21 && cat.meshes.length === 174 && cat.faces.length === 1887,
  `${cat.parts.length} / ${cat.meshes.length} / ${cat.faces.length}`);
check('catalog stats agree with tables', cat.stats.positions === 21 && cat.stats.solids === 174 && cat.stats.faces === 1887);
check('face IDs unique', FACE.size === cat.faces.length);

// ---------- source STEP (digest, face IDs, solids) ----------
const argStep = process.argv.indexOf('--step');
const stepPath = argStep > 0 ? path.resolve(process.argv[argStep + 1])
  : path.resolve(APP, '..', 'xallace.github.io', 'models', 'PLA-100-00-00_Gesamtbaugruppe.step');
if (existsSync(stepPath)) {
  let step = readFileSync(stepPath);
  let note = '';
  // A Windows working copy may hold CRLF; the published file (and the git blob) is LF.
  if (step.includes(Buffer.from('\r\n'))) { step = Buffer.from(step.toString('latin1').replace(/\r\n/g, '\n'), 'latin1'); note = ' (CRLF working copy, compared as LF)'; }
  const digest = createHash('sha256').update(step).digest('hex');
  {
    check('source STEP SHA-256 matches the catalog', digest === cat.sourceSha256, digest.slice(0, 16) + '…' + note);
    const text = step.toString('latin1');
    const faceIds = new Set([...text.matchAll(/#(\d+)\s*=\s*ADVANCED_FACE\s*\(/g)].map(m => Number(m[1])));
    const solidIds = new Set([...text.matchAll(/#(\d+)\s*=\s*MANIFOLD_SOLID_BREP\s*\(/g)].map(m => Number(m[1])));
    check('face table = ADVANCED_FACE entities of the STEP', faceIds.size === FACE.size && [...faceIds].every(id => FACE.has(id)), `${faceIds.size} in STEP`);
    check('every mesh is a MANIFOLD_SOLID_BREP of the STEP', solidIds.size === 174 && cat.meshes.every(m => solidIds.has(m.solid)), `${solidIds.size} in STEP`);
  }
} else {
  skipped('source STEP checks', `not found at ${stepPath} (pass --step <file>)`);
}

// ---------- packed geometry ----------
{
  let broken = '', seen = new Set();
  cat.meshes.forEach((m, index) => {
    let first = 0;
    for (const id of m.faces) {
      const f = FACE.get(id);
      if (!f || f.mesh !== index || f.solid !== m.solid || f.first !== first) { broken ||= `face #${id}`; continue; }
      seen.add(id);
      first += f.count;
    }
    if (first * 3 !== m.indexCount) broken ||= `solid #${m.solid} index count`;
    const ib = m.wide ? 4 : 2;
    for (const [start, len] of [[m.positionOffset, 12 * m.vertexCount], [m.normalOffset, 6 * m.vertexCount], [m.indexOffset, ib * m.indexCount], [m.edgeOffset, 2 * ib * m.edgeCount]]) {
      if (start < 0 || start + len > mesh.length) broken ||= `solid #${m.solid} buffer range`;
    }
    const idx = m.wide ? new Uint32Array(mesh.buffer, mesh.byteOffset + m.indexOffset, m.indexCount) : new Uint16Array(mesh.buffer.slice(mesh.byteOffset + m.indexOffset, mesh.byteOffset + m.indexOffset + 2 * m.indexCount));
    for (const v of idx) if (v >= m.vertexCount) { broken ||= `solid #${m.solid} vertex index`; break; }
  });
  check('triangle ranges map 1:1 to source faces, buffers in range', !broken && seen.size === FACE.size, broken || `${mesh.length} bytes`);
  const triangles = cat.meshes.reduce((s, m) => s + m.indexCount / 3, 0);
  check('triangle count matches stats', triangles === cat.stats.triangles, String(triangles));
}

// ---------- records ----------
const recs = cat.records;
check('record IDs unique', new Set(recs.map(r => r.id)).size === recs.length, `${recs.length} records`);
check('record faces exist in the face table', recs.every(r => r.faces.every(id => FACE.has(id))));
check('every record has a face or component target', recs.every(r => r.faces.length || (r.componentTargets && r.componentTargets.length)));
check('component targets are BOM positions', recs.every(r => (r.componentTargets || []).every(p => PART.has(p))));
const byStatus = s => recs.filter(r => r.status === s).length;
check('baseline statuses: 24 reference, 9 review, 3 specified', byStatus('reference') === 24 && byStatus('review') === 9 && byStatus('specified') === 3,
  `${byStatus('reference')} / ${byStatus('review')} / ${byStatus('specified')}`);
const assemblyRecs = M.contextRecords(recs, 0, 0, FACE);
check('6 assembly interfaces and 30 position records', assemblyRecs.length === 6 && recs.length - assemblyRecs.length === 30, `${assemblyRecs.length} + ${recs.length - assemblyRecs.length}`);

// ---------- audit ----------
const audit = M.audit(cat, recs, 0);
check('audit covers all 1,887 faces exactly once', audit.total === 1887 && audit.rows.reduce((s, r) => s + Object.values(r.counts).reduce((a, b) => a + b, 0), 0) === 1887);
check('baseline: 134 faces with any link, 5 with a source requirement', audit.linked === 134 && audit.summary.specified.n === 5, `${audit.linked} / ${audit.summary.specified.n}`);
const p9 = M.audit(cat, recs, 9);
check('position audit sums to that position\'s face count', p9.rows.length === 1 && p9.total === PART.get(9).faceCount, `pos 9: ${p9.total}`);
const twoLinks = M.faceClasses([{ status: 'reference', faces: [cat.faces[0].id] }, { status: 'specified', faces: [cat.faces[0].id] }]);
check('overlapping links: source requirement wins over reference', twoLinks.get(cat.faces[0].id) === 'specified');

// ---------- masses ----------
const massKg = cat.parts.reduce((s, p) => s + p.mass_g, 0) / 1000;
check('position masses add up to the published 4.608 kg', Math.abs(massKg - cat.sourceMassKg) < 0.0006 && cat.sourceMassKg === 4.608, massKg.toFixed(4) + ' kg');

// ---------- face pick ranking ----------
{
  const id = cat.faces[0].id;
  const hits = M.recordsForFace([{ id: 'R', status: 'reference', faces: [id] }, { id: 'D', status: 'draft', faces: [id] }, { id: 'S', status: 'specified', faces: [id] }, { id: 'V', status: 'review', faces: [id] }], id);
  check('clicked face: specified → review → draft → reference', hits.map(r => r.id).join('') === 'SVDR');
}

// ---------- drafts ----------
{
  const f1 = cat.faces.find(f => f.pos === 8).id, f2 = cat.faces.find(f => f.pos === 9).id;
  const ok = M.cleanDraft({ id: 'D-TEST-1', kind: 'flatness', title: '  Pad  ', faces: [f1, f1], measure: { value: 0.02 }, datumRefs: ['A'], note: 'x' }, FACE);
  check('draft: valid flatness accepted, faces de-duplicated, scope = position', ok.faces.length === 1 && ok.scope === 8 && ok.title === 'Pad' && ok.status === 'draft' && ok.measure.role === 'draft tolerance' && ok.callout === 'Flatness · 0.02 mm | A');
  check('draft: faces on two positions → assembly scope', M.cleanDraft({ id: 'D-TEST-2', kind: 'surface_note', title: 'n', faces: [f1, f2] }, FACE).scope === 0);
  check('draft: bad ID rejected', throws(() => M.cleanDraft({ id: 'X-1', kind: 'flatness', title: 'a', faces: [f1], measure: { value: 1 } }, FACE), /Unsupported/));
  check('draft: unknown face rejected', throws(() => M.cleanDraft({ id: 'D-AB', kind: 'surface_note', title: 'a', faces: [1] }, FACE), /existing source face/));
  check('draft: negative value rejected', throws(() => M.cleanDraft({ id: 'D-AB', kind: 'diameter_size', title: 'a', faces: [f1], measure: { value: -1 } }, FACE), /non-negative/));
  check('draft: name over 90 characters rejected', throws(() => M.cleanDraft({ id: 'D-AB', kind: 'surface_note', title: 'x'.repeat(91), faces: [f1] }, FACE), /90 characters/));
  const parsed = M.parseFaceList(`#${f1}, ${f2} abc`);
  check('face list parser: "#id, id" parsed, junk becomes NaN', parsed[0] === f1 && parsed[1] === f2 && Number.isNaN(parsed[2]));
  const file = { schema: 'pla100-drafts/1', sourceSha256: cat.sourceSha256, drafts: [ok] };
  check('draft import: same file twice adds nothing', M.mergeDrafts([ok], file, cat.sourceSha256, FACE).added === 0);
  check('draft import: foreign source revision refused', throws(() => M.mergeDrafts([], { ...file, sourceSha256: '0'.repeat(64) }, cat.sourceSha256, FACE), /source revision/));
  check('draft import: conflicting record refused', throws(() => M.mergeDrafts([{ ...ok, note: 'other' }], file, cat.sourceSha256, FACE), /conflicts/));
}

// ---------- exports ----------
check('CSV: formula cells get a leading apostrophe', M.csvCell('=SUM(A1)') === `"'=SUM(A1)"` && M.csvCell('-x') === `"'-x"` && M.csvCell(-5) === '"-5"');
check('CSV: quotes doubled', M.csvCell('a"b') === '"a""b"');
check('BOM table: header + 21 rows', M.bomTable(cat).length === 22);
const insp = M.inspectionTable(recs);
check('inspection worksheet: one row per record, review rows on HOLD', insp.length === recs.length + 1 && insp.slice(1).filter(r => r[2] === 'review').every(r => r[11].startsWith('HOLD')));
{
  const r = recs.find(x => x.faces.length > 1);
  const s = M.semanticRecord(r, FACE, PART);
  check('semantic record: one STEP target per linked face', s.targets.length === r.faces.length && s.targets.every(t => /^#\d+$/.test(t.advanced_face) && /^#\d+$/.test(t.occurrence)));
}

// ---------- page wiring ----------
{
  const html = readFileSync(path.join(APP, 'index.html'), 'utf8');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const used = new Set();
  for (const f of ['app.js', 'viewer.js']) for (const m of readFileSync(path.join(APP, f), 'utf8').matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g)) used.add(m[1]);
  const missing = [...used].filter(id => !ids.has(id) && id !== 'editDraftBtn');
  check('every element the scripts use exists in index.html', !missing.length, missing.join(', ') || `${used.size} IDs`);
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(s => !s.startsWith('/'));
  check('every local script exists', srcs.every(s => existsSync(path.join(APP, s))), srcs.length + ' scripts');
  check('one frozen accent on <html>', /<html lang="en" data-accent="(vermilion|slate|emerald|cyan|ochre)">/.test(html));
  const js = ['app.js', 'viewer.js', 'model.js'].map(f => readFileSync(path.join(APP, f), 'utf8')).join('\n');
  check('no sRGB output encoding in the 3D code', !/outputEncoding|sRGBEncoding|convertSRGBToLinear/.test(js));
}

console.log(`\n${pass} passed, ${fail} failed${skip ? `, ${skip} skipped` : ''}`);
process.exit(fail ? 1 : 0);
