/**
 * Pure state transition for expandable table rows. Kept separate from the React component so it can be unit
 * tested in the node Vitest environment.
 *
 * `open` is the ids currently expanded. Setting `id` open adds it (and, when `multiple` is false, closes every
 * other row); setting it closed removes it. Returns the same array reference when nothing changes.
 */
export function setExpanded(open: readonly string[], id: string, next: boolean, multiple: boolean): readonly string[] {
  const has = open.includes(id);
  if (next) {
    if (has && (multiple || open.length === 1)) return open;
    return multiple ? [...open, id] : [id];
  }
  if (!has) return open;
  return open.filter((x) => x !== id);
}
