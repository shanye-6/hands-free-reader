// Signal normalization + demo simulator.
//
// Live mode: the Presage SmartSpectra Node SDK (@smartspectra/node-sdk)
// emits 'metrics' events carrying a protobuf buffer; decodeMetrics() turns
// it into a plain object shaped like:
//   metrics.breathing.rate[]        { value, confidence, timestamp }
//   metrics.breathing.upperTrace[]  { value, ... }   (chest waveform)
//   metrics.face.blinking[]         { detected, timestamp }
//   metrics.face.expression[]       { stable, timestamp, scores: [{type, confidence}] }
//   metrics.cardio.pulseRate[]      { value, confidence, timestamp }
// (per https://presagetech.com/docs/smartspectra-sdk/versions/v3.4.0/nodejs/metrics
//  and the data-types page for ExpressionType / ExpressionScore)
//
// This module converts that into the small packet the reader UI consumes,
// and provides a clearly-labelled simulator with the same packet shape for
// demo mode (no API key / no camera).

export const ExpressionType = {
  0: 'UNSPECIFIED', 1: 'ANGRY', 2: 'CONTEMPT', 3: 'DISGUST',
  4: 'FEAR', 5: 'HAPPY', 6: 'NEUTRAL', 7: 'SAD', 8: 'SURPRISE',
};

const last = (arr) => (Array.isArray(arr) && arr.length ? arr[arr.length - 1] : null);

/** Convert one decoded SmartSpectra metrics object into a UI packet. */
export function metricsToPacket(metrics, timestampUs) {
  const blink = last(metrics?.face?.blinking);
  const expr = last(metrics?.face?.expression);
  let expression = null;
  if (expr?.scores?.length) {
    const top = [...expr.scores].sort((a, b) => b.confidence - a.confidence)[0];
    const happy = expr.scores.find((s) => ExpressionType[s.type] === 'HAPPY');
    expression = {
      top: ExpressionType[top.type] ?? String(top.type),
      topConfidence: top.confidence,
      happyConfidence: happy?.confidence ?? 0,
      stable: !!expr.stable,
    };
  }
  return {
    t: timestampUs ? timestampUs / 1000 : Date.now(),
    blinking: blink ? !!blink.detected : null,
    expression,
    breathingRate: last(metrics?.breathing?.rate)?.value ?? null,
    breathingTrace: last(metrics?.breathing?.upperTrace)?.value ?? null,
    pulseRate: last(metrics?.cardio?.pulseRate)?.value ?? null,
  };
}

/**
 * Demo-mode simulator. Produces the same packet shape as the live SDK path
 * so the UI and gesture logic can be exercised without a camera or key.
 * It is NOT measurement data and the UI labels it as demo mode throughout.
 * Scripted beats (looping ~40 s): calm breathing, a double blink, a smile,
 * a stretch of faster breathing, then back to calm.
 */
export class DemoSignalSource {
  constructor(onPacket) {
    this.onPacket = onPacket;
    this.timer = null;
    this.startedAt = 0;
  }

  start() {
    this.startedAt = Date.now();
    let lastBlinkAt = 0;
    this.timer = setInterval(() => {
      const now = Date.now();
      const s = ((now - this.startedAt) / 1000) % 40;
      // Breathing: 12/min calm, ramps to ~21/min between 24s and 34s.
      const rate = s > 24 && s < 34 ? 12 + 9 * Math.min(1, (s - 24) / 3) : 12;
      const phase = (now / 1000) * (rate / 60) * Math.PI * 2;
      // Scripted double blink at ~8s and ~8.45s; single blink ~18s.
      const blinkWindows = [[8, 8.18], [8.45, 8.63], [18, 18.18], [36, 36.18], [36.45, 36.63]];
      const blinking = blinkWindows.some(([a, b]) => s >= a && s < b);
      if (blinking && now - lastBlinkAt > 250) lastBlinkAt = now;
      // Scripted smile held 14s-16s and 30s-31.5s.
      const smiling = (s >= 14 && s < 16) || (s >= 30 && s < 31.5);
      this.onPacket({
        t: now,
        blinking,
        expression: {
          top: smiling ? 'HAPPY' : 'NEUTRAL',
          topConfidence: smiling ? 92 : 88,
          happyConfidence: smiling ? 92 : 4,
          stable: true,
        },
        breathingRate: rate + Math.sin(now / 3000) * 0.4,
        breathingTrace: Math.sin(phase),
        pulseRate: 68 + Math.sin(now / 9000) * 3,
      });
    }, 100);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
