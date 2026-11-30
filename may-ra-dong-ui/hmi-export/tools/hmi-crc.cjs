'use strict';
// Nextion HMI CRC32_T. The byte kernel widens every input byte to a word.
// Sources: eseverson/nextion-hmi findings/format-hmi.md and directory-checksum.md.
const fs = require('node:fs');
const TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n << 24;
  for (let i = 0; i < 8; i++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  TABLE[n] = c >>> 0;
}
const round = c => ((c << 8) ^ TABLE[c >>> 24]) >>> 0;
function crc32Bytewise(data, seed = 0xffffffff) {
  let c = seed >>> 0;
  for (const b of data) {
    c ^= b;
    for (let i = 0; i < 4; i++) c = round(c);
  }
  return c >>> 0;
}
function crc32WordsLE(data, seed = 0xffffffff) {
  if (data.length % 4) throw new Error('CRC32_T requires a multiple of four bytes');
  let c = seed >>> 0;
  for (let p = 0; p < data.length; p += 4) {
    c ^= data.readUInt32LE(p);
    for (let i = 0; i < 4; i++) c = round(c);
  }
  return c >>> 0;
}
function chain(data, segments) {
  let c = crc32Bytewise(data.subarray(4));
  for (const [start, end] of segments) c = crc32Bytewise(data.subarray(start, end), c);
  return c;
}
function pageCrc(data) {
  return chain(data, [[4, 8], [12, 16], [20, 21], [21, 22]]);
}
function manifestCrc(data) {
  return chain(data, [[16, 20], [4, 8], [10, 11], [14, 15]]);
}
function directoryCrc(directoryWithoutCrc) {
  return crc32WordsLE(Buffer.concat([directoryWithoutCrc, Buffer.from('ADEC', 'ascii')]));
}
function sealPage(data) { data.writeUInt32LE(pageCrc(data), 0); return data; }
function sealManifest(data) { data.writeUInt32LE(manifestCrc(data), 0); return data; }
function sealDirectory(data, offset = 0) {
  const end = offset + 4 + 28 * data.readUInt32LE(offset);
  data.writeUInt32LE(directoryCrc(data.subarray(offset, end)), end);
  return data;
}
function parseDirectory(data, offset = 0) {
  const count = data.readUInt32LE(offset);
  if (count > 18000 || offset + 8 + count * 28 > data.length) throw new Error('Invalid HMI directory bounds');
  return Array.from({length: count}, (_, index) => {
    const at = offset + 4 + index * 28;
    const entry = {index, name: data.subarray(at, at + 16).toString('ascii').replace(/\0.*$/s, ''), offset: data.readUInt32LE(at + 16), size: data.readUInt32LE(at + 20), deleted: !!data[at + 24]};
    if (entry.offset + entry.size > data.length) throw new Error('HMI entry outside file: ' + entry.name);
    return entry;
  });
}
function validate(data) {
  const entries = parseDirectory(data);
  const end = 4 + entries.length * 28;
  const results = [];
  const check = (name, expected, actual) => results.push({name, expected, actual, valid: expected === actual});
  check('directory', data.readUInt32LE(end), directoryCrc(data.subarray(0, end)));
  check('directory mirror', data.readUInt32LE(0x80000 + end), directoryCrc(data.subarray(0x80000, 0x80000 + end)));
  results.push({name: 'directory copies identical', valid: data.subarray(0, end + 4).equals(data.subarray(0x80000, 0x80000 + end + 4))});
  for (const entry of entries.filter(x => !x.deleted)) {
    const content = data.subarray(entry.offset, entry.offset + entry.size);
    if (entry.name === 'main.HMI') check(entry.name, content.readUInt32LE(0), manifestCrc(content));
    if (/\.pa$/.test(entry.name)) check(entry.name, content.readUInt32LE(0), pageCrc(content));
  }
  return {valid: results.every(x => x.valid), entries: entries.length, liveEntries: entries.filter(x => !x.deleted).length, results};
}
module.exports = {crc32Bytewise, crc32WordsLE, pageCrc, manifestCrc, mainCrc: manifestCrc, directoryCrc, sealPage, sealManifest, sealDirectory, parseDirectory, validate};
if (require.main === module) {
  const report = validate(fs.readFileSync(process.argv[2]));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.valid ? 0 : 1;
}
