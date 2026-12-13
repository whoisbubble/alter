/** The same inset is used for the rendered alpha mask and private canvas crop. */
export function photoSlot(format: string) {
  return { x: 821, y: format === "story" ? 169 : 75, size: 178 };
}
