/**
 * Whether a box of `height` opens downwards, given the room below and above
 * its anchor: down when it fits there, else wherever there is more room —
 * a popover and a tip place themselves the same way.
 */
export function opensDown(height: number, below: number, above: number): boolean {
  return height <= below || below >= above;
}
