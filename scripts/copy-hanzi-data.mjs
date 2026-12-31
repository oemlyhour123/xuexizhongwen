import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_HANZI, PREREQS_CATALOG } from '../src/data/curriculum.ts';
import { formatScript } from '../src/lib/scriptConverter.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'src', 'data');
const srcHanziDir = path.join(rootDir, 'node_modules', 'hanzi-writer-data');
const outHanziDir = path.join(rootDir, 'public', 'hanzi-data');

if (!fs.existsSync(srcHanziDir)) {
  console.error('Error: node_modules/hanzi-writer-data not found. Run npm install first.');
  process.exit(1);
}

fs.mkdirSync(outHanziDir, { recursive: true });

const hanziSet = new Set();
const files = fs.readdirSync(dataDir).filter((f) => f.endsWith('.ts'));

for (const file of files) {
  const content = fs.readFileSync(path.join(dataDir, file), 'utf8');
  const matches = content.match(/\p{Script=Han}/gu) ?? [];
  for (const ch of matches) {
    hanziSet.add(ch);
  }
}

// Vocabulary tiles also preview the traditional glyph selected by script mode.
for (const { char } of [...ALL_HANZI, ...PREREQS_CATALOG]) {
  hanziSet.add(formatScript(char, 'traditional'));
}

let copied = 0;
const missing = [];

for (const ch of hanziSet) {
  const cp = ch.codePointAt(0);
  if (!cp) continue;
  const srcFile = path.join(srcHanziDir, `${ch}.json`);
  const outFile = path.join(outHanziDir, `u${cp.toString(16).toLowerCase()}.json`);
  if (fs.existsSync(srcFile)) {
    fs.copyFileSync(srcFile, outFile);
    copied += 1;
  } else {
    missing.push(ch);
  }
}

console.log(`prepare:hanzi -> ${copied} stroke files copied to public/hanzi-data/ (${hanziSet.size} unique Hanzi scanned).`);
if (missing.length > 0) {
  console.warn(`Missing in hanzi-writer-data (${missing.length}): ${missing.join(' ')}`);
}
