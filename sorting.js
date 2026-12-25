export function sortTileRows(rows, column, ascending) {
  return [...rows].sort((a, b) => {
    const byName = a.tile.name.localeCompare(b.tile.name, "en");
    if (column == null) return byName;
    const order = column === "on-table"
      ? a.onTable - b.onTable
      : a.maxInDeck - b.maxInDeck || a.minInDeck - b.minInDeck;
    return (ascending ? order : -order) || byName;
  });
}
