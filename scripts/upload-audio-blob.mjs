/**
 * Uploads pre-generated Book 5 audio MP3s and word-boundary timing JSONs from
 * `public/audio/` to Vercel Blob with immutable 1-year cache headers.
 *
 * Requires BLOB_READ_WRITE_TOKEN in environment or .env.local / .env.
 * Usage: npm run upload:audio
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { put } from '@vercel/blob';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const audioDir = path.join(rootDir, 'public', 'audio');

function loadLocalEnv() {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(rootDir, name);
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m || process.env[m[1]]) continue;
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

function collectFiles(dir, prefix = '') {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...collectFiles(full, rel));
    } else if (entry.name.endsWith('.mp3') || entry.name.endsWith('.json')) {
      files.push({ full, rel });
    }
  }
  return files;
}

async function main() {
  loadLocalEnv();
  const token = (process.env.BLOB_READ_WRITE_TOKEN ?? '').trim();
  if (!token) {
    console.error('Error: BLOB_READ_WRITE_TOKEN is not set in environment or .env.local.');
    process.exit(1);
  }

  const files = collectFiles(audioDir);
  if (files.length === 0) {
    console.error('No .mp3 or .json files found under public/audio/. Run `npm run generate:audio` first.');
    process.exit(1);
  }

  let sampleUrl = '';
  let uploaded = 0;

  for (const file of files) {
    const buf = fs.readFileSync(file.full);
    const blobPath = `audio/${file.rel.replace(/\\/g, '/')}`;
    const contentType = file.rel.endsWith('.mp3') ? 'audio/mpeg' : 'application/json';
    const res = await put(blobPath, buf, {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 31536000,
      contentType,
      token,
    });
    if (!sampleUrl) sampleUrl = res.url;
    uploaded += 1;
    if (uploaded % 25 === 0 || uploaded === files.length) {
      console.log(`Uploaded ${uploaded}/${files.length}: ${blobPath}`);
    }
  }

  if (sampleUrl) {
    const idx = sampleUrl.indexOf('/audio/');
    const baseUrl = idx >= 0 ? sampleUrl.slice(0, idx + '/audio'.length) : new URL(sampleUrl).origin + '/audio';
    console.log('\nDone! Set this in Vercel Environment Variables and redeploy:');
    console.log(`VITE_AUDIO_BASE_URL=${baseUrl}`);
  }
}

main().catch((err) => {
  console.error('Upload failed:', err);
  process.exit(1);
});
