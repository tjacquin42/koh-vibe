import { describe, expect, it } from 'vitest';
import { foldedText, isEpochMs, isRecord, isoTimeOf, nonEmptyString, parseRecord, trimmedText } from '../src/lib/json';

describe('isRecord', () => {
  it('accepts an object and nothing else JSON can hold', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    for (const other of [[], null, 'x', 1, true, undefined]) expect(isRecord(other)).toBe(false);
  });
});

describe('nonEmptyString', () => {
  it('reads an empty string as absent, like anything that is not a string', () => {
    expect(nonEmptyString('x')).toBe('x');
    for (const other of ['', 7, null, undefined, ['x']]) expect(nonEmptyString(other)).toBeUndefined();
  });
});

describe('trimmedText', () => {
  it('is the text without its ends, and nothing when nothing is left or it was no text', () => {
    expect(trimmedText('  Mon dossier \n')).toBe('Mon dossier');
    expect(trimmedText('a  b')).toBe('a  b');
    for (const none of ['', '   ', '\n\t', 42, null, undefined, {}]) expect(trimmedText(none)).toBeUndefined();
  });
});

describe('isoTimeOf', () => {
  it('reads an ISO date, nanoseconds and all', () => {
    expect(isoTimeOf('2026-09-28T06:08:45.819628769Z')).toBe(Date.parse('2026-09-28T06:08:45.819Z'));
  });

  it('reads anything else as no date', () => {
    for (const v of ['', 'soon', null, undefined, 1790575725819]) expect(isoTimeOf(v)).toBeUndefined();
  });
});

describe('foldedText', () => {
  it('folds whitespace, newlines included, and trims the ends', () => {
    expect(foldedText('  Morning\n  digest\t ')).toBe('Morning digest');
  });

  it('reads anything but a string as empty', () => {
    expect(foldedText(42)).toBe('');
    expect(foldedText(undefined)).toBe('');
  });
});

describe('isEpochMs', () => {
  it('accepts a time a Date can hold', () => {
    for (const v of [0, 1_790_575_725_819, 8.64e15, -8.64e15]) expect(isEpochMs(v)).toBe(true);
  });

  it('refuses one that would make an Invalid Date, and anything not a number', () => {
    for (const v of [1e300, 8.64e15 + 1, Number.NaN, Number.POSITIVE_INFINITY, '5', undefined, null]) {
      expect(isEpochMs(v)).toBe(false);
    }
  });
});

describe('parseRecord: what a file or an API wrote, as an object or nothing', () => {
  it('gives the object', () => {
    expect(parseRecord('{"a": 1, "b": [2]}')).toEqual({ a: 1, b: [2] });
  });

  it('gives nothing for what is not JSON, rather than throwing', () => {
    expect(parseRecord('')).toBeUndefined();
    expect(parseRecord('{"a": ')).toBeUndefined();
    expect(parseRecord('not json')).toBeUndefined();
  });

  it('gives nothing for JSON that is not an object: a list, a number, null', () => {
    expect(parseRecord('[1, 2]')).toBeUndefined();
    expect(parseRecord('3')).toBeUndefined();
    expect(parseRecord('null')).toBeUndefined();
    expect(parseRecord('"text"')).toBeUndefined();
  });
});
