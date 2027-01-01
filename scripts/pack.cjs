// Makes the two zips in dist/. Needs only Node, so it works the same on Windows, Mac and Linux.
//   Prompts Handled Store <version>.zip    for the Chrome Web Store: the files at the top
//   Prompts Handled <version>.zip          for installing by hand: the files inside one folder
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const root = path.join(__dirname, '..'), ext = path.join(root, 'extension'), out = path.join(root, 'dist');
const { version } = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
const FOLDER = 'Prompt Library For Claude Chrome Extension';      // the name people already have on their computers, so copying over it updates it
const files = fs.readdirSync(ext).sort();

function zip(prefix) {
  const parts = [], index = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(prefix + f), data = fs.readFileSync(path.join(ext, f)), packed = zlib.deflateRawSync(data, { level: 9 }), head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x800, 2); head.writeUInt16LE(8, 4); head.writeUInt16LE(0, 6); head.writeUInt16LE(0x5c21, 8);      // one fixed date, so the same files always make the same zip
    head.writeUInt32LE(zlib.crc32(data), 10); head.writeUInt32LE(packed.length, 14); head.writeUInt32LE(data.length, 18); head.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), head, name, packed);
    const more = Buffer.alloc(14); more.writeUInt32LE(at, 10);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, more, name);
    at += 30 + name.length + packed.length;
  }
  const list = Buffer.concat(index), end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1'); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}
fs.mkdirSync(out, { recursive: true });
for (const [name, prefix] of [[`Prompts Handled Store ${version}.zip`, ''], [`Prompts Handled ${version}.zip`, `${FOLDER}/`]]) { fs.writeFileSync(path.join(out, name), zip(prefix)); console.log(`dist/${name}`); }
