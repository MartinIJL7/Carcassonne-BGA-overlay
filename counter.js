import { tileById, tiles, tileTotal } from "./catalog.js";

export function countTiles(snapshot) {
  const placedIds = new Set(snapshot.placed);
  const placed = new Map();
  for (const id of placedIds) {
    const type = tileById.get(id);
    if (!type) return null;
    placed.set(type.code, (placed.get(type.code) ?? 0) + 1);
  }

  const known = new Map(placed);
  const physicalIds = new Set(placedIds);
  let discarded = 0;
  let unidentified = 0;
  for (const tile of snapshot.discards) {
    // Modern sprites identify individual copies. Classic sprites identify only the type,
    // so two classic discard entries with matching artwork still remove two tiles.
    if (tile.id != null) {
      if (physicalIds.has(tile.id)) continue;
      physicalIds.add(tile.id);
    }
    discarded++;
    const type = tileById.get(tile.id ?? tile.typeId);
    if (type) known.set(type.code, (known.get(type.code) ?? 0) + 1);
    else unidentified++;
  }

  const inDeck = tileTotal - placedIds.size - discarded;
  if (inDeck < 0 || tiles.some(tile => (known.get(tile.code) ?? 0) > tile.total)) return null;

  return {
    inDeck,
    onTable: placedIds.size,
    unidentified,
    rows: tiles.map(tile => {
      const available = tile.total - (known.get(tile.code) ?? 0);
      // An unidentified discard can reduce any type still available.
      // The combined pile and hands also cap the number of copies of any one type.
      return {
        tile,
        available,
        onTable: placed.get(tile.code) ?? 0,
        minInDeck: Math.max(0, available - unidentified),
        maxInDeck: Math.min(available, inDeck)
      };
    })
  };
}
