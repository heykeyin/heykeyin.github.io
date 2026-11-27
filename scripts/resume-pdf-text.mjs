import { deflateSync, inflateSync } from 'node:zlib';

// CJK fonts can map the same glyph to a normal character and a Unicode radical.
// Chromium sometimes chooses the radical for ToUnicode. Prefer the actual HTML
// character sharing that glyph, preserving the PDF's original drawing commands.
export function preserveResumeText(pdf, font, sourceText) {
  const tableCount = font.readUInt16BE(4);
  let cmap;
  for (let index = 0; index < tableCount; index++) {
    const record = 12 + index * 16;
    if (font.toString('ascii', record, record + 4) === 'cmap') cmap = font.readUInt32BE(record + 8);
  }
  if (cmap === undefined) throw new Error('Font has no Unicode cmap');
  let groups;
  for (let index = 0; index < font.readUInt16BE(cmap + 2); index++) {
    const offset = cmap + font.readUInt32BE(cmap + 4 + index * 8 + 4);
    if (font.readUInt16BE(offset) === 12) {
      groups = Array.from({ length: font.readUInt32BE(offset + 12) }, (_, group) => {
        const base = offset + 16 + group * 12;
        return [font.readUInt32BE(base), font.readUInt32BE(base + 4), font.readUInt32BE(base + 8)];
      });
      break;
    }
  }
  if (!groups) throw new Error('Font has no format-12 Unicode cmap');
  const glyph = character => {
    const point = character.codePointAt(0);
    const group = groups.find(([first, last]) => point >= first && point <= last);
    return group ? group[2] + point - group[0] : 0;
  };
  const preferred = new Map();
  const used = new Set(sourceText);
  for (const character of used) {
    const id = glyph(character);
    if (id && !preferred.has(id)) preferred.set(id, character);
  }
  const decode = hex => {
    let text = '';
    for (let index = 0; index < hex.length; index += 4) text += String.fromCharCode(parseInt(hex.slice(index, index + 4), 16));
    return text;
  };
  const encode = text => [...text].map(character => {
    const bytes = Buffer.from(character, 'utf16le');
    bytes.swap16();
    return bytes.toString('hex').toUpperCase();
  }).join('');
  const fix = hex => {
    const text = decode(hex);
    if ([...text].length !== 1 || used.has(text)) return hex;
    const replacement = preferred.get(glyph(text));
    return replacement ? encode(replacement) : hex;
  };
  const raw = pdf.toString('latin1');
  const marker = raw.lastIndexOf('startxref');
  const xref = Number(raw.slice(marker + 9).match(/\d+/)?.[0]);
  const tail = raw.slice(xref);
  const header = tail.match(/^xref\s+0\s+(\d+)\s*\r?\n/);
  if (!header) throw new Error('Unexpected PDF cross-reference format');
  const count = Number(header[1]);
  const rows = tail.slice(header[0].length).split(/\r?\n/).slice(0, count);
  const objects = rows.map((row, id) => ({ id, offset: Number(row.slice(0, 10)), active: row[17] === 'n' }))
    .filter(entry => entry.active).sort((a, b) => a.offset - b.offset);
  const chunks = [pdf.subarray(0, objects[0].offset)];
  const offsets = new Map();
  let length = chunks[0].length;
  for (let index = 0; index < objects.length; index++) {
    const object = objects[index];
    let bytes = pdf.subarray(object.offset, objects[index + 1]?.offset ?? xref);
    const text = bytes.toString('latin1');
    const start = text.indexOf('stream\n');
    const size = text.match(/\/Length (\d+)/);
    if (start >= 0 && size && text.includes('/FlateDecode')) {
      const content = inflateSync(bytes.subarray(start + 7, start + 7 + Number(size[1]))).toString('latin1');
      if (content.includes('begincmap')) {
        const entries = [];
        for (const block of content.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
          for (const entry of block[1].matchAll(/<(\w+)>\s*<(\w+)>/g)) entries.push([entry[1], fix(entry[2])]);
        }
        for (const block of content.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
          for (const entry of block[1].matchAll(/<(\w+)>\s*<(\w+)>\s*(<(\w+)>|\[([^\]]+)\])/g)) {
            const first = parseInt(entry[1], 16), last = parseInt(entry[2], 16);
            const targets = entry[5] ? [...entry[5].matchAll(/<(\w+)>/g)].map(match => match[1]) : undefined;
            for (let code = first; code <= last; code++) {
              const target = targets ? targets[code - first] : (parseInt(entry[4], 16) + code - first).toString(16).padStart(entry[4].length, '0');
              entries.push([code.toString(16).padStart(entry[1].length, '0'), fix(target)]);
            }
          }
        }
        const mappings = [];
        for (let index = 0; index < entries.length; index += 100) {
          const group = entries.slice(index, index + 100);
          mappings.push(group.length + ' beginbfchar\n' + group.map(([code, target]) => '<' + code + '> <' + target + '>').join('\n') + '\nendbfchar');
        }
        const prefix = content.slice(0, content.indexOf('endcodespacerange') + 'endcodespacerange'.length);
        const suffix = content.slice(content.indexOf('endcmap'));
        const packed = deflateSync(Buffer.from(prefix + '\n' + mappings.join('\n') + '\n' + suffix, 'latin1'));
        const dictionary = text.slice(0, start).replace(/\/Length \d+/, '/Length ' + packed.length);
        bytes = Buffer.concat([Buffer.from(dictionary + 'stream\n', 'latin1'), packed, Buffer.from('\nendstream\nendobj\n')]);
      }
    }
    offsets.set(object.id, length);
    chunks.push(bytes);
    length += bytes.length;
  }
  const lines = ['xref', '0 ' + count, '0000000000 65535 f '];
  for (let id = 1; id < count; id++) lines.push(offsets.has(id) ? String(offsets.get(id)).padStart(10, '0') + ' 00000 n ' : '0000000000 00000 f ');
  const trailer = tail.slice(tail.indexOf('trailer'), tail.indexOf('startxref'));
  chunks.push(Buffer.from(lines.join('\n') + '\n' + trailer + 'startxref\n' + length + '\n%%EOF\n', 'latin1'));
  return Buffer.concat(chunks);
}
