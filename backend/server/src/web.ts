import { createReadStream, readdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, relative, resolve } from 'node:path';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.glb': 'model/gltf-binary',
};

export function allowedWebRequest(req: IncomingMessage, privateOrigin?: URL): boolean {
  const host = req.headers.host?.toLowerCase();
  const origin = req.headers.origin;
  if (privateOrigin && host === privateOrigin.host) {
    return origin === undefined || origin === privateOrigin.origin;
  }
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host ?? '')) return false;
  return origin === undefined || origin === `http://${host}`;
}

// Production assets are immutable for the lifetime of the container.
export function indexWebFiles(root: string): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = resolve(entry.parentPath, entry.name);
    const urlPath = '/' + relative(root, file).split('/').map(encodeURIComponent).join('/');
    files.set(urlPath, file);
  }
  return files;
}

export async function serveWeb(files: ReadonlyMap<string, string>, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = (req.url ?? '').split('?', 1)[0]!;
  const file = files.get(path === '/' ? '/index.html' : path);
  if (!file) {
    res.writeHead(404).end();
    return;
  }
  const info = await stat(file);
  res.writeHead(200, {
    'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
