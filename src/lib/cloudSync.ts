/**
 * Optional user-owned cloud sync over WebDAV (Nextcloud, ownCloud, etc.).
 * The endpoint points at a single backup file. Credentials are kept only in
 * the local settings store, and requests go directly from the browser.
 */

export interface WebdavConfig {
  url: string;
  username?: string;
  password?: string;
}

export function basicAuthHeader(username: string | undefined, password: string | undefined): string | null {
  if (!username && !password) return null;
  const raw = `${username ?? ''}:${password ?? ''}`;
  const bytes = new TextEncoder().encode(raw);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `Basic ${btoa(binary)}`;
}

function validateUrl(url: string): string {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('Enter an http(s) WebDAV file URL (for example https://cloud.example.com/remote.php/dav/files/me/zhongwen5-backup.json).');
  }
  return trimmed;
}

export async function uploadBackupToWebdav(config: WebdavConfig, text: string): Promise<void> {
  const url = validateUrl(config.url);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const auth = basicAuthHeader(config.username, config.password);
  if (auth) headers.Authorization = auth;
  const res = await fetch(url, { method: 'PUT', headers, body: text });
  if (!res.ok) {
    throw new Error(
      `WebDAV upload failed with HTTP ${res.status}. Check the URL, credentials, and server CORS.`
    );
  }
}

export async function downloadBackupFromWebdav(config: WebdavConfig): Promise<string> {
  const url = validateUrl(config.url);
  const headers: Record<string, string> = {};
  const auth = basicAuthHeader(config.username, config.password);
  if (auth) headers.Authorization = auth;
  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    throw new Error(
      `WebDAV download failed with HTTP ${res.status}. Check the URL, credentials, and server CORS.`
    );
  }
  return res.text();
}
