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
    revealed.push({ playerId: player.id, id: tile.id, type });
    available.set(type.code, available.get(type.code) - 1);
  }

  if (!handConsistent || revealed.length > count.inDeck) {
    handConsistent = false;
    revealed.length = 0;
    for (const row of count.rows) available.set(row.tile.code, row.available);
  }

  const knownHandTotal = handConsistent && (!snapshot.board.preview || viewer != null) &&
    players.length >= 2 && players.length <= 5 &&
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

function requiredEdges(square, occupied) {
  const required = [];
  for (const [side, [dx, dy]] of directions.entries()) {
    const neighbor = occupied.get(`${square.x + dx},${square.y + dy}`);
    if (!neighbor) continue;
    const tile = tileById.get(neighbor.id);
    if (!tile || !Number.isInteger(neighbor.turns)) return null;
    required[side] = edgesFor(tile, neighbor.turns)[(side + 2) % 4];
  }
  return required.some(Boolean) ? required : null;
}

function projectPlacement(snapshot, occupied, inventory) {
  const { preview, viewer } = snapshot.board;
  if (!preview) return null;
  const { tile, artwork, x, y, turns } = preview;
  const id = tile.id ?? tile.typeId;
  const type = tileById.get(id);
  const artworkId = artwork?.id ?? artwork?.typeId;
  const key = `${x},${y}`;
  if (!type || occupied.has(key) || !Number.isInteger(turns) || turns < 0 || turns > 3) {
    return null;
  }
  if (artworkId != null && tileById.get(artworkId) !== type) return null;
  if (tile.id != null &&
      (snapshot.placed.includes(tile.id) || snapshot.discards.some(discard => discard.id === tile.id))) {
    return null;
  }

  const required = requiredEdges(preview, occupied);
  const edges = edgesFor(type, turns);
  if (!required || edges.some((edge, side) => required[side] != null && edge !== required[side])) {
    return null;
  }

  const known = inventory.revealed.find(hand => hand.playerId === viewer || (tile.id != null && hand.id === tile.id));
  if (known && (known.playerId !== viewer || known.type !== type ||
      (known.id != null && tile.id != null && known.id !== tile.id))) {
    return null;
  }
  if (!known && (!(inventory.available.get(type.code) > 0) || inventory.total < 1)) {
    return null;
  }

  const board = new Map(occupied).set(key, { x, y, id, turns });
  if (known) {
    // The staged tile was already outside the random pool in your hand.
    return { board, inventory: { ...inventory, revealed: inventory.revealed.filter(hand => hand !== known) } };
  }

  const available = new Map(inventory.available);
  available.set(type.code, available.get(type.code) - 1);
  return { board, inventory: { ...inventory, available, total: inventory.total - 1, draws: null } };
}

function revealedCounts(inventory) {
  const counts = new Map();
  for (const { type } of inventory.revealed) {
    counts.set(type.code, (counts.get(type.code) ?? 0) + 1);
  }
  return counts;
}

function drawOdds({ total, draws }, min, max) {
  if (draws == null || draws > total) return null;
  return [chanceOfFit(total, min, draws), chanceOfFit(total, max, draws)];
}

export function placementState(snapshot, count) {
  if (!snapshot.board || !count) return null;
  const { placed } = snapshot.board;
  if (placed.length !== count.onTable) return null;
  const occupied = new Map(placed.map(tile => [`${tile.x},${tile.y}`, tile]));
  if (occupied.size !== placed.length) return null;

  const liveInventory = getInventory(snapshot, count);
  const projection = projectPlacement(snapshot, occupied, liveInventory);
  return { occupied, liveInventory, projection };
}

export function analyzePlacement(snapshot, count, state = placementState(snapshot, count)) {
  if (!state) return [];
  const { occupied, liveInventory, projection } = state;
  const frontierBoard = projection?.board ?? occupied;
  const inventory = projection?.inventory ?? liveInventory;
  const preview = projection != null;
  const squares = new Map();
  for (const tile of frontierBoard.values()) {
    for (const [dx, dy] of directions) {
      const x = tile.x + dx;
      const y = tile.y + dy;
      const key = `${x},${y}`;
      if (!frontierBoard.has(key)) squares.set(key, { x, y });
    }
  }

  const revealedByType = revealedCounts(inventory);

  return [...squares.values()].flatMap(square => {
    const required = requiredEdges(square, frontierBoard);
    if (!required) return [];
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
      const max = Math.min(copies, inventory.total);
      if (max + revealed > 0) {
        const min = Math.max(0, copies - inventory.unknownDiscards);
        matches.push({
          code: tile.code,
          min: min + revealed,
          max: max + revealed,
          turns,
          probability: drawOdds(inventory, min, max)
        });
      }
    }

    const min = Math.max(0, fitsInPool - inventory.unknownDiscards);
    const max = Math.min(fitsInPool, inventory.total);
    return [{
      ...square,
      min: min + knownFits,
      max: max + knownFits,
      probability: drawOdds(inventory, min, max),
      preview,
      matches
    }];
  });
}
