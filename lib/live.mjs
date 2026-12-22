// Live SmartSpectra integration (server-side Node process).
//
// The Node SDK has no browser build, so it runs here and normalized signal
// packets are streamed to the page over SSE (see server.mjs).
//
// Input paths, per the official docs:
//  - Recorded file:  sdk.useFile(path) + sdk.start()
//      https://presagetech.com/docs/smartspectra-sdk/nodejs/headless-testing-in-ci
//  - Live camera:    sdk.useCamera(CameraSelection.default) + sdk.start()
//  - Custom frames:  sdk.useCustomInput(FrameTransform.kNone); sdk.start();
//                    sdk.sendFrame(buf, w, h, stride, PixelFormat.kRGB, tsUs)
//      https://presagetech.com/docs/smartspectra-sdk/versions/v3.3.0/nodejs
//
// Auth: apiKey option, validated against the Presage service (network
// required; there is no offline mode). Telemetry defaults to on in the SDK;
// we explicitly opt out with enableTelemetry: false.

import { metricsToPacket } from './signals.mjs';

export async function startLiveSource({ apiKey, videoPath, onPacket, onStatus }) {
  let sdkModule;
  try {
    sdkModule = await import('@smartspectra/node-sdk');
  } catch {
    throw new Error(
      '@smartspectra/node-sdk is not installed. Run: npm install @smartspectra/node-sdk',
    );
  }
  const {
    SmartSpectraSDK, CameraSelection, FrameTransform,
    breathingMetrics, cardioMetrics, faceMetrics, decodeMetrics,
  } = sdkModule;

  const sdk = new SmartSpectraSDK({
    apiKey,
    requestedMetrics: [...breathingMetrics, ...cardioMetrics, ...faceMetrics],
    enableTelemetry: false,
  });

  sdk.on('metrics', (buf, timestampUs) => {
    const metrics = decodeMetrics(buf);
    if (Buffer.isBuffer(metrics)) return; // decoder class not registered
    onPacket(metricsToPacket(metrics, timestampUs));
  });
  sdk.on('validationStatus', (code, _ts, hint) => onStatus({ kind: 'validation', code, hint }));
  sdk.on('processingStatus', (status) => onStatus({ kind: 'processing', status }));
  sdk.on('error', (code, message, retryable) =>
    onStatus({ kind: 'error', code, message, retryable }));

  if (videoPath) {
    sdk.useFile(videoPath);
    onStatus({ kind: 'input', input: 'file', videoPath });
  } else {
    sdk.useCamera(CameraSelection.default);
    onStatus({ kind: 'input', input: 'camera' });
  }
  sdk.start();

  return {
    async stop() {
      try { sdk.stop(); } catch { /* already stopped */ }
      await sdk.destroy();
    },
    // Exposed for a future custom-frame path (browser capture -> sendFrame).
    _sdk: sdk,
    _FrameTransform: FrameTransform,
  };
}
