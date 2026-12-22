// Run SmartSpectra on a recorded video file and dump decoded metrics to JSON.
// Usage: PRESAGE_API_KEY=... node scripts/capture.mjs <video.mp4> [out.json]
import { writeFileSync } from 'node:fs';
import {
  SmartSpectraSDK, breathingMetrics, cardioMetrics, faceMetrics, decodeMetrics,
} from '@smartspectra/node-sdk';

const video = process.argv[2];
const out = process.argv[3] || 'capture.json';
if (!video || !process.env.PRESAGE_API_KEY) {
  console.error('Usage: PRESAGE_API_KEY=... node scripts/capture.mjs <video.mp4> [out.json]');
  process.exit(1);
}

const sdk = new SmartSpectraSDK({
  apiKey: process.env.PRESAGE_API_KEY,
  requestedMetrics: [...breathingMetrics, ...cardioMetrics, ...faceMetrics],
  enableTelemetry: false,
});

const packets = [];
const t0 = Date.now();
sdk.on('metrics', (buf, tsUs) => {
  try {
    const decoded = decodeMetrics(buf);
    if (Buffer.isBuffer(decoded)) return;
    packets.push({ t_ms: Date.now() - t0, ts_us: Number(tsUs || 0), metrics: decoded });
    if (packets.length % 50 === 0) console.log('packets:', packets.length);
  } catch (e) { console.error('decode error', e.message); }
});
sdk.on('error', (e) => console.error('SDK error:', String(e).slice(0, 300)));
sdk.on('processingStatus', (s) => console.log('status:', s));

sdk.useFile(video);
await sdk.start();
console.log('started, processing', video);
// File playback runs in real time; wait until packets stop growing.
let last = 0, idle = 0;
await new Promise((resolve) => {
  const iv = setInterval(() => {
    if (packets.length === last) { idle++; } else { idle = 0; last = packets.length; }
    if ((packets.length > 0 && idle >= 8) || Date.now() - t0 > 240000) {
      clearInterval(iv); resolve();
    }
  }, 1000);
});
try { await sdk.stop(); } catch {}
writeFileSync(out, JSON.stringify({ video, captured_at: new Date().toISOString(), packets }, null, 1));
console.log('DONE packets:', packets.length, '->', out);
process.exit(packets.length ? 0 : 2);
