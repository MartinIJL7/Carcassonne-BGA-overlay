// BGA IDs identify physical copies. Each display range combines copies with the
// same terrain, including shield variants.
// The compass edges also match BGA's unrotated first- and second-edition sprites.
const definitions = [
  ["A", 66, 67, "Monastery with road", [], "S", "monastery"],
  ["B", 62, 65, "Monastery", [], "", "monastery"],
  ["C", 68, 68, "Full city", ["NESW"], ""],
  ["D", 36, 39, "City cap and straight road", ["N"], "EW"],
  ["E", 22, 26, "City cap", ["N"], ""],
  ["G", 14, 16, "City across", ["EW"], ""],
  ["H", 19, 21, "Opposite city caps", ["N", "S"], ""],
  ["I", 17, 18, "Adjacent city caps", ["N", "W"], ""],
  ["J", 30, 32, "City cap and right bend", ["N"], "ES"],
  ["K", 27, 29, "City cap and left bend", ["N"], "SW"],
  ["L", 33, 35, "City cap and road junction", ["N"], "ESW"],
  ["N", 4, 8, "City corner", ["NW"], ""],
  ["P", 9, 13, "City corner and bend", ["NW"], "ES"],
  ["R", 69, 72, "Three-sided city", ["NEW"], ""],
  ["T", 1, 3, "Three-sided city and road", ["NEW"], "S"],
  ["U", 40, 47, "Straight road", [], "NS"],
  ["V", 48, 56, "Curved road", [], "SW"],
  ["W", 57, 60, "Three-way road junction", [], "ESW"],
  ["X", 61, 61, "Four-way crossroads", [], "NESW"]
];

export const tiles = definitions.map(([code, first, last, name, cities, roads, feature]) => ({
  code, first, last, name, cities, roads, feature, total: last - first + 1
}));
export const tileTotal = tiles.reduce((total, tile) => total + tile.total, 0);
export const tileById = new Map(tiles.flatMap(tile =>
  Array.from({ length: tile.total }, (_, index) => [tile.first + index, tile])
));
