// Read-only inspection of a local Nextion HMI snapshot. Does not write HMI files.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = __dirname;
const input = path.resolve(root, '../../../may_ra_dong.HMI');
const data = fs.readFileSync(input);
const zstr = b => b.toString('utf8').replace(/\0.*$/s, '');
const entries = [];
for (let i = 0; i < data.readUInt32LE(0); i++) {
  const p = 4 + i * 28;
  const e = { index: i, name: zstr(data.subarray(p, p + 16)), offset: data.readUInt32LE(p + 16), size: data.readUInt32LE(p + 20), deleted: data[p + 24] !== 0 };
  if (e.offset + e.size > data.length) throw Error('Entry outside snapshot: ' + i);
  entries.push(e);
}
const live = entries.filter(e => !e.deleted);
const blob = e => data.subarray(e.offset, e.offset + e.size);
const manifest = blob(live.find(e => e.name === 'main.HMI'));
const refs = [];
for (let p = manifest.readUInt32LE(24); p + 16 <= manifest.length; p += 16) refs.push({ type: zstr(manifest.subarray(p, p + 8)), file: zstr(manifest.subarray(p + 8, p + 16)) });
const program = blob(live.find(e => e.name === 'Program.s')).toString('utf8');
const pages = [];
for (const entry of live.filter(e => /\.pa$/.test(e.name))) {
  const b = blob(entry);
  const count = b.readUInt32LE(12);
  const page = { file: entry.name, name: zstr(b.subarray(24, 40)), offset: entry.offset, componentCount: count, components: [] };
  for (let i = 0; i < count; i++) {
    const h = 56 + i * 12;
    const start = 56 + b.readUInt32LE(h);
    const length = b.readUInt32LE(h + 4);
    const r = b.subarray(start, start + length);
    if (r.length !== length) throw Error('Component bounds');
    let p = 0;
    const takeString = () => {
      if (p + 4 > r.length) throw Error('String header bounds');
      const len = r.readUInt32LE(p); p += 4;
      if (p + len > r.length) throw Error(`String bounds: ${page.name}/${i} offset ${p}, len ${len}`);
      const s = r.subarray(p, p + len).toString('utf8'); p += len; return s;
    };
    const label = takeString();
    const attrCount = Number(label.split('-').at(-1));
    if (!/^att-\d+$/.test(label)) throw Error('Unexpected attribute label: ' + label);
    const attributes = {}, rawAttributes = [];
    for (let j = 0; j < attrCount; j++) {
      const attrType = r.readUInt32LE(p);
      const name = zstr(r.subarray(p + 4, p + 12));
      const width = attrType - 0x10;
      if (width < 1 || p + 20 + width > r.length) throw Error('Attribute bounds: ' + name);
      const value = r.subarray(p + 20, p + 20 + width);
      let decoded;
      if (['objname','txt','path'].includes(name)) decoded = zstr(value);
      else if (width > 0 && width <= 6) decoded = value.readUIntLE(0, width);
      else decoded = zstr(value);
      rawAttributes.push({ name, attrType, width, hex: value.toString('hex') });
      attributes[name] = decoded;
      p += 20 + width;
    }
    const events = [];
    while (p + 4 <= r.length) {
      const label = takeString();
      if (!label) break;
      if (!/^codes/.test(label)) throw Error(`Unexpected event label ${JSON.stringify(label)} on ${page.name}/${i}, pos ${p}`);
      const lineCount = Number(label.split('-').at(-1));
      const lines = [];
      for (let j = 0; j < lineCount; j++) lines.push(takeString());
      events.push({ kind: label.replace(/-\d+$/, ''), lines });
    }
    if (p !== r.length) throw Error(`Unparsed component bytes: ${page.name}/${i}: ${p}/${r.length}`);
    page.components.push({ index: i, offset: entry.offset + start, byteLength: length, attributes, rawAttributes, events });
  }
  pages.push(page);
}
pages.sort((a, b) => Number(a.file.split('.')[0]) - Number(b.file.split('.')[0]));
const images = [];
fs.mkdirSync(path.join(root, 'resources'), { recursive: true });
for (const e of live.filter(e => /\.is$/.test(e.name))) {
  const b = blob(e);
  const sig = b.subarray(24, 27).toString('ascii');
  if (!['png', 'jpg'].includes(sig)) continue;
  const file = path.join('resources', `${e.name.split('.')[0]}.${sig}`);
  fs.writeFileSync(path.join(root, file), b.subarray(27));
  images.push({ source: e.name, file, width: b.readUInt16LE(12), height: b.readUInt16LE(14), bytes: b.length - 27 });
}
const output = {
  source: 'C:\\Users\\Noplayer\\Desktop\\Python.exe\\Nextion\\may_ra_dong.HMI',
  snapshotSha256: crypto.createHash('sha256').update(data).digest('hex'),
  bytes: data.length,
  manifest: { editorVersion: [manifest[8],manifest[9],manifest[36]].join('.'), seriesMark: manifest[11], orientation: manifest[12], encoding: manifest[13], modelCrcHex: manifest.readUInt32LE(16).toString(16), resources: refs },
  liveEntries: live, deletedEntryCount: entries.length - live.length,
  program, images, pages,
};
fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify(output, null, 2));
fs.writeFileSync(path.join(root, 'Program.s.txt'), program);
const lines = [`Source: ${output.source}`, `SHA256: ${output.snapshotSha256}`, `Editor stamp: ${output.manifest.editorVersion}`, '', 'PROGRAM', program];
for (const p of pages) {
  lines.push('', `PAGE ${p.name} (${p.file}), ${p.componentCount} components`);
  for (const c of p.components) {
    lines.push('', `COMPONENT ${c.attributes.id} ${c.attributes.objname} @0x${c.offset.toString(16)}`, JSON.stringify(c.attributes));
    for (const e of c.events.filter(e => e.lines.length)) lines.push(`[${e.kind}]`, ...e.lines);
  }
}
fs.writeFileSync(path.join(root, 'project.txt'), lines.join('\n'));
console.log(JSON.stringify({ sha256: output.snapshotSha256, manifest: output.manifest, images, pages: pages.map(p => ({ name: p.name, file: p.file, components: p.components.map(c => c.attributes) })) }, null, 2));
