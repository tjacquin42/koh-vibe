/** What the helpers read of a drag event: a React `DragEvent` is all of this, and a test needs no more. */
interface Carrying {
  dataTransfer: Pick<DataTransfer, 'effectAllowed' | 'setData'>;
}
interface Over {
  relatedTarget: EventTarget | null;
  currentTarget: Pick<Element, 'contains'>;
}
interface Pointed {
  clientY: number;
  currentTarget: { getBoundingClientRect(): { top: number; height: number } };
}

/** Starts carrying something by hand: `label` is what the drag says it holds — and without any data Firefox starts no drag at all. */
export function startDrag(e: Carrying, label: string): void {
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', label);
}

/**
 * Whether a drag has left the box it was over — not just moved onto one of
 * its own children, which also fires `dragleave` on the box.
 */
export function leftBox(e: Over): boolean {
  // `relatedTarget` is an EventTarget; where it is a node, `contains` takes it, and `null` (out of the page) is outside.
  return !e.currentTarget.contains(e.relatedTarget as Node | null);
}

/** Whether the pointer is over the lower half of the row: the side of it that a drop lands on. */
export function inLowerHalf(e: Pointed): boolean {
  const r = e.currentTarget.getBoundingClientRect();
  return e.clientY > r.top + r.height / 2;
}
