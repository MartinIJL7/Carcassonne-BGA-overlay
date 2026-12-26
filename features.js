import { featureVariants, tileFeatures } from "./feature-catalog.js";
import { featureAt } from "./feature-geometry.js";

const steps = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const squareKey = (x, y) => `${x},${y}`;
export const segmentKey = (x, y, id) => `${x},${y}/${id}`;

function portAcross(kind, port) {
  // The opposite edge runs in reverse order when following the perimeter clockwise.
  return kind === "field" ? ((port + 4) % 8) ^ 1 : (port + 2) % 4;
}

function connectedFeatures(board) {
  const bySegment = new Map();
  const features = [];
  for (const tile of board.values()) {
    for (const start of tile.segments) {
      if (bySegment.has(start.key)) continue;
      const feature = {
        kind: start.kind, segments: [], tiles: new Set(),
        open: 0, shields: 0, completedCities: 0, counts: new Map(), controllers: [], controlKnown: true
      };
      features.push(feature);
      const stack = [start];
      bySegment.set(start.key, feature);
      while (stack.length) {
        const segment = stack.pop();
        const { x, y } = segment.tile;
        feature.segments.push(segment);
        feature.tiles.add(squareKey(x, y));
        feature.shields += segment.shields ?? 0;
        for (const port of segment.ports) {
          const [dx, dy] = steps[segment.kind === "field" ? Math.floor(port / 2) : port];
          const otherTile = board.get(squareKey(x + dx, y + dy));
          if (!otherTile) {
            feature.open++;
            continue;
          }
          const opposite = portAcross(segment.kind, port);
          const other = otherTile.ports.get(`${segment.kind}/${opposite}`);
          if (!other) return null;
          if (bySegment.has(other.key)) continue;
          bySegment.set(other.key, feature);
          stack.push(other);
        }
      }
    }
  }
  return { features, bySegment };
}

function featureValues(feature, board, bySegment) {
  const { kind, segments, tiles, shields } = feature;
  feature.complete = feature.open === 0;
  if (kind === "city") return (tiles.size + shields) * (feature.complete ? 2 : 1);
  if (kind === "road") return tiles.size;
  if (kind === "monastery") {
    const { x, y } = segments[0].tile;
    let occupied = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (board.has(squareKey(x + dx, y + dy))) occupied++;
      }
    }
    feature.complete = occupied === 9;
    return occupied;
  }
  const adjacentCities = new Set();
  for (const { tile: { x, y }, cities } of segments) {
    for (const id of cities) {
      adjacentCities.add(bySegment.get(segmentKey(x, y, id)));
    }
  }
  feature.completedCities = [...adjacentCities].filter(city => city.open === 0).length;
  feature.unfinishedCities = adjacentCities.size - feature.completedCities;
  feature.complete = false;
  return feature.completedCities * 3;
}

function meepleCandidates(meeple, tile, { features, bySegment }) {
  const allowed = feature => meeple.kind === "field" ? feature.kind === "field" :
    meeple.kind === "standing" ? feature.kind !== "field" : true;
  if (!tile) return features.filter(allowed);
  const options = tile.segments.filter(allowed);
  const id = meeple.featureId ?? featureAt(tile.id, tile.turns, meeple.u, meeple.v, meeple.kind);
  const located = options.find(segment => segment.id === id);
  if (located) return [bySegment.get(located.key)];
  // Even when a spot misses the schematic outline, there can only be one
  // possible feature if its candidate segments are already connected.
  return [...new Set(options.map(segment => bySegment.get(segment.key)))];
}

function assignMeeples(meeples, board, connected, players) {
  const { features } = connected;
  if (!meeples || !players) {
    for (const feature of features) feature.controlKnown = false;
    return false;
  }
  const playerIds = new Set(players.map(player => player.id));
  const idCounts = new Map();
  for (const { id } of meeples) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  let allKnown = true;
  for (const meeple of meeples) {
    const tile = board.get(squareKey(meeple.x, meeple.y));
    const candidates = meepleCandidates(meeple, tile, connected);
    const player = meeple.playerId;
    if (tile && candidates.length === 1 && playerIds.has(player) && idCounts.get(meeple.id) === 1) {
      const [feature] = candidates;
      feature.counts.set(player, (feature.counts.get(player) ?? 0) + 1);
    } else {
      allKnown = false;
      const uncertain = candidates.length ? candidates : meepleCandidates(meeple, null, connected);
      for (const feature of uncertain) feature.controlKnown = false;
    }
  }
  return allKnown;
}

export function analyzeFeatures(placed, meeples, players) {
  const board = new Map();
  const orderedTiles = [...placed].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const point of orderedTiles) {
    const { x, y, id, turns } = point;
    const catalog = tileFeatures(id, turns);
    const key = squareKey(x, y);
    if (!catalog || !Number.isInteger(x) || !Number.isInteger(y) || board.has(key)) return null;
    const tile = { ...point, ports: new Map() };
    tile.segments = catalog.map(segment => ({ ...segment, tile: point, key: segmentKey(x, y, segment.id) }));
    for (const segment of tile.segments) {
      for (const port of segment.ports) tile.ports.set(`${segment.kind}/${port}`, segment);
    }
    board.set(key, tile);
  }
  const connected = connectedFeatures(board);
  if (!connected) return null;
  const { features, bySegment } = connected;
  const controlKnown = assignMeeples(meeples, board, connected, players);
  for (const feature of features) {
    feature.points = featureValues(feature, board, bySegment);
    const most = Math.max(0, ...feature.counts.values());
    feature.controllers = [...feature.counts].filter(([, count]) => count === most).map(([id]) => id);
  }
  return { features, bySegment, controlKnown };
}

export function projectedScores(analysis, players, phase) {
  if (!players?.every(player => Number.isInteger(player.score)) || !["playing", "pending", "final"].includes(phase)) return null;
  const scores = new Map(players.map(({ id, score }) => [id, score]));
  if (phase === "final") return scores;
  if (!analysis?.controlKnown) return null;
  for (const feature of analysis.features) {
    // On a settled board BGA has already awarded completed features and is returning
    // their pieces. Only add these awards for a known pending turn or a staged tile.
    if (phase === "playing" && feature.complete && feature.controllers.length) return null;
    for (const id of feature.controllers) scores.set(id, scores.get(id) + feature.points);
  }
  return scores;
}

export function previewScoreGap(scores, previewScores, viewer) {
  if (scores?.size !== 2 || previewScores?.size !== 2) return null;
  const [first, second] = scores.keys();
  if (!previewScores.has(first) || !previewScores.has(second)) return null;
  const [player, opponent] = viewer === second ? [second, first] : [first, second];
  const before = scores.get(player) - scores.get(opponent);
  const after = previewScores.get(player) - previewScores.get(opponent);
  return { player, isViewer: player === viewer, after, change: after - before };
}

export function analyzeFeatureView(snapshot, placement) {
  const { placed, preview, featureState, viewer } = snapshot.board;
  if (!placement || placed.some(tile => !Number.isInteger(tile.turns))) return null;
  const { players, meeples, phase } = featureState ?? {};
  const confirmed = analyzeFeatures(placed, meeples, players);
  const scores = projectedScores(confirmed, players, phase);
  const staged = preview && placement.projection?.board.get(squareKey(preview.x, preview.y));
  if (!staged || phase === "final" || phase === "pending") {
    return { analysis: confirmed, players, scores, preview: false, previewScores: null, phase };
  }

  // A classic sprite can identify a scoring variant without identifying a physical copy.
  const variant = preview.tile.variantId ?? preview.tile.id ?? preview.artwork?.variantId ?? preview.artwork?.id;
  const candidates = variant != null ? [variant] : featureVariants(staged.id);
  const possibilities = candidates.map(id => analyzeFeatures([...placed, { ...staged, id, staged: true }], meeples, players));
  const projected = possibilities.map(analysis => scores ? projectedScores(analysis, players, "pending") : null);
  const previewScores = projected[0] && projected.every(result => result &&
    [...result].every(([id, value]) => value === projected[0].get(id))) ? projected[0] : null;
  const gap = previewScoreGap(scores, previewScores, viewer);
  return { analysis: possibilities[0] ?? confirmed, players, scores, preview: true, previewScores, phase, gap };
}
