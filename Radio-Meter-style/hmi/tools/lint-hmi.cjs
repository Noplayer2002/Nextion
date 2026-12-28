'use strict';
const path = require('node:path');
const { readHmi } = require(path.resolve(__dirname, '../lib/read-hmi.cjs'));

const hmiPath = process.argv[2] || path.resolve(__dirname, '../build/may_ra_dong_v2.HMI');
const hmi = readHmi(hmiPath);

const fontMinHeight = { 3: 18, 4: 24, 5: 32, 6: 72, 7: 88, 8: 48 };
const reservedNames = new Set([
  'sleep', 'dim', 'dims', 'baud', 'bauds', 'bkcmd', 'delay', 'dp', 'page',
  'recmod', 'volume', 'wup', 'thsp', 'thup', 'ussp', 'usup', 'sendxy',
  'sys0', 'sys1', 'sys2', 'rtc0', 'rtc1', 'rtc2', 'rtc3', 'rtc4', 'rtc5', 'rtc6',
  'usize', 'rand', 'spax', 'spay', 'thc', 'thdra'
]);
let issueCount = 0;
const report = (tag, comp, kind, idx, line, detail = '') => {
  issueCount++;
  console.log(`[${tag}] ${comp}.${kind}:${idx + 1} -> ${line}${detail ? ' (' + detail + ')' : ''}`);
};

const pageGlobals = new Map(
  hmi.pages.map(p => [
    p.name,
    new Set(p.components.filter(c => c.attributes.vscope === 1).map(c => c.attributes.objname))
  ])
);

for (const page of hmi.pages) {
  if (!page.name || page.name.length < 1 || page.name.length > 14) {
    report('PAGE_NAME_LEN', page.name || '<empty>', 'page', 0, `len=${(page.name || '').length}`);
  }
  if (reservedNames.has((page.name || '').toLowerCase())) {
    report('RESERVED_NAME', page.name, 'page', 0, 'Nextion reserved keyword');
  }
  const compNames = new Set();
  for (const c of page.components) {
    const n = c.attributes.objname || '';
    if (n.length < 1 || n.length > 14) {
      report('OBJNAME_LEN', n || '<empty>', 'att', 0, `min 1 max 14, got ${n.length}`);
    }
    if (c.index > 0 && reservedNames.has(n.toLowerCase())) {
      report('RESERVED_NAME', `${page.name}.${n}`, 'att', 0, 'Nextion reserved keyword');
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) {
      report('OBJNAME_CHAR', n, 'att', 0, 'invalid identifier chars');
    }
    if (compNames.has(n)) {
      report('DUPLICATE_OBJNAME', n, 'att', 0, 'duplicate component name on page');
    }
    compNames.add(n);

    if (c.attributes.txt !== undefined && c.attributes.txt_maxl !== undefined) {
      if (c.attributes.txt.length > c.attributes.txt_maxl) {
        report('TXT_OVERFLOW', n, 'att', 0, `txt len ${c.attributes.txt.length} > txt_maxl ${c.attributes.txt_maxl}`);
      }
    }
    if (c.attributes.w !== undefined && c.attributes.h !== undefined) {
      if (c.attributes.x < 0 || c.attributes.y < 0 || c.attributes.x + c.attributes.w > 800 || c.attributes.y + c.attributes.h > 480) {
        report('OUT_OF_BOUNDS', n, 'att', 0, `${c.attributes.x},${c.attributes.y} ${c.attributes.w}x${c.attributes.h}`);
      }
    }
    if (c.attributes.font !== undefined && fontMinHeight[c.attributes.font] && c.attributes.h < fontMinHeight[c.attributes.font]) {
      report('FONT_TOO_TALL', n, 'att', 0, `h=${c.attributes.h} < font ${c.attributes.font} (${fontMinHeight[c.attributes.font]}px)`);
    }
  }

  // Check for identical-bounds overlap (matches Nextion Editor "Component overlap", incl. bg)
  // and full bounding-box intersection on Service pages (svc_out, svc_sens, svc_bus)
  const visibleComps = page.components.filter(c => c.index > 0 && c.attributes.w !== undefined && c.attributes.h !== undefined);
  const checkIntersect = page.name.startsWith('svc_') || page.name === 'startup';
  for (let i = 0; i < visibleComps.length; i++) {
    const a = visibleComps[i].attributes;
    for (let j = i + 1; j < visibleComps.length; j++) {
      const b = visibleComps[j].attributes;
      if (a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h) {
        report('COMP_OVERLAP', `${page.name}.${a.objname}&${b.objname}`, 'att', 0, `${a.x},${a.y} ${a.w}x${a.h}`);
      } else if (checkIntersect && visibleComps[i].index > 1 && visibleComps[j].index > 1) {
        const hitX = a.x < b.x + b.w && b.x < a.x + a.w;
        const hitY = a.y < b.y + b.h && b.y < a.y + a.h;
        if (hitX && hitY) {
          report('COMP_INTERSECT', `${page.name}.${a.objname}&${b.objname}`, 'att', 0, `${a.x},${a.y} ${a.w}x${a.h} vs ${b.x},${b.y} ${b.w}x${b.h}`);
        }
      }
    }
  }

  for (const c of page.components) {
    for (const ev of c.events) {
      if (!ev.lines.length) continue;
      let braceDepth = 0;
      let reportedMaxDepth = false;
      ev.lines.forEach((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line || line.startsWith('//')) return;
        if (line === '{') {
          braceDepth++;
          if (braceDepth > 8 && !reportedMaxDepth) {
            reportedMaxDepth = true;
            report('MAX_BRACE_DEPTH', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line, `depth=${braceDepth} > 8`);
          }
          return;
        }
        if (line === '}' || line === '}else') {
          braceDepth--;
          return;
        }

        const noStr = line.replace(/"[^"]*"/g, '');

        // Check page <N> target bounds
        const pageMatch = noStr.match(/\bpage\s+(\d+)\b/);
        if (pageMatch) {
          const targetPage = Number(pageMatch[1]);
          if (targetPage < 0 || targetPage >= hmi.pages.length) {
            report('BAD_PAGE_REF', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line, `page ${targetPage}`);
          }
        }

        // Check 3-part global paths (home.<global>.<prop>) and 2-part local paths (<obj>.<prop>)
        const paths = noStr.match(/[A-Za-z_]\w*(?:\.[A-Za-z_]\w*){1,2}/g) || [];
        for (const p of paths) {
          const parts = p.split('.');
          if (parts.length === 3) {
            const globals = pageGlobals.get(parts[0]);
            if (!globals || !globals.has(parts[1])) {
              report('UNKNOWN_GLOBAL', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line, p);
            }
          } else if (!compNames.has(parts[0])) {
            report('UNKNOWN_OBJ', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line, parts[0]);
          }
        }

        const compMatch = noStr.match(/^(?:[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)(?:\+=|-=|\*=|\/=|%=)(.+)$/);
        if (compMatch) {
          const rhs = compMatch[1].trim();
          if (!/^-?(?:\d+|[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)$/.test(rhs)) {
            report('COMPOUND_RHS', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line);
          }
        }

        const assignMatch = noStr.match(/^(?:[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)=([^=].*)$/);
        if (assignMatch) {
          const rhs = assignMatch[1].trim();
          const ops = rhs.match(/[+\-*\/%]/g) || [];
          const allowedNeg = rhs.startsWith('-') ? 1 : 0;
          if (ops.length - allowedNeg > 1) {
            report('MULTI_OP_RHS', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line);
          }
        }

        const uMatches = noStr.match(/u\[([^\]]+)\]/g) || [];
        for (const um of uMatches) {
          const inner = um.slice(2, -1).trim();
          if (!/^\d+$/.test(inner)) {
            report('U_NON_CONST_IDX', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line);
          }
        }

        const udelMatch = noStr.match(/^udelete\s+(.+)$/);
        if (udelMatch && !/^\d+$/.test(udelMatch[1].trim())) {
          report('UDELETE_NON_CONST', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line);
        }

        const ucopyMatch = noStr.match(/^ucopy\s+([^,]+),([^,]+),([^,]+),([^,]+)$/);
        if (ucopyMatch) {
          const [, dst, src, len, off] = ucopyMatch.map(s => s.trim());
          if ((dst.match(/\./g) || []).length >= 2 || !/^\d+$/.test(src) || !/^\d+$/.test(len) || !/^\d+$/.test(off)) {
            report('UCOPY_NON_CONST', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line);
          }
        }

        if (noStr.startsWith('if(') || noStr.startsWith('while(')) {
          const logicOps = (noStr.match(/&&|\|\|/g) || []).length;
          if (logicOps > 1) {
            report('MULTI_LOGIC_IF', `${page.name}.${c.attributes.objname}`, ev.kind, idx, line);
          }
        }
      });
    }
  }
}

console.log(`Total lint issues: ${issueCount}`);
process.exitCode = issueCount > 0 ? 1 : 0;
