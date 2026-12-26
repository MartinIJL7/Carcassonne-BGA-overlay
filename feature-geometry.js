import { tileById } from "./catalog.js";
import { tileFeatures } from "./feature-catalog.js";

const corners = [[0, 0], [100, 0], [100, 100], [0, 100]];
const center = [50, 50];
const ends = [[50, 0], [100, 50], [50, 100], [0, 50]];
const topCap = [[0, 0], [100, 0], [84, 12], [66, 23], [50, 29], [34, 23], [16, 12]];
const cityCorner = [[0, 0], [100, 0], [81, 16], [63, 25], [48, 34], [33, 48], [22, 65], [12, 83], [0, 100]];
const cityBottom = [[100, 100], [80, 84], [65, 72], [35, 72], [20, 84], [0, 100]];
const topAcross = [[0, 0], [19, 20], [81, 20], [100, 0]];
const bottomAcross = [[100, 100], [81, 80], [19, 80], [0, 100]];
const eastBend = [[100, 50], [69, 56], [56, 69], [50, 100]];
const westBend = [[50, 100], [44, 69], [31, 56], [0, 50]];
const monastery = [[33, 33], [67, 33], [67, 67], [33, 67]];

const rotatePoint = ([x, y], turns) => [[x, y], [100 - y, x], [100 - x, 100 - y], [y, 100 - x]][turns];
const rotate = (points, turns) => points.map(point => rotatePoint(point, turns));
const capBoundary = [...topCap.slice(1), corners[0]];
const cornerBoundary = cityCorner.slice(1);
const reverse = points => [...points].reverse();
const [nw, ne, se, sw] = corners;
const [n, e, s, w] = ends;

// These outlines describe terrain regions only. They are drawn over either BGA
// art edition and are independent of the ports used for scoring.
const fieldShapes = {
  A: [[[nw, ne, se, [57, 100], [57, 67], [67, 67], [67, 33], [33, 33], [33, 67], [43, 67], [43, 100], sw]]],
  B: [[corners, monastery]],
  C: [],
  D: [[[...capBoundary, w, e]], [[w, e, se, sw]]],
  E: [[[...capBoundary, sw, se]]],
  G: [[topAcross], [bottomAcross]],
  H: [[[...capBoundary, ...rotate(capBoundary, 2)]]],
  I: [[[...capBoundary, ...rotate(capBoundary, 3).slice(1, -1), sw, se]]],
  J: [[[...capBoundary, sw, ...reverse(eastBend)]], [[...eastBend, se]]],
  K: [[[...capBoundary, ...reverse(westBend), se]], [[...westBend, sw]]],
  L: [[[...capBoundary, w, center, e]], [[e, se, s, center]], [[s, sw, w, center]]],
  N: [[[...cornerBoundary, se]]],
  P: [[[...cornerBoundary, ...reverse(eastBend)]], [[...eastBend, se]]],
  R: [[cityBottom]],
  T: [[[...cityBottom.slice(0, 3), [50, 72], s]], [[s, [50, 72], ...cityBottom.slice(3)]]],
  U: [[[n, ne, se, s]], [[nw, n, s, sw]]],
  V: [[[...westBend, sw]], [[...reverse(westBend), se, ne, nw]]],
  W: [[[w, nw, ne, e, center]], [[e, se, s, center]], [[s, sw, w, center]]],
  X: [[[n, ne, e, center]], [[e, se, s, center]], [[s, sw, w, center]], [[w, nw, n, center]]]
};

function outlines(tile, segment) {
  const { kind, id, ports } = segment;
  if (kind === "field") return fieldShapes[tile.code][Number(id.slice(1))];
  if (kind === "monastery") return [monastery];
  if (kind === "road") {
    if (tile.code === "J" || tile.code === "P") return [eastBend];
    if (tile.code === "K" || tile.code === "V") return [westBend];
    return [ports.length === 2 ? ports.map(port => ends[port]) : [ends[ports[0]], tile.code === "T" ? [50, 72] : center]];
  }
  if (ports.length === 1) return [rotate(topCap, ports[0])];
  if (tile.code === "G") return [[...topAcross, ...bottomAcross]];
  if (ports.length === 2) return [cityCorner];
  if (ports.length === 3) return [[nw, ne, ...cityBottom]];
  return [corners];
}

const byCode = new Map();
function geometry(id) {
  const tile = tileById.get(id);
  if (!tile) return [];
  if (!byCode.has(tile.code)) {
    byCode.set(tile.code, tileFeatures(id, 0).map(segment => ({ ...segment, polygons: outlines(tile, segment) })));
  }
  return byCode.get(tile.code);
}

export function featurePath(id, featureId) {
  const feature = geometry(id).find(segment => segment.id === featureId);
  if (!feature) return "";
  const close = feature.kind === "road" ? "" : "Z";
  return feature.polygons.map(points => `M${points.map(point => point.join(",")).join("L")}${close}`).join("");
}

function inside(points, x, y) {
  let contained = false;
  for (let index = 0, last = points.length - 1; index < points.length; last = index++) {
    const [ax, ay] = points[last];
    const [bx, by] = points[index];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) contained = !contained;
  }
  return contained;
}

function roadDistance(points, x, y) {
  return Math.min(...points.slice(1).map(([bx, by], index) => {
    const [ax, ay] = points[index];
    const dx = bx - ax;
    const dy = by - ay;
    const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - ax - along * dx, y - ay - along * dy);
  }));
}

export function featureAt(id, turns, u, v, kind) {
  if (!Number.isInteger(turns) || turns < 0 || turns > 3 || !Number.isFinite(u) || !Number.isFinite(v) ||
      u < 0 || u > 100 || v < 0 || v > 100) return null;
  const [x, y] = rotatePoint([u, v], (4 - turns) % 4);
  const features = geometry(id);
  const areas = features.filter(feature => feature.kind !== "road" &&
    feature.polygons.reduce((match, points) => match !== inside(points, x, y), false));
  const land = areas.find(feature => feature.kind === "city" || feature.kind === "monastery");
  if (kind === "field") return land ? null : areas.find(feature => feature.kind === "field")?.id ?? null;
  if (land) return land.id;

  const roads = features.filter(feature => feature.kind === "road")
    .map(feature => ({ feature, distance: roadDistance(feature.polygons[0], x, y) }))
    .sort((a, b) => a.distance - b.distance);
  const allowance = kind === "standing" ? 16 : 7;
  if (roads[0]?.distance <= allowance && (!roads[1] || roads[1].distance - roads[0].distance > 2)) return roads[0].feature.id;
  return kind === "standing" ? null : areas.find(feature => feature.kind === "field")?.id ?? null;
}
