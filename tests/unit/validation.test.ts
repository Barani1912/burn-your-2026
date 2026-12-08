import { describe, expect, it } from 'vitest';
import {
  MAX_GRAPHEMES,
  MAX_UTF8_BYTES,
  clampToLimits,
  countUtf8Bytes,
  measureTextLimits,
  segmentGraphemes,
} from '../../src/features/composer/validation';

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return true;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe('composer validation', () => {
  it('exposes canonical MAX_GRAPHEMES and MAX_UTF8_BYTES limits', () => {
    expect(MAX_GRAPHEMES).toBe(280);
    expect(MAX_UTF8_BYTES).toBe(1024);
  });

  it('handles empty and whitespace-only strings cleanly without stripping spaces or newlines', () => {
    expect(clampToLimits('')).toEqual({
      value: '',
      graphemes: 0,
      bytes: 0,
      truncated: false,
    });
    expect(measureTextLimits('')).toEqual({ graphemes: 0, bytes: 0 });

    const whitespace = '  \n\t\n  ';
    const result = clampToLimits(whitespace);
    expect(result.value).toBe(whitespace);
    expect(result.graphemes).toBe(7);
    expect(result.bytes).toBe(7);
    expect(result.truncated).toBe(false);
  });

  it('preserves multiline newlines when clamping within limits', () => {
    const multiline = 'Line one\nLine two\n\nLine four';
    const clamped = clampToLimits(multiline);
    expect(clamped.value).toBe(multiline);
    expect(clamped.truncated).toBe(false);
    expect(clamped.graphemes).toBe(multiline.length);
  });

  it('clamps ASCII input at 280 graphemes', () => {
    const exact = 'a'.repeat(MAX_GRAPHEMES);
    expect(clampToLimits(exact)).toEqual({
      value: exact,
      graphemes: 280,
      bytes: 280,
      truncated: false,
    });

    const over = `${exact}xyz`;
    const clamped = clampToLimits(over);
    expect(clamped).toEqual({
      value: exact,
      graphemes: 280,
      bytes: 280,
      truncated: true,
    });
  });

  it('clamps multi-byte UTF-8 characters at 1024 bytes before 280 graphemes', () => {
    const emoji = '😀'; // 4 UTF-8 bytes, 2 UTF-16 code units, 1 grapheme
    expect(countUtf8Bytes(emoji)).toBe(4);
    expect(segmentGraphemes(emoji)).toHaveLength(1);

    const exact256 = emoji.repeat(256); // 256 * 4 = 1024 bytes
    expect(clampToLimits(exact256)).toEqual({
      value: exact256,
      graphemes: 256,
      bytes: 1024,
      truncated: false,
    });

    const over = emoji.repeat(257);
    const clamped = clampToLimits(over);
    expect(clamped.value).toBe(exact256);
    expect(clamped.graphemes).toBe(256);
    expect(clamped.bytes).toBe(1024);
    expect(clamped.truncated).toBe(true);
    expect(hasLoneSurrogate(clamped.value)).toBe(false);
  });

  it('never splits emoji ZWJ sequences or leaves lone UTF-16 surrogates', () => {
    const zwjFamily = '👩‍👩‍👧‍👦'; // 25 UTF-8 bytes, 1 grapheme cluster
    const zwjBytes = countUtf8Bytes(zwjFamily);
    expect(zwjBytes).toBe(25);
    expect(segmentGraphemes(zwjFamily)).toEqual([zwjFamily]);

    // Byte boundary: 254 * 4-byte emoji = 1016 bytes (254 graphemes) + 25-byte ZWJ = 1041 bytes
    const multiBytePrefix = '😀'.repeat(254);
    const clampedByBytes = clampToLimits(`${multiBytePrefix}${zwjFamily}after`);

    expect(clampedByBytes.truncated).toBe(true);
    expect(clampedByBytes.value).toBe(multiBytePrefix);
    expect(clampedByBytes.graphemes).toBe(254);
    expect(clampedByBytes.bytes).toBe(1016);
    expect(hasLoneSurrogate(clampedByBytes.value)).toBe(false);
    expect(clampedByBytes.value).not.toContain('\u200d');

    // Grapheme boundary: 279 ASCII + 1 ZWJ = 280 graphemes fits; trailing text is dropped
    const ascii279 = 'x'.repeat(279);
    const fitsExact = clampToLimits(`${ascii279}${zwjFamily}tail`);
    expect(fitsExact.truncated).toBe(true);
    expect(fitsExact.graphemes).toBe(280);
    expect(fitsExact.value).toBe(`${ascii279}${zwjFamily}`);
    expect(hasLoneSurrogate(fitsExact.value)).toBe(false);
  });

  it('never splits Tamil combining marks when approaching the UTF-8 byte limit', () => {
    // 'கூ' = U+0B95 (3 bytes) + U+0BC2 (3 bytes) = 6 bytes, 1 grapheme cluster
    const tamilSyllable = 'கூ';
    expect(countUtf8Bytes(tamilSyllable)).toBe(6);
    expect(segmentGraphemes(tamilSyllable)).toEqual([tamilSyllable]);

    // 170 * 6 = 1020 bytes fits; 171 * 6 = 1026 bytes exceeds 1024 bytes
    const over = tamilSyllable.repeat(171);
    const clamped = clampToLimits(over);

    expect(clamped.truncated).toBe(true);
    expect(clamped.graphemes).toBe(170);
    expect(clamped.bytes).toBe(1020);
    expect(clamped.value).toBe(tamilSyllable.repeat(170));
    expect(segmentGraphemes(clamped.value).every((g) => g === tamilSyllable)).toBe(
      true,
    );
  });

  it('respects surrogate pairs across custom byte limits without splitting code points', () => {
    const trebleClef = '𝄞'; // U+1D11E: 4 UTF-8 bytes, 2 UTF-16 code units
    const clamped = clampToLimits(`a${trebleClef}b`, 10, 4);
    expect(clamped).toEqual({
      value: 'a',
      graphemes: 1,
      bytes: 1,
      truncated: true,
    });
    expect(hasLoneSurrogate(clamped.value)).toBe(false);
  });
});
