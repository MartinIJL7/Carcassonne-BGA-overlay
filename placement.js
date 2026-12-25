import { tileById } from "./catalog.js";

const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const edgeNames = "NESW";

function edgesFor(tile, turns) {
  const upright = [...edgeNames].map(edge =>
    tile.cities.some(city => city.includes(edge)) ? "C" : tile.roads.includes(edge) ? "R" : "F"
  );
  return upright.map((_, side) => upright[(side + 4 - turns) % 4]);
}

function firstFit(tile, required) {
  return directions.findIndex((_, turns) =>
    edgesFor(tile, turns).every((terrain, side) => required[side] == null || terrain === required[side])
  );
}

export function chanceOfFit(total, fitting, draws) {
  if (!fitting || !draws) return 0;
  if (draws > total - fitting) return 1;
  // The odds of missing every time are a product because each draw shrinks the pool.
  let misses = 1;
  for (let index = 0; index < draws; index++) {
    misses *= (total - fitting - index) / (total - index);
  }
  return 1 - misses;
}

export function futureDraws(pile, order, next, viewer) {
  const nextIndex = order.indexOf(next);
  const viewerIndex = order.indexOf(viewer);
  if (!Number.isInteger(pile) || pile < 0 || nextIndex < 0 || viewerIndex < 0) return null;
  const offset = (viewerIndex - nextIndex + order.length) % order.length;
  return Math.max(0, Math.ceil((pile - offset) / order.length));
}

function getInventory(snapshot, count) {
  const { players, pile, viewer, next } = snapshot.board;
  const available = new Map(count.rows.map(row => [row.tile.code, row.available]));
  const revealed = [];
  const removedIds = new Set([...snapshot.placed, ...snapshot.discards.map(tile => tile.id)]);
  const seenIds = new Set();
  let handConsistent = true;
  for (const player of players) {
    const tile = player.tile;
    if (!tile) continue;
    const type = tileById.get(tile.id ?? tile.typeId);
    if (!type || player.count !== 1 || !available.get(type.code) ||
        (tile.id != null && (removedIds.has(tile.id) || seenIds.has(tile.id)))) {
      handConsistent = false;
      break;
    }
    if (tile.id != null) seenIds.add(tile.id);
    revealed.push(type);
    available.set(type.code, available.get(type.code) - 1);
  }

  if (!handConsistent || revealed.length > count.inDeck) {
    handConsistent = false;
    revealed.length = 0;
    for (const row of count.rows) available.set(row.tile.code, row.available);
  }

  const knownHandTotal = handConsistent && players.length >= 2 && players.length <= 5 &&
    players.every(player => player.count === 0 || player.count === 1);
  const hasPile = Number.isInteger(pile) && pile >= 0;
  const totalWithHands = knownHandTotal && hasPile
    ? pile + players.reduce((sum, player) => sum + player.count, 0)
    : null;
  const useExactTotal = totalWithHands != null && totalWithHands <= count.inDeck;
  const total = (useExactTotal ? totalWithHands : count.inDeck) - revealed.length;
  const unknownDiscards = count.inDeck + count.unidentified - total - revealed.length;
  // Only use the regular refill schedule once all players have been dealt their turn's tile.
  const draws = viewer != null && handConsistent && hasPile && pile === 0
    ? 0
    : useExactTotal && viewer != null && players.every(player => player.count === 1)
      ? futureDraws(pile, players.map(player => player.id), next, viewer)
      : null;

  return { available, revealed, total, unknownDiscards, draws };
}

export function analyzePlacement(snapshot, count) {
  if (!snapshot.board || !count) return [];
  const { placed } = snapshot.board;
  if (placed.length !== count.onTable) return [];
  const occupied = new Map(placed.map(tile => [`${tile.x},${tile.y}`, tile]));
  if (occupied.size !== placed.length) return [];

  const squares = new Map();
  for (const tile of placed) {
    for (const [dx, dy] of directions) {
      const x = tile.x + dx;
      const y = tile.y + dy;
      const key = `${x},${y}`;
      if (!occupied.has(key)) squares.set(key, { x, y });
    }
  }

  const inventory = getInventory(snapshot, count);
  const revealedByType = new Map();
  for (const tile of inventory.revealed) {
    revealedByType.set(tile.code, (revealedByType.get(tile.code) ?? 0) + 1);
  }

  return [...squares.values()].flatMap(square => {
    const required = [];
    for (const [side, [dx, dy]] of directions.entries()) {
      const neighbor = occupied.get(`${square.x + dx},${square.y + dy}`);
      if (!neighbor) continue;
      const tile = tileById.get(neighbor.id);
      if (!tile || !Number.isInteger(neighbor.turns)) return [];
      required[side] = edgesFor(tile, neighbor.turns)[(side + 2) % 4];
    }
    const matches = [];
    let fitsInPool = 0;
    let knownFits = 0;
    for (const { tile } of count.rows) {
      const turns = firstFit(tile, required);
      if (turns < 0) continue;
      const copies = inventory.available.get(tile.code);
      const revealed = revealedByType.get(tile.code) ?? 0;
      fitsInPool += copies;
      knownFits += revealed;
      const max = revealed + Math.min(copies, inventory.total);
      if (max > 0) {
        const min = revealed + Math.max(0, copies - inventory.unknownDiscards);
        matches.push({ code: tile.code, min, max, turns });
      }
    }

    const min = Math.max(0, fitsInPool - inventory.unknownDiscards);
    const max = Math.min(fitsInPool, inventory.total);
    const probability = inventory.draws == null || inventory.draws > inventory.total
      ? null
      : [chanceOfFit(inventory.total, min, inventory.draws), chanceOfFit(inventory.total, max, inventory.draws)];
    return [{
      ...square,
      min: min + knownFits,
      max: max + knownFits,
      probability,
      matches
    }];
  });
}
