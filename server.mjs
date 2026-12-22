// Hands-Free Page Turner — local server.
// Serves the single-page reader and streams SmartSpectra signal packets
// (live SDK when PRESAGE_API_KEY is set, labelled demo simulator otherwise)
// to the browser over Server-Sent Events. Binds to 127.0.0.1 only.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DemoSignalSource } from './lib/signals.mjs';
import { startLiveSource } from './lib/live.mjs';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const PORT = process.env.PORT || 4173;
const API_KEY = process.env.PRESAGE_API_KEY || process.env.SMARTSPECTRA_API_KEY || '';
const VIDEO_PATH = process.env.PRESAGE_VIDEO_PATH || '';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

let source = null;          // active signal source (demo or live)
let mode = API_KEY ? 'live' : 'demo';
const clients = new Set();  // SSE response objects

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(payload);
}

async function startSource() {
  if (source) return { mode, alreadyRunning: true };
  const onPacket = (packet) => broadcast('packet', packet);
  const onStatus = (status) => broadcast('status', status);
  if (API_KEY) {
    source = await startLiveSource({
      apiKey: API_KEY, videoPath: VIDEO_PATH || undefined, onPacket, onStatus,
    });
    mode = VIDEO_PATH ? 'live-file' : 'live-camera';
  } else {
    source = new DemoSignalSource(onPacket);
    source.start();
    mode = 'demo';
  }
  broadcast('mode', { mode });
  return { mode };
}

async function stopSource() {
  if (!source) return;
  const s = source;
  source = null;
  await s.stop();
  broadcast('mode', { mode: 'stopped' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');

  if (url.pathname === '/api/mode') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      mode: source ? mode : 'stopped',
      configuredMode: API_KEY ? (VIDEO_PATH ? 'live-file' : 'live-camera') : 'demo',
      hasApiKey: !!API_KEY,
    }));
  }
  if (url.pathname === '/api/start' && req.method === 'POST') {
    try {
      const result = await startSource();
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(result));
    } catch (err) {
      res.writeHead(500, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: String(err.message || err) }));
    }
  }
  if (url.pathname === '/api/stop' && req.method === 'POST') {
    await stopSource();
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ stopped: true }));
  }
  if (url.pathname === '/api/signals') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    res.write(`event: mode\ndata: ${JSON.stringify({ mode: source ? mode : 'stopped' })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  // Static files
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = normalize(join(root, rel));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end('not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Hands-Free Page Turner: http://127.0.0.1:${PORT}`);
  console.log(API_KEY
    ? `Mode: LIVE SmartSpectra (${VIDEO_PATH ? `file input: ${VIDEO_PATH}` : 'camera input'})`
    : 'Mode: DEMO (no PRESAGE_API_KEY set — simulated signals, labelled in UI)');
});
