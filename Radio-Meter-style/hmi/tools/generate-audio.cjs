'use strict';

/**
 * Generates medical-grade mono 16-bit PCM WAV sound effects (22050 Hz)
 * for Nextion Intelligent Series displays (NX8048P070-011C-Y) with Box Speaker.
 */
const fs = require('node:fs');
const path = require('node:path');

const SAMPLE_RATE = 22050;
const CHANNELS = 1;
const BITS_PER_SAMPLE = 16;
const MAX_INT16 = 32767;
const OUTPUT_DIR = path.resolve(__dirname, '../assets/audio');

/**
 * Computes a smooth raised-cosine edge envelope in [0, 1] for a segment.
 */
function raisedCosineEdge(sampleIdx, totalSamples, attackSamples, releaseSamples) {
  let env = 1.0;
  if (attackSamples > 0 && sampleIdx < attackSamples) {
    env *= 0.5 * (1.0 - Math.cos((Math.PI * sampleIdx) / attackSamples));
  }
  const rem = totalSamples - 1 - sampleIdx;
  if (releaseSamples > 0 && rem < releaseSamples) {
    env *= 0.5 * (1.0 - Math.cos((Math.PI * rem) / releaseSamples));
  }
  return env;
}

/**
 * Synthesizes a multi-harmonic tone segment into a float sample array in [-1, 1].
 */
function synthSegment(opts) {
  const {
    durationMs,
    freqHz,
    harmonics = [{ mult: 1, gain: 1.0 }],
    amplitude = 0.7,
    attackMs = 2,
    releaseMs = 4,
    decayTauMs = 0
  } = opts;

  const totalSamples = Math.max(1, Math.round((durationMs / 1000) * SAMPLE_RATE));
  const attackSamples = Math.round((attackMs / 1000) * SAMPLE_RATE);
  const releaseSamples = Math.round((releaseMs / 1000) * SAMPLE_RATE);
  const samples = new Float64Array(totalSamples);

  if (freqHz <= 0 || amplitude <= 0) {
    return samples;
  }

  let norm = 0;
  for (const h of harmonics) {
    norm += Math.abs(h.gain);
  }
  norm = norm > 0 ? norm : 1.0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / SAMPLE_RATE;
    let wave = 0;
    for (const h of harmonics) {
      wave += h.gain * Math.sin(2.0 * Math.PI * (freqHz * h.mult) * t);
    }
    wave /= norm;

    let env = raisedCosineEdge(i, totalSamples, attackSamples, releaseSamples);
    if (decayTauMs > 0) {
      env *= Math.exp(-(t * 1000.0) / decayTauMs);
    }
    samples[i] = amplitude * env * wave;
  }

  return samples;
}

/**
 * Concatenates multiple Float64Array segments into a single Float64Array.
 */
function concatSegments(segments) {
  const totalLength = segments.reduce((acc, s) => acc + s.length, 0);
  const out = new Float64Array(totalLength);
  let offset = 0;
  for (const seg of segments) {
    out.set(seg, offset);
    offset += seg.length;
  }
  return out;
}

/**
 * Encodes normalized float samples [-1, 1] into a standard 44-byte RIFF/WAVE Buffer.
 */
function encodeWav(samples) {
  const byteRate = (SAMPLE_RATE * CHANNELS * BITS_PER_SAMPLE) / 8;
  const blockAlign = (CHANNELS * BITS_PER_SAMPLE) / 8;
  const dataSize = samples.length * blockAlign;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0, 4, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 4, 'ascii');
  buf.write('fmt ', 12, 4, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM subchunk size
  buf.writeUInt16LE(1, 20);  // AudioFormat = 1 (PCM)
  buf.writeUInt16LE(CHANNELS, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(BITS_PER_SAMPLE, 34);
  buf.write('data', 36, 4, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1.0, Math.min(1.0, samples[i]));
    const pcm = Math.round(clamped * MAX_INT16);
    buf.writeInt16LE(pcm, 44 + i * 2);
  }

  return buf;
}

const SOUND_SPECS = [
  {
    filename: '00_touch_click.wav',
    build: () =>
      synthSegment({
        durationMs: 40,
        freqHz: 1850,
        harmonics: [
          { mult: 1, gain: 1.0 },
          { mult: 2, gain: 0.22 }
        ],
        amplitude: 0.65,
        attackMs: 2,
        releaseMs: 4,
        decayTauMs: 11
      })
  },
  {
    filename: '01_ready_done.wav',
    build: () =>
      concatSegments([
        synthSegment({
          durationMs: 120,
          freqHz: 1046.5, // C6
          harmonics: [
            { mult: 1, gain: 1.0 },
            { mult: 2, gain: 0.18 }
          ],
          amplitude: 0.70,
          attackMs: 4,
          releaseMs: 10,
          decayTauMs: 85
        }),
        synthSegment({ durationMs: 25, freqHz: 0, amplitude: 0 }),
        synthSegment({
          durationMs: 195,
          freqHz: 1318.5, // E6
          harmonics: [
            { mult: 1, gain: 1.0 },
            { mult: 2, gain: 0.18 }
          ],
          amplitude: 0.70,
          attackMs: 4,
          releaseMs: 15,
          decayTauMs: 110
        })
      ])
  },
  {
    filename: '02_alarm_error.wav',
    build: () => {
      const pulse = synthSegment({
        durationMs: 150,
        freqHz: 880,
        harmonics: [
          { mult: 1, gain: 1.0 },
          { mult: 2, gain: 0.20 }
        ],
        amplitude: 0.80,
        attackMs: 6,
        releaseMs: 6
      });
      const gap = synthSegment({ durationMs: 80, freqHz: 0, amplitude: 0 });
      return concatSegments([pulse, gap, pulse]);
    }
  }
];

function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const spec of SOUND_SPECS) {
    const samples = spec.build();
    const wavBuf = encodeWav(samples);
    const outPath = path.join(OUTPUT_DIR, spec.filename);
    fs.writeFileSync(outPath, wavBuf);

    const durationMs = Math.round((samples.length / SAMPLE_RATE) * 1000);
    console.log(
      `${outPath} | duration=${durationMs}ms | sampleRate=${SAMPLE_RATE}Hz | size=${wavBuf.length} bytes`
    );
  }
}

main();
