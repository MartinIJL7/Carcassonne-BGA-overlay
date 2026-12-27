function findBgaGameFrame(page) {
  const frames = [...page.querySelectorAll("iframe")];
  return frames.find(frame => frame.contentDocument?.querySelector(".bgagame-carcassonne")) ??
    frames.find(frame => frame.id === "gameIframe" ||
      /\/(?:carcassonne\/?|tablereplay\/?|archive\/replay\/[^/?#]+\/?)(?:[?#]|$)/i.test(frame.src));
}

function bgaGameDocument(page) {
  if (page.querySelector(".bgagame-carcassonne") && page.getElementById("map_container")) return page;
  const frame = findBgaGameFrame(page);
  return frame ? frame.contentDocument : page;
}

function isBgaReplay(page) {
  const url = new URL(page.URL);
  return /^\/(?:tablereplay(?:\/|$)|gamereview(?:\/|$)|archive\/replay\/)/i.test(url.pathname) ||
    url.searchParams.has("replayFrom");
}

function findBgaPreviewTile(game) {
  const border = game.getElementById("tile_border_current");
  return border?.closest("#tile_current, .bdtile") ?? game.getElementById("tile_current") ?? border?.parentElement;
}

function isVisible(element) {
  return element?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ?? false;
}

function visibleBgaMeeples(game) {
  return [...game.querySelectorAll(".partisan.partisanboard")]
    .filter(piece => isVisible(piece) && !piece.closest("#logs, #replaylogs, #player_boards"));
}

function readBgaDiagnostics(page = document) {
  const game = bgaGameDocument(page);
  if (!game) return null;
  const moveText = game.getElementById("move_nbr")?.textContent.trim() ??
    page.getElementById("move_nbr")?.textContent.trim() ?? "";
  const move = /^(?:Move\s*#?\s*)?(\d+)$/i.exec(moveText)?.[1];
  const meeples = visibleBgaMeeples(game).map(piece => {
    // BGA renders a placement marker with the same tile and spot IDs as its meeple.
    const spot = /^part_(\d+_\d+)$/.exec(piece.id)?.[1];
    const marker = spot && game.getElementById(`partspot_${spot}`);
    const tile = piece.closest(".bdtile");
    const art = tile?.querySelector(":scope > .tile_art");
    return {
      id: piece.id,
      classes: [...piece.classList],
      tile: tile?.id ?? null,
      edition: art?.classList.contains("second_edition") ? 2 :
        art?.classList.contains("first_edition") ? 1 : null,
      left: piece.style.left,
      top: piece.style.top,
      spot: marker ? {
        left: marker.style.left, top: marker.style.top, width: marker.style.width, height: marker.style.height
      } : null
    };
  });
  return { replay: isBgaReplay(game) || isBgaReplay(page), move: move == null ? null : Number(move), meeples };
}

function readBgaGrid(game, placed) {
  if (!game) return null;
  const anchors = placed.flatMap(point => {
    const tile = game.getElementById(`tile_${point.id}`);
    return tile?.offsetParent && tile.offsetWidth && tile.offsetHeight ? [{ ...point, tile }] : [];
  });
  if (!anchors.length) return null;

  const { tile, x, y } = anchors[0];
  const parent = tile.offsetParent;
  const firstInOtherColumn = anchors.find(anchor => anchor.x !== x && anchor.tile.offsetParent === parent);
  const firstInOtherRow = anchors.find(anchor => anchor.y !== y && anchor.tile.offsetParent === parent);
  const measuredX = firstInOtherColumn && (firstInOtherColumn.tile.offsetLeft - tile.offsetLeft) / (firstInOtherColumn.x - x);
  const measuredY = firstInOtherRow && (firstInOtherRow.tile.offsetTop - tile.offsetTop) / (firstInOtherRow.y - y);
  // Measure in board coordinates. A new board has only the starter, so use BGA's 89px grid.
  const stepX = measuredX > 0 ? measuredX : measuredY > 0 ? measuredY : 89;
  const stepY = measuredY > 0 ? measuredY : stepX;
  return {
    parent, stepX, stepY, anchor: anchors[0],
    originX: tile.offsetLeft + tile.offsetWidth / 2 - x * stepX,
    originY: tile.offsetTop + tile.offsetHeight / 2 - y * stepY
  };
}

const readBgaSnapshot = (() => {
  const gameSelector = ".bgagame-carcassonne";
  const seatedViewers = new WeakMap();
  const discardPattern = /cannot play and discards|kann das Plättchen nicht anlegen und wirft es ab|ne peut pas jouer et défausse/i;
  const firstEditionGrid = [
    [1, 2, 4, 7, 9, 12, 14, 15, 17, 19, 22, 22, 27, 30, 33, 36, 40, 40, 48, 48, 48, 57, 57],
    [61, 62, 66, 68, 69, 72]
  ];

  function gridIndex(percent, intervals) {
    const index = Math.round(percent * intervals / 100);
    return index >= 0 && index <= intervals && Math.abs(percent - index * 100 / intervals) < 0.05
      ? index : null;
  }

  function visibleSprite(element, includeVariant = false) {
    if (!isVisible(element)) return null;
    const position = element.style.backgroundPosition.match(/^(-?[\d.]+)%\s+(-?[\d.]+)%$/);
    if (!position) return null;
    const classic = element.classList.contains("first_edition");
    const column = gridIndex(Number(position[1]), classic ? 22 : 15);
    const row = gridIndex(Number(position[2]), classic ? 3 : 9);
    if (column == null || row == null) return null;
    if (classic) {
      const typeId = firstEditionGrid[row]?.[column] ?? null;
      return includeVariant ? { typeId, variantId: typeId } : { typeId };
    }
    return { id: row * 16 + column + 1 };
  }

  function readDeck(game) {
    const block = game.getElementById("remainingblock");
    if (!isVisible(block)) return null;
    const text = block.innerText.trim();
    const numbers = text.match(/\b\d{1,3}\b/g) ?? [];
    const number = (numbers.length === 1 ? numbers[0] : null) ??
      text.match(/(?:tiles? (?:left|remaining)|remaining tiles?|tiles? in (?:the )?(?:bag|deck))\s*[:：]?\s*(\d{1,3})\b/i)?.[1] ??
      text.match(/\b(\d{1,3})\s+(?:tiles? (?:left|remaining)|remaining tiles?)\b/i)?.[1];
    return number == null ? null : Number(number);
  }

  function readDiscards(game) {
    // The main log follows the board during a replay. The replay navigation log can contain later turns.
    return [...game.querySelectorAll("#logs .log_replayable")]
      .filter(entry => isVisible(entry) && discardPattern.test(entry.innerText))
      .map(entry => visibleSprite(entry.querySelector(".tile_art")) ?? {});
  }

  function readTileOwners(game, placed) {
    const owners = new Map();
    for (const art of game.querySelectorAll("#logs .roundedbox .tile_in_log .tile_art.second_edition")) {
      const { id } = visibleSprite(art) ?? {};
      if (id == null || id === 36) continue;

      const entry = art.closest(".roundedbox");
      if (!/\bplaces a tile\b/i.test(entry.innerText)) continue;
      const player = entry.querySelector(".playername[style]");
      const name = player?.textContent.trim();
      const color = player?.style.color;
      if (!name || !color) continue;

      const previous = owners.get(id);
      if (previous === undefined) {
        owners.set(id, { name, color });
      } else if (previous && (previous.name !== name || previous.color !== color)) {
        // A replay can repeat a log entry. Conflicting entries leave the tile unmarked.
        owners.set(id, null);
      }
    }

    return placed.flatMap(({ id, x, y }) => {
      const owner = owners.get(id);
      return owner ? [{ id, x, y, color: owner.color }] : [];
    });
  }

  function coordinates(element) {
    const position = /^place_(-?\d+)x(-?\d+)$/.exec(element?.id ?? "");
    return position && { x: Number(position[1]), y: Number(position[2]) };
  }

  function rotation(art) {
    if (!art) return null;
    const transform = art.style.transform || art.ownerDocument.defaultView.getComputedStyle(art).transform;
    if (!transform || transform === "none") return 0;
    try {
      const matrix = new DOMMatrixReadOnly(transform);
      const quarterTurns = Math.atan2(matrix.b, matrix.a) / (Math.PI / 2);
      const turns = Math.round(quarterTurns);
      return Math.abs(turns - quarterTurns) < 0.01 ? (turns + 4) % 4 : null;
    } catch {
      return null;
    }
  }

  function gridCoordinates(grid, clientX, clientY) {
    if (!grid) return null;
    const { anchor, stepX, stepY } = grid;
    const reference = anchor.tile.getBoundingClientRect();
    if (!reference.width || !reference.height) return null;
    const x = anchor.x + (clientX - reference.x - reference.width / 2) /
      (stepX * reference.width / anchor.tile.offsetWidth);
    const y = anchor.y + (clientY - reference.y - reference.height / 2) /
      (stepY * reference.height / anchor.tile.offsetHeight);
    const gridX = Math.round(x);
    const gridY = Math.round(y);
    return Math.abs(x - gridX) <= 0.2 && Math.abs(y - gridY) <= 0.2 ? { x: gridX, y: gridY } : null;
  }

  function previewCoordinates(game, tile, art, border, placed) {
    // The movable template can contain a cloned place_0x0 marker and sit in a
    // separate map layer. Align its rendered center to the zoomed board grid.
    const grid = readBgaGrid(game, placed);
    for (const element of [tile, art, border]) {
      if (!element) continue;
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const position = gridCoordinates(grid, box.x + box.width / 2, box.y + box.height / 2);
      if (position) return position;
    }
    return null;
  }

  function readPreview(game, placed, removedIds) {
    const confirm = game.getElementById("action_confirm");
    const awaitingConfirm = isVisible(confirm) && /^confirm\s+tile\s+placement\b/i.test(confirm.textContent.trim());
    const border = game.getElementById("tile_border_current");
    const element = findBgaPreviewTile(game);
    if (!isVisible(element) || /^tile_\d+$/.test(element.id)) return null;
    const art = element.querySelector("#tile_art_current, .tile_art") ?? game.getElementById("tile_art_current");
    const artwork = visibleSprite(art, true);
    const hand = game.getElementById("handtile0");
    const held = visibleSprite(hand, true);
    const face = awaitingConfirm ? artwork ?? held ?? visibleSprite(game.getElementById("title_tile"), true) : held;
    const id = face?.id ?? face?.typeId;
    const turns = rotation(art ?? element);
    if (!id || id > 72 || turns == null) return null;
    const point = previewCoordinates(game, element, art, border, placed);
    if (!point || placed.some(tile => tile.x === point.x && tile.y === point.y)) return null;
    // A sprite may represent the same terrain as an already used copy.
    const tile = face.id != null && removedIds.includes(face.id) ? { typeId: id } : face;
    return { ...point, turns, tile, artwork, awaitingConfirm };
  }

  function handOwner(game, hand, players) {
    if (!hand) return null;
    const owner = players.find(({ id }) =>
      game.getElementById(`overall_player_board_${id}`)?.contains(hand) ||
      game.getElementById(`player_board_${id}`)?.contains(hand)
    );
    if (owner || !isVisible(hand)) return owner?.id ?? null;

    // Some BGA layouts position the hand over its player panel from a separate container.
    const box = hand.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const panels = players.filter(({ id }) => {
      const panel = game.getElementById(`overall_player_board_${id}`) ??
        game.getElementById(`player_board_${id}`);
      const bounds = panel?.getBoundingClientRect();
      return bounds && x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
    });
    return panels.length === 1 ? panels[0].id : null;
  }

  function readHands(game, placed, preview, tableId) {
    const players = [...game.querySelectorAll('[id^="hand-count-"]')].flatMap(badge => {
      const match = /^hand-count-(\d+)$/.exec(badge.id);
      if (!match || !isVisible(badge)) return [];
      const count = badge.textContent.trim();
      return [{ id: match[1], count: /^\d+$/.test(count) ? Number(count) : null, tile: null }];
    });
    const hand = game.getElementById("handtile0");
    const ownTile = preview?.tile ?? visibleSprite(hand);
    const observedViewer = ownTile ? handOwner(game, hand, players) : null;
    if (observedViewer != null) seatedViewers.set(game, { tableId, id: observedViewer });
    const previous = seatedViewers.get(game);
    // The preview may replace the hand element. Keep using the seat verified on this table.
    const viewer = observedViewer ?? (preview && previous?.tableId === tableId &&
      players.some(player => player.id === previous.id) ? previous.id : null);
    const title = game.getElementById("pagemaintitletext");
    const titleText = title?.textContent.trim().replace(/\s+/g, " ") ?? "";
    const placing = /\b(?:must|have to|need to) place a tile\b/i.test(titleText);
    let active = null;
    if (preview?.awaitingConfirm || (placing && /^you\b/i.test(titleText))) {
      active = viewer;
    } else if (placing) {
      const activeName = players.find(({ id }) => {
        const label = game.getElementById(`player_name_${id}`);
        const name = (label?.querySelector("a") ?? label)?.textContent.trim();
        return name && titleText.startsWith(`${name} `);
      });
      active = activeName?.id ?? null;
    }

    for (const player of players) {
      const own = player.id === viewer ? ownTile : null;
      const shown = player.id === active ? visibleSprite(game.getElementById("title_tile")) : null;
      const tile = own ?? shown;
      // Staging can take the image out of the hand without using the tile or drawing a replacement.
      if (preview && own && player.count === 0) player.count = 1;
      if (player.count === 1 && tile && (tile.id == null || !placed.includes(tile.id))) player.tile = tile;
    }
    return { players, viewer, next: active };
  }

  function peopleOnScoreboard(game) {
    const players = [...game.querySelectorAll('#player_boards [id^="player_name_"]')].flatMap(element => {
      const id = /^player_name_(\d+)$/.exec(element.id)?.[1];
      const label = element.querySelector("a") ?? element;
      const name = label.textContent.trim();
      const color = label.style.color || element.style.color;
      if (!id || !name || !color) return [];
      const display = game.getElementById(`player_score_${id}`);
      const text = display?.textContent.trim();
      return [{ id, name, color, score: /^-?\d+$/.test(text ?? "") ? Number(text) : null }];
    });
    return players.length >= 2 && players.length <= 5 &&
      new Set(players.map(player => player.color)).size === players.length ? players : null;
  }

  function readMeeples(board, positioned, players) {
    if (!players) return null;
    const game = board.ownerDocument;
    const normalizeColor = game.createElement("span").style;
    const bounds = positioned.map(tile => {
      const element = game.getElementById(`tile_${tile.id}`);
      return { tile, element, box: element.getBoundingClientRect() };
    });
    const meeples = [];
    for (const piece of visibleBgaMeeples(game)) {
      const color = [...piece.classList].map(name => /^partisan_([\da-f]{6})$/i.exec(name)?.[1]).find(Boolean);
      normalizeColor.color = color ? `#${color}` : "";
      const player = players.find(player => player.color === normalizeColor.color);
      const box = piece.getBoundingClientRect();
      const centerX = box.left + box.width / 2;
      const centerY = box.top + box.height / 2;
      const parent = piece.closest(".bdtile");
      const [, namedTile, spot] = /^part_(\d+)_(\d+)$/.exec(piece.id) ?? [];
      const anchor = bounds.find(({ element, tile, box }) => parent ? parent === element : namedTile ?
        Number(namedTile) === tile.id : centerX >= box.left && centerX < box.right && centerY >= box.top && centerY < box.bottom);
      const { x = null, y = null, id } = anchor?.tile ?? {};
      const measurable = anchor?.box.width && anchor.box.height && box.width && box.height;
      // Round off subpixel changes from pan and zoom before comparing snapshots.
      const u = measurable ? Math.round(1000 * (centerX - anchor.box.left) / anchor.box.width) / 10 : null;
      const v = measurable ? Math.round(1000 * (centerY - anchor.box.top) / anchor.box.height) / 10 : null;
      const kind = piece.classList.contains("fieldpartisan") ? "field" : "standing";
      // BGA's road spot on the monastery-with-road tile can sit outside the schematic road.
      const featureId = kind === "standing" && Number(namedTile) === id && (id === 66 || id === 67) && spot === "2"
        ? "r0" : undefined;
      meeples.push({ id: piece.id || (id != null ? `tile-${id}` : `unknown-${meeples.length}`),
        playerId: player?.id ?? null, x, y, u, v, kind, featureId });
    }
    return meeples;
  }

  function readScoringPhase(game) {
    const title = game.getElementById("pagemaintitletext")?.textContent.trim() ?? "";
    if ([...game.querySelectorAll(".pointscored")].some(isVisible) ||
        /\b(?:final scoring|end[- ]game scoring|scoring the game)\b/i.test(title)) return "waiting";
    const finished = game.querySelector(".gamestate_gameEnd");
    if (finished || /^(?:end of game|game over|game ended)\b/i.test(title)) return "final";
    const pending = /\b(?:place|play|put)\b.{0,30}\b(?:meeple|partisan|follower)\b/i.test(title);
    return pending ? "pending" : "playing";
  }

  function snapshot(page = document) {
    const game = bgaGameDocument(page);
    // Let a separately injected reader answer when the board is in a cross-origin frame.
    if (!game) return null;
    const replay = isBgaReplay(game) || isBgaReplay(page);
    if (game !== page && game.URL === "about:blank" && !game.querySelector(gameSelector)) return { state: "loading" };
    const board = game.getElementById("map_container");
    const replayTiles = replay && board?.querySelector(".bdtile[id^='tile_'] .tile_art");
    if (!game.querySelector(gameSelector) && !replayTiles) return { state: replay ? "loading" : "other-game" };
    if (!board) return { state: "loading" };

    const boardTiles = [...board.querySelectorAll(".bdtile[id^='tile_']")]
      .filter(element => isVisible(element) && /^tile_\d+$/.test(element.id));
    const placed = boardTiles.map(element => Number(element.id.slice(5)));
    if (!placed.length) return { state: "loading" };

    // BGA uses tile 36 as the standard starter. River replaces it during setup.
    const pile = readDeck(game);
    const discards = readDiscards(game);
    const revealedIds = [...placed, ...discards.flatMap(tile => tile.id == null ? [] : [tile.id])];
    const unsupported = !placed.includes(36) ||
      (pile != null && pile + placed.length > 72) ||
      revealedIds.some(id => id < 1 || id > 72) ||
      ["handtile1", "handtile2"].some(id => visibleSprite(game.getElementById(id)));
    if (unsupported) return { state: "unsupported" };

    const positioned = boardTiles.flatMap((element, index) => {
      const point = coordinates(element.querySelector(":scope > [id^='place_']"));
      if (!point) return [];
      return [{ ...point, id: placed[index], turns: rotation(element.querySelector(":scope > .tile_art")) }];
    });
    const tableId = new URL(game.URL).searchParams.get("table") ??
      new URL(page.URL).searchParams.get("table");
    const preview = readPreview(game, positioned, revealedIds);
    const hands = readHands(game, placed, preview, tableId);
    if (hands.players.some(player => player.count > 1)) return { state: "unsupported" };
    const tileOwners = readTileOwners(game, positioned);
    const players = peopleOnScoreboard(game);
    const featureState = { players, meeples: readMeeples(board, positioned, players), phase: readScoringPhase(game) };
    return {
      state: "ready", tableId, placed, discards,
      board: { placed: positioned, pile, preview, tileOwners, featureState, ...hands }
    };
  }

  return snapshot;
})();

(() => {
  if (!globalThis.chrome?.runtime?.onMessage) return;
  const readerId = crypto.randomUUID();
  let lastSnapshot = "";
  let revision = 0;
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === "clear-carcassonne-fits") {
      clearBgaBadges();
      return;
    }
    if (message?.readerId && message.readerId !== readerId) return;
    if (!["read-carcassonne-table", "show-carcassonne-fits"].includes(message?.type)) return;
    const snapshot = readBgaSnapshot();
    if (message.type === "read-carcassonne-table") {
      // Only a board frame answers a broadcast. A loading shell must not win the race.
      if (snapshot?.state !== "ready" && snapshot?.state !== "unsupported") {
        if (message.statusOnly) reply(snapshot ?? { state: "loading" });
        return;
      }
    } else if (message.readerId !== readerId) {
      return;
    }
    const signature = JSON.stringify(snapshot);
    if (signature !== lastSnapshot) {
      lastSnapshot = signature;
      revision++;
    }
    if (message.type === "read-carcassonne-table") {
      const diagnostics = message.includeDiagnostics ? readBgaDiagnostics() : undefined;
      reply({ ...snapshot, readerId, revision, diagnostics });
    } else if (snapshot?.state === "ready" && message.revision === revision) {
      const game = bgaGameDocument(document);
      const grid = readBgaGrid(game, snapshot.board.placed);
      const inspect = ({ x, y }) => {
        chrome.runtime.sendMessage({
          type: "inspect-carcassonne-square", x, y,
          tableId: snapshot.tableId, readerId, revision: message.revision
        }).catch(() => {});
      };
      const inspectFeature = segment => {
        chrome.runtime.sendMessage({
          type: "inspect-carcassonne-feature", segment,
          tableId: snapshot.tableId, readerId, revision: message.revision
        }).catch(() => {});
      };
      const preview = snapshot.board.preview && findBgaPreviewTile(game);
      const meepleBounds = message.features?.selected.length
        ? visibleBgaMeeples(game).map(piece => piece.getBoundingClientRect()) : [];
      reply(paintBgaBadges(grid, message.badges, inspect, snapshot.board.tileOwners, message.features,
        inspectFeature, preview, meepleBounds));
    } else {
      clearBgaBadges();
      reply(false);
    }
  });
})();
