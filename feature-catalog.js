import { tileById } from "./catalog.js";

// Mechanical topology adapted from AgentBGA (04c3107), under the MIT license.
// Edges are N, E, S, W. Field ports run clockwise, two to each edge.
const definitions = {
  A: [[], [[2]], [[[0, 1, 2, 3, 4, 5, 6, 7], []]], false, true],
  B: [[], [], [[[0, 1, 2, 3, 4, 5, 6, 7], []]], false, true],
  C: [[[0, 1, 2, 3]], [], [], true],
  D: [[[0]], [[1, 3]], [[[2, 7], [0]], [[3, 4, 5, 6], []]]],
  E: [[[0]], [], [[[2, 3, 4, 5, 6, 7], [0]]]],
  F: [[[1, 3]], [], [[[0, 1], [0]], [[4, 5], [0]]], true],
  G: [[[1, 3]], [], [[[0, 1], [0]], [[4, 5], [0]]]],
  H: [[[1], [3]], [], [[[0, 1, 4, 5], [0, 1]]]],
  I: [[[0], [3]], [], [[[2, 3, 4, 5], [0, 1]]]],
  J: [[[0]], [[1, 2]], [[[2, 5, 6, 7], [0]], [[3, 4], []]]],
  K: [[[0]], [[2, 3]], [[[2, 3, 4, 7], [0]], [[5, 6], []]]],
  L: [[[0]], [[1], [2], [3]], [[[2, 7], [0]], [[3, 4], []], [[5, 6], []]]],
  M: [[[0, 1]], [], [[[4, 5, 6, 7], [0]]], true],
  N: [[[0, 1]], [], [[[4, 5, 6, 7], [0]]]],
  O: [[[0, 3]], [[1, 2]], [[[2, 5], [0]], [[3, 4], []]], true],
  P: [[[0, 3]], [[1, 2]], [[[2, 5], [0]], [[3, 4], []]]],
  Q: [[[0, 1, 3]], [], [[[4, 5], [0]]], true],
  R: [[[0, 1, 3]], [], [[[4, 5], [0]]]],
  S: [[[0, 1, 3]], [[2]], [[[4], [0]], [[5], [0]]], true],
  T: [[[0, 1, 3]], [[2]], [[[4], [0]], [[5], [0]]]],
  U: [[], [[0, 2]], [[[1, 2, 3, 4], []], [[0, 5, 6, 7], []]]],
  V: [[], [[2, 3]], [[[5, 6], []], [[0, 1, 2, 3, 4, 7], []]]],
  W: [[], [[1], [2], [3]], [[[0, 1, 2, 7], []], [[3, 4], []], [[5, 6], []]]],
  X: [[], [[0], [1], [2], [3]], [[[1, 2], []], [[3, 4], []], [[5, 6], []], [[7, 0], []]]]
};

// The display catalog groups shield variants. BGA's physical IDs preserve them.
const variants = [
  [1, 1, "T"], [2, 3, "S"], [4, 6, "N", 3], [7, 8, "M", 3],
  [9, 11, "P"], [12, 13, "O"], [14, 14, "G"], [15, 16, "F"],
  [17, 18, "I"], [19, 21, "H", 1], [22, 26, "E"], [27, 29, "K"],
  [30, 32, "J"], [33, 35, "L"], [36, 39, "D"], [40, 47, "U"],
  [48, 56, "V"], [57, 60, "W"], [61, 61, "X"], [62, 65, "B"],
  [66, 67, "A"], [68, 68, "C"], [69, 71, "R"], [72, 72, "Q"]
];

const byId = new Map();
const copiesByType = new Map();
for (const [first, last, code, offset = 0] of variants) {
  const [cities, roads, fields, shield, monastery] = definitions[code];
  const features = [
    ...cities.map((ports, index) => ({ id: `c${index}`, kind: "city", ports, shields: index === 0 && shield ? 1 : 0 })),
    ...roads.map((ports, index) => ({ id: `r${index}`, kind: "road", ports })),
    ...fields.map(([ports, adjacent], index) => ({ id: `f${index}`, kind: "field", ports, cities: adjacent.map(city => `c${city}`) }))
  ];
  if (monastery) features.push({ id: "m0", kind: "monastery", ports: [] });
  const rotations = Array.from({ length: 4 }, (_, turns) => features.map(feature => {
    const stride = feature.kind === "field" ? 2 : 1;
    return { ...feature, ports: feature.ports.map(port => (port + stride * (turns + offset)) % (stride * 4)) };
  }));
  const type = tileById.get(first);
  if (!copiesByType.has(type)) copiesByType.set(type, []);
  copiesByType.get(type).push(first);
  for (let id = first; id <= last; id++) byId.set(id, rotations);
}

export function tileFeatures(id, turns) {
  return byId.get(id)?.[turns] ?? null;
}

export function featureVariants(id) {
  return copiesByType.get(tileById.get(id)) ?? [];
}
