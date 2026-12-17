import { useState } from 'react';

/**
 * What a drop target shows of what is carried over it — that it is over it,
 * on which side — put out by itself once nothing is carried any more: a drag
 * that ends anywhere else sends no `dragleave`, and the target would stay
 * lit. Cleared while drawing, so no frame shows it so.
 */
export function useOver<T>(carrying: boolean): [T | undefined, (next: T | undefined) => void] {
  const [over, setOver] = useState<T | undefined>();
  if (!carrying && over !== undefined) setOver(undefined);
  return [carrying ? over : undefined, setOver];
}
