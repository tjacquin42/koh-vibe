import { foldedText } from './json';

/** A text no longer than `max`, the mark of the cut counted in it. */
export function cutShort(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * What a row shows of a text: its first line that says something, whitespace
 * folded, cut short — or nothing, for a text that says nothing.
 */
export function firstLine(text: string, max: number): string | undefined {
  const line = foldedText(text.split('\n').find((l) => l.trim().length > 0));
  return line.length === 0 ? undefined : cutShort(line, max);
}
