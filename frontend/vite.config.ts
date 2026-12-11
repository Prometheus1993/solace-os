import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Manifest, type Plugin, type ProxyOptions } from 'vite';

function desktopVpsProxy(configuredOrigin: string, port: string): ProxyOptions {
  const vps = new URL(configuredOrigin);
  if (vps.protocol !== 'https:' || vps.origin !== configuredOrigin || !vps.hostname.endsWith('.ts.net')) {
    throw new Error('SOLACE_VPS_ORIGIN must be the exact HTTPS origin shown by Tailscale Serve.');
  }
  const localHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  return {
    target: vps.origin,
    changeOrigin: true,
    proxyTimeout: 360_000,
    bypass(req) {
      const { host, origin } = req.headers;
      if (!host || !localHosts.has(host) || (origin && origin !== `http://${host}`) ||
          req.headers['sec-fetch-site'] === 'cross-site') return false;
    },
    configure(proxy) {
      proxy.on('proxyReq', (outgoing, incoming) => {
        // The loopback origin has already been checked. Present the VPS origin to its same-origin API.
        if (incoming.headers.origin) outgoing.setHeader('Origin', vps.origin);
        outgoing.removeHeader('Cookie');
        outgoing.removeHeader('Authorization');
      });
    },
  };
}

// Cache only the PDA pages and their build assets. The private API stays on the network.
function offlineStrength(): Plugin {
  return {
    name: 'solace-offline-strength',
    apply: 'build',
    async writeBundle({ dir }) {
      const out = resolve(dir ?? 'dist');
      const manifest: Manifest = JSON.parse(await readFile(resolve(out, '.vite/manifest.json'), 'utf8'));
      const files = new Set(['/strength.html', '/pda.html']);
      const visited = new Set<string>();
      function include(key: string) {
        if (visited.has(key)) return;
        visited.add(key);
        const entry = manifest[key];
        if (!entry) throw new Error(`Missing Vite manifest entry ${key}`);
        for (const file of [entry.file, ...(entry.css ?? []), ...(entry.assets ?? [])]) files.add(`/${file}`);
        for (const imported of entry.imports ?? []) include(imported);
      }
      include('strength.html');
      include('pda.html');
      const template = await readFile(new URL('./strength-worker.js', import.meta.url), 'utf8');
      const html = await Promise.all(['strength.html', 'pda.html'].map((file) => readFile(resolve(out, file), 'utf8')));
      const paths = JSON.stringify([...files]);
      const version = createHash('sha256').update(paths).update(html.join('')).update(template).digest('hex').slice(0, 16);
      await writeFile(resolve(out, 'strength-worker.js'), template
        .replace('/* BUILD_VERSION */ null', JSON.stringify(version))
        .replace('/* BUILD_ASSETS */ []', paths));
    },
  };
}

export default defineConfig({
  plugins: [react(), offlineStrength()],
  build: {
    manifest: true,
    rollupOptions: {
      input: ['index.html', 'strength.html', 'pda.html'],
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/api': process.env.SOLACE_API ?? 'http://localhost:8787',
    },
  },
  preview: process.env.SOLACE_VPS_ORIGIN ? {
    cors: false,
    proxy: {
      '^/api(?:/|\\?|$)': desktopVpsProxy(process.env.SOLACE_VPS_ORIGIN, process.env.SOLACE_WEB_PORT ?? '5174'),
    },
  } : undefined,
});
