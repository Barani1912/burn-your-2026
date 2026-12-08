import type { ValidationMetrics } from '../../shared/types';

export const MAX_GRAPHEMES = 280;
export const MAX_UTF8_BYTES = 1024;

const utf8Encoder = new TextEncoder();

const graphemeSegmenter: Intl.Segmenter | null =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

export function segmentGraphemes(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  if (graphemeSegmenter) {
    const segments: string[] = [];
    for (const part of graphemeSegmenter.segment(text)) {
      segments.push(part.segment);
    }
    return segments;
  }
  return Array.from(text);
}

export function countUtf8Bytes(text: string): number {
  if (text.length === 0) {
    return 0;
  }
  return utf8Encoder.encode(text).length;
}

export function measureTextLimits(text: string): {
  graphemes: number;
  bytes: number;
} {
  return {
    graphemes: segmentGraphemes(text).length,
    bytes: countUtf8Bytes(text),
  };
}

export function clampToLimits(
  text: string,
  maxGraphemes: number = MAX_GRAPHEMES,
  maxBytes: number = MAX_UTF8_BYTES
): ValidationMetrics {
  if (text.length === 0) {
    return {
      value: '',
      graphemes: 0,
      bytes: 0,
      truncated: false,
    };
  }

  const clusters = segmentGraphemes(text);
  const kept: string[] = [];
  let graphemes = 0;
  let bytes = 0;
  let truncated = false;

  for (let i = 0; i < clusters.length; i += 1) {
    const cluster = clusters[i];
    const clusterBytes = countUtf8Bytes(cluster);
    if (graphemes + 1 > maxGraphemes || bytes + clusterBytes > maxBytes) {
      truncated = true;
      break;
    }
    kept.push(cluster);
    graphemes += 1;
    bytes += clusterBytes;
  }

  return {
    value: truncated ? kept.join('') : text,
    graphemes,
    bytes,
    truncated,
  };
}
