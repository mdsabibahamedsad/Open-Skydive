import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = [
  ['src/main/platform/input/ps/input-win.ps1', 'dist/main/platform/input/ps/input-win.ps1'],
  ['src/main/platform/keywatch/ps/keywatch.ps1', 'dist/main/platform/keywatch/ps/keywatch.ps1'],
];

for (const [from, to] of assets) {
  const src = path.join(root, from);
  const dest = path.join(root, to);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  console.log('copied ' + from + ' -> ' + to);
}
