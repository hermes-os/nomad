/** Space kept between a tooltip bubble and the edge of the window, in px. */
export const EDGE_GAP = 8

/**
 * How far to move a bubble that spans `left` to `right` (px from the window's left edge) so it
 * stays inside a window `viewportWidth` wide; 0 when it already fits. The left edge wins when the
 * bubble is wider than the window, so its text starts on screen.
 */
export function shiftIntoView(left: number, right: number, viewportWidth: number): number {
  const maxRight = viewportWidth - EDGE_GAP
  if (left < EDGE_GAP) return EDGE_GAP - left
  if (right > maxRight) return Math.max(maxRight - right, EDGE_GAP - left)
  return 0
}
