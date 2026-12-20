import type { StemPeaks } from '../types';

/**
 * Reduce an AudioBuffer to min/max envelope columns for fast canvas drawing.
 * Each column is normalized to its own stem's loudest point (with a floor) so quiet
 * stems remain visible in the lane view.
 */
export function computePeaks(buffer: AudioBuffer, columns = 1400): StemPeaks {
  const channelCount = Math.max(1, buffer.numberOfChannels);
  const length = buffer.length;
  const min = new Float32Array(columns);
  const max = new Float32Array(columns);
  const channels: Float32Array[] = [];
  for (let c = 0; c < channelCount; c += 1) channels.push(buffer.getChannelData(c));

  const samplesPerColumn = length / columns;
  const step = Math.max(1, Math.floor(samplesPerColumn / 96));
  let globalPeak = 0;

  for (let col = 0; col < columns; col += 1) {
    const start = Math.floor(col * samplesPerColumn);
    const end = Math.min(length, Math.ceil((col + 1) * samplesPerColumn));
    let lo = 0;
    let hi = 0;
    for (let i = start; i < end; i += step) {
      let sum = 0;
      for (let c = 0; c < channelCount; c += 1) sum += channels[c][i] ?? 0;
      const v = sum / channelCount;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    min[col] = lo;
    max[col] = hi;
    const localPeak = Math.max(Math.abs(lo), Math.abs(hi));
    if (localPeak > globalPeak) globalPeak = localPeak;
  }

  const norm = 1 / Math.max(globalPeak, 0.02);
  for (let col = 0; col < columns; col += 1) {
    min[col] = Math.max(-1, min[col] * norm);
    max[col] = Math.min(1, max[col] * norm);
  }
  return { min, max };
}

export function computeAllPeaks(buffers: AudioBuffer[], columns = 1400): StemPeaks[] {
  return buffers.map((buffer) => computePeaks(buffer, columns));
}
