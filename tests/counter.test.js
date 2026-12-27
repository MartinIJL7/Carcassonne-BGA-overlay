import { tiles, tileById, tileTotal } from "../catalog.js";
import { countTiles } from "../counter.js";
import { tileImage } from "../diagrams.js";
import { analyzePlacement, chanceOfFit, futureDraws, placementState } from "../placement.js";
import { sortTileRows } from "../sorting.js";
import { featureVariants, tileFeatures } from "../feature-catalog.js";
import { featureAt, featurePath } from "../feature-geometry.js";
import { analyzeFeatures, analyzeFeatureView, previewScoreGap, projectedScores, segmentKey } from "../features.js";

const result = document.getElementById("result");
const fixture = document.getElementById("fixture");
const lines = [];
let failures = 0;

function test(name, run) {
  try {
    run();
    lines.push(`PASS ${name}`);
  } catch (error) {
    failures++;
    lines.push(`FAIL ${name}\n     ${error.message}`);
  }
}

function equal(actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function row(count, code) {
  return count.rows.find(entry => entry.tile.code === code);
}

function renderTable({ deck = 71, placed = [36], hand = "", logs = "", upcoming = "" } = {}) {
  fixture.innerHTML = `
    <div class="bgagame-carcassonne">
      <div id="map_container">${placed.map(id => `<div id="tile_${id}" class="bdtile"></div>`).join("")}</div>
      <div id="remainingblock">Tiles left: ${deck}</div>
      ${hand}
      <div id="logs">${logs}</div>
      <div id="replaylogs">${upcoming}</div>
    </div>`;
  return readBgaSnapshot();
}

function sprite(position, attributes = "") {
  return `<div class="tile_art ${attributes.includes("classic") ? "first_edition" : "second_edition"}"
    style="background-position:${position};${attributes.includes("hidden") ? "opacity:0" : ""}"
    ${attributes.includes("hand") ? 'id="handtile0"' : ""}></div>`;
}

function discard(tile = "") {
  return `<div class="log_replayable">Player cannot play and discards ${tile}</div>`;
}

function placementLog(art, name = "MartinIJL", color = "#008000", action = "places a tile") {
  return `<div class="log_replayable"><div class="roundedbox">
    <span class="playername"><span class="playername" style="color:${color}">${name}</span></span>
    ${action} <div class="tile_in_log">${art}</div>
  </div></div>`;
}

const scoringPlayers = [{ id: "10", score: 11 }, { id: "20", score: 18 }];
const point = (id, x, y, turns = 0) => ({ id, x, y, turns });
const meeple = (id, playerId, x, y, featureId) => ({ id, playerId, x, y, featureId });

test("the feature catalog matches all BGA city, road and field edges in all rotations", () => {
  const names = "NESW";
  const shields = [];
  for (const [id, tile] of tileById) {
    for (let turns = 0; turns < 4; turns++) {
      const features = tileFeatures(id, turns);
      for (let side = 0; side < 4; side++) {
        const edge = names[(side - turns + 4) % 4];
        const cities = features.filter(feature => feature.kind === "city" && feature.ports.includes(side));
        const roads = features.filter(feature => feature.kind === "road" && feature.ports.includes(side));
        const fields = features.filter(feature => feature.kind === "field").flatMap(feature => feature.ports)
          .filter(port => Math.floor(port / 2) === side).sort();
        equal(cities.length, Number(tile.cities.some(edges => edges.includes(edge))));
        equal(roads.length, Number(tile.roads.includes(edge)));
        equal(fields, cities.length ? [] : [side * 2, side * 2 + 1]);
      }
    }
    if (tileFeatures(id, 0).some(feature => feature.shields)) shields.push(id);
  }
  equal(shields.sort((a, b) => a - b), [2, 3, 7, 8, 12, 13, 15, 16, 68, 72]);
  equal([featureVariants(7), featureVariants(22)], [[4, 7], [22]]);
});

test("every schematic field, road and city reaches the matching ports on the board", () => {
  const middle = [[50, 1], [99, 50], [50, 99], [1, 50]];
  const halves = [[25, 1], [75, 1], [99, 25], [99, 75], [75, 99], [25, 99], [1, 75], [1, 25]];
  for (const tile of tiles) {
    for (let turns = 0; turns < 4; turns++) {
      for (const feature of tileFeatures(tile.first, turns)) {
        equal(Boolean(featurePath(tile.first, feature.id)), true);
        for (const port of feature.ports) {
          const [u, v] = (feature.kind === "field" ? halves : middle)[port];
          equal([tile.code, turns, port, featureAt(tile.first, turns, u, v, feature.kind === "field" ? "field" : "standing")],
            [tile.code, turns, port, feature.id]);
        }
      }
    }
  }
});

test("fields count two distinct completed cities once each and award the full value to tied farmers", () => {
  const placed = [point(36, 0, 0), point(22, 0, -1, 2), point(62, 1, -1), point(40, 1, 0, 1),
    point(23, 2, -1), point(24, 2, -2, 2), point(25, -1, -1)];
  const farmers = [meeple("red", "10", 0, 0, "f0"), meeple("blue", "20", 1, -1, "f0")];
  const analysis = analyzeFeatures(placed, farmers, scoringPlayers);
  const field = analysis.bySegment.get(segmentKey(0, 0, "f0"));
  equal(field, analysis.bySegment.get(segmentKey(2, -1, "f0")));
  equal([field.completedCities, field.unfinishedCities, field.points, field.controllers], [2, 1, 6, ["10", "20"]]);
  equal([...projectedScores(analysis, scoringPlayers, "playing")], [["10", 17], ["20", 24]]);
  const majority = analyzeFeatures(placed, [...farmers, meeple("red2", "10", 2, -1, "f0")], scoringPlayers);
  equal([...projectedScores(majority, scoringPlayers, "playing")], [["10", 17], ["20", 18]]);
});

test("a field counts a connected unfinished city only once across multiple borders", () => {
  const placed = [point(22, 0, 0, 1), point(4, 1, 0), point(62, 0, 1), point(63, 1, 1)];
  const analysis = analyzeFeatures(placed, [], scoringPlayers);
  const field = analysis.bySegment.get(segmentKey(0, 1, "f0"));
  equal([field.completedCities, field.unfinishedCities, field.points], [0, 1, 0]);
});

test("a farmer can be matched to the only possible field without a usable spot coordinate", () => {
  const farmer = { id: "farmer", playerId: "10", x: 0, y: 0, kind: "field", u: 50, v: 50 };
  equal(featureAt(66, 0, farmer.u, farmer.v, farmer.kind), null);
  const analysis = analyzeFeatures([point(66, 0, 0)], [farmer], scoringPlayers);
  const field = analysis.bySegment.get(segmentKey(0, 0, "f0"));
  equal([analysis.controlKnown, field.controlKnown, [...field.counts]], [true, true, [["10", 1]]]);
});

test("a BGA meeple beside the schematic bend still controls its three-tile road", () => {
  const placed = [point(48, -1, 0, 2), point(36, 0, 0), point(33, 1, 0, 2)];
  // BGA places the standing meeple at this spot on the rotated curve.
  const piece = { id: "part_48_1", playerId: "20", x: -1, y: 0, kind: "standing", u: 35.9, v: 38.2 };
  const analysis = analyzeFeatures(placed, [piece], scoringPlayers);
  const road = analysis.bySegment.get(segmentKey(-1, 0, "r0"));
  equal([analysis.controlKnown, road.controllers, road.points], [true, ["20"], 3]);
  equal([...projectedScores(analysis, scoringPlayers, "playing")], [["10", 11], ["20", 21]]);
});

test("an unresolved farmer only hides control for its candidate fields and leaves known pieces visible", () => {
  const ambiguous = { id: "ambiguous", playerId: "10", x: 0, y: 0, kind: "field", u: 50, v: 10 };
  const analysis = analyzeFeatures([point(36, 0, 0), point(62, 0, 1)], [
    ambiguous, meeple("knight", "10", 0, 0, "c0"), meeple("farmer", "20", 0, 1, "f0")
  ], scoringPlayers);
  const north = analysis.bySegment.get(segmentKey(0, 0, "f0"));
  const south = analysis.bySegment.get(segmentKey(0, 0, "f1"));
  const city = analysis.bySegment.get(segmentKey(0, 0, "c0"));
  equal([analysis.controlKnown, north.controlKnown, south.controlKnown, city.controlKnown], [false, false, false, true]);
  equal([[...south.counts], city.controllers], [[["20", 1]], ["10"]]);
  equal(projectedScores(analysis, scoringPlayers, "playing"), null);
});

test("city caps and village road arms remain distinct while a road loop completes", () => {
  const isolated = analyzeFeatures([point(19, 0, 0), point(57, 2, 0)], [], scoringPlayers);
  equal(isolated.features.filter(feature => feature.kind === "city").length, 2);
  equal(isolated.features.filter(feature => feature.kind === "road").map(road => [road.open, road.points]), [[1, 1], [1, 1], [1, 1]]);
  const loop = [point(48, 0, 0, 3), point(49, 1, 0), point(50, 0, 1, 2), point(51, 1, 1, 1)];
  const analysis = analyzeFeatures(loop, [meeple("red", "10", 0, 0, "r0")], scoringPlayers);
  const road = analysis.bySegment.get(segmentKey(0, 0, "r0"));
  equal([road.complete, road.tiles.size, road.points], [true, 4, 4]);
  equal([...projectedScores(analysis, scoringPlayers, "pending")], [["10", 15], ["20", 18]]);
  equal(projectedScores(analysis, scoringPlayers, "playing"), null);
  equal([...projectedScores(analysis, scoringPlayers, "final")], [["10", 11], ["20", 18]]);

  const detour = analyzeFeatures([point(57, 0, 0), ...loop.slice(1)], [], scoringPlayers);
  const joined = detour.bySegment.get(segmentKey(0, 0, "r0"));
  equal(joined === detour.bySegment.get(segmentKey(0, 0, "r1")), true);
  equal([joined.complete, joined.segments.length, joined.points], [true, 5, 4]);
});

test("city shields and monastery neighbors score at their applicable end-game values", () => {
  const occupied = [meeple("red", "10", 0, 0, "c0"), meeple("blue", "20", 1, -1, "m0")];
  const joined = [point(7, 0, 0), point(22, 0, -1, 2), point(23, -1, 0, 1), point(62, 1, -1)];
  const completed = analyzeFeatures(joined, occupied, scoringPlayers);
  equal([...projectedScores(completed, scoringPlayers, "pending")], [["10", 19], ["20", 21]]);
  const unfinished = analyzeFeatures(joined.filter(tile => tile.id !== 23), occupied, scoringPlayers);
  equal([...projectedScores(unfinished, scoringPlayers, "playing")], [["10", 14], ["20", 21]]);
});

test("the preview gap worsens when the tile gives the opponent more points", () => {
  const scores = new Map([["10", 56], ["20", 53]]);
  const withTile = new Map([["10", 62], ["20", 63]]);
  equal(previewScoreGap(scores, withTile, "10"), { player: "10", isViewer: true, after: -1, change: -4 });
  equal(previewScoreGap(scores, withTile, "20"), { player: "20", isViewer: true, after: 1, change: 4 });
  equal(previewScoreGap(scores, withTile, null), { player: "10", isViewer: false, after: -1, change: -4 });
  equal(previewScoreGap(scores, null, "10"), null);
  equal(previewScoreGap(new Map([...scores, ["30", 52]]), withTile, "10"), null);
});

test("a valid staged tile can close a city and raise farm points without changing current BGA scores", () => {
  const snapshot = { placed: [36], discards: [], board: {
    placed: [point(36, 0, 0)], pile: 69, players: [], viewer: "10", preview: { x: 0, y: -1, turns: 2, tile: { id: 22 } },
    featureState: { players: scoringPlayers, phase: "playing", meeples: [
      meeple("red", "10", 0, 0, "c0"), meeple("blue", "20", 0, 0, "f0")
    ] }
  } };
  const view = () => analyzeFeatureView(snapshot, placementState(snapshot, countTiles(snapshot)));
  equal([...view().scores], [["10", 12], ["20", 18]]);
  equal([...view().previewScores], [["10", 15], ["20", 21]]);
  equal(view().gap, { player: "10", isViewer: true, after: -6, change: 0 });
  equal(view().analysis.bySegment.get(segmentKey(0, 0, "f0")).completedCities, 1);
  snapshot.board.preview.tile = { typeId: 4 };
  equal([view().preview, view().previewScores, view().gap], [true, null, null]);
  snapshot.board.preview.tile.variantId = 7;
  equal([...view().previewScores], [["10", 14], ["20", 18]]);
  snapshot.board.preview.turns = 0;
  equal(view().preview, false);
});

test("the base catalog covers 72 copies in 19 terrain groups", () => {
  equal([tileTotal, tileById.size, tiles.length, tileById.get(36).code], [72, 72, 19, "D"]);
});

test("each tile type has its own illustrated PNG", () => {
  const images = tiles.map(tileImage);
  equal(images.every(image => image.width === 144 && image.src.startsWith("data:image/png;base64,")), true);
  equal(new Set(images.map(image => image.src)).size, 19);
});

test("the first move shows 71 in deck and one on table with 69 in BGA's pile", () => {
  const title = sprite("86.66667% 0%").replace("<div ", '<div id="title_tile" ');
  const count = countTiles(renderTable({ deck: 69, hand: title }));
  equal([count.inDeck, count.onTable, count.unidentified], [71, 1, 0]);
  equal([row(count, "D").minInDeck, row(count, "D").onTable], [3, 1]);
  equal([row(count, "G").minInDeck, row(count, "G").onTable], [3, 0]);
});

test("shield variants share remaining, placement and discard counts within each terrain group", () => {
  for (const [unshielded, shielded] of [[14, 15], [4, 7], [9, 12], [69, 72], [1, 2]]) {
    const group = tileById.get(unshielded);
    equal(tileById.get(shielded) === group, true);
    const count = countTiles({ placed: [36, shielded], discards: [{ id: unshielded }] });
    const combined = row(count, group.code);
    equal([combined.onTable, combined.minInDeck, combined.maxInDeck], [1, group.total - 2, group.total - 2]);
  }
  equal(tileById.get(69) === tileById.get(1), false);
});

test("the table view reads the placed tiles inside BGA's game iframe", () => {
  renderTable({ deck: 68, placed: [36, 66] });
  const gameMarkup = fixture.innerHTML;
  const frame = document.createElement("iframe");
  frame.id = "gameIframe";
  fixture.replaceChildren(frame);
  equal(readBgaSnapshot().state, "loading");
  frame.contentDocument.body.innerHTML = gameMarkup;
  const count = countTiles(readBgaSnapshot());
  equal([count.inDeck, count.onTable, row(count, "A").onTable], [70, 2, 1]);
});

test("a drawn tile stays in deck until it is placed", () => {
  const hand = sprite("6.66667% 44.4444%", "hand");
  const drawn = countTiles(renderTable({ deck: 70, hand }));
  const placed = countTiles(renderTable({ deck: 70, placed: [36, 66], hand }));
  equal([drawn.inDeck, row(drawn, "A").minInDeck, row(drawn, "A").onTable], [71, 2, 0]);
  equal([placed.inDeck, row(placed, "A").minInDeck, row(placed, "A").onTable], [70, 1, 1]);
});

test("a discard reduces the deck count without increasing the on-table count", () => {
  const hand = sprite("6.66667% 44.4444%", "hand");
  const drawn = countTiles(renderTable({ deck: 70, hand }));
  const discarded = countTiles(renderTable({ deck: 70, logs: discard(sprite("6.66% 44.44%")) }));
  equal([drawn.inDeck, discarded.inDeck, discarded.onTable, row(discarded, "A").minInDeck], [71, 70, 1, 1]);
});

test("the original art groups physical copies without collapsing distinct discards", () => {
  const classic = sprite("4.54545% 33.3333%", "classic");
  const count = countTiles(renderTable({ deck: 69, logs: discard(classic) + discard(classic) }));
  equal([row(count, "B").onTable, row(count, "B").minInDeck, count.unidentified], [0, 2, 0]);
});

test("unidentified removals produce exact totals and bounded counts by type", () => {
  const count = countTiles(renderTable({ deck: 69, logs: discard() }));
  const d = row(count, "D");
  equal([count.inDeck, count.onTable, count.unidentified, d.minInDeck, d.maxInDeck], [70, 1, 1, 2, 3]);
});

test("future replay log entries do not affect the current count", () => {
  const future = discard(sprite("6.66667% 44.4444%"));
  const count = countTiles(renderTable({ hand: sprite("6.66667% 44.4444%", "hand hidden"), upcoming: future }));
  equal([row(count, "A").minInDeck, count.onTable], [2, 1]);
});

test("rebuilding after moving backward clears later discards", () => {
  const later = countTiles(renderTable({ deck: 70, logs: discard(sprite("6.66667% 44.4444%")) }));
  const earlier = countTiles(renderTable());
  equal([row(later, "A").minInDeck, row(earlier, "A").minInDeck], [1, 2]);
});

test("the counter works when the BGA pile number is unavailable", () => {
  const count = countTiles(renderTable({ deck: "unavailable", placed: [36, 66] }));
  equal([count.inDeck, count.onTable, row(count, "A").minInDeck], [70, 2, 1]);
});

test("duplicate modern entries only count once", () => {
  const count = countTiles({
    placed: [36, 36],
    discards: [{ id: 36 }, { id: 66 }, { id: 66 }]
  });
  equal([count.inDeck, count.onTable, row(count, "A").minInDeck], [70, 1, 1]);
});

test("an empty deck forces all per-type remaining counts to zero", () => {
  const count = countTiles({ placed: [...tileById.keys()], discards: [] });
  equal(count.rows.every(entry => entry.minInDeck === 0 && entry.maxInDeck === 0), true);
});

test("an empty BGA pile can still leave tiles in hand", () => {
  const placed = [...tileById.keys()].filter(id => id !== 66 && id !== 67);
  const count = countTiles(renderTable({ deck: 0, placed }));
  equal([count.inDeck, count.onTable, row(count, "A").minInDeck], [2, 70, 2]);
});

test("expanded tile inventories and visible extra hand slots are unsupported", () => {
  equal(renderTable({ placed: [110] }).state, "unsupported");
  equal(renderTable({ deck: 87 }).state, "unsupported");
  equal(renderTable({ hand: sprite("6.66% 44.44%", "hand").replace("handtile0", "handtile1") }).state, "unsupported");
});

test("the count columns sort both ways and the initial layout is alphabetical", () => {
  const { rows } = countTiles({ placed: [36, 66, 67], discards: [] });
  const first = (column, ascending) => sortTileRows(rows, column, ascending)[0].tile.code;
  equal(first(null, false), "I");
  equal([first("in-deck", true), first("in-deck", false)], ["A", "V"]);
  equal([first("on-table", true), first("on-table", false)], ["I", "A"]);
});

function analyzed(snapshot) {
  return analyzePlacement(snapshot, countTiles(snapshot));
}

function stockFixture(pile = 8) {
  const players = [
    { id: "opponent", count: 1, tile: { id: 40 } },
    { id: "viewer", count: 1, tile: { id: 37 } }
  ];
  const inStock = [22, 68, 41, 42, 43, 48, 49, 62].slice(0, pile);
  const kept = new Set([36, 37, 40, ...inStock]);
  return {
    placed: [36],
    discards: [...tileById.keys()].filter(id => !kept.has(id)).map(id => ({ id })),
    board: {
      placed: [{ id: 36, x: 0, y: 0, turns: 0 }],
      players, pile, viewer: "viewer", next: "opponent"
    }
  };
}

test("the 270° board sample changes the terrain needed by its shaded square", () => {
  fixture.innerHTML = `
    <div class="bgagame-carcassonne">
      <div id="map_container">
        <div class="bdtile" id="tile_36">
          <div class="tile_art second_edition"></div><div id="place_0x0"></div>
        </div>
        <div id="tile_6" class="bdtile" style="top:-89px;left:445px">
          <div id="tile_art_6" class="tile_art second_edition" style="background-position:33.3333% 0%;transform:rotate(270deg)"></div>
          <div id="place_5x-1"></div>
        </div>
        <div id="place_5x-2" class="place" style="top:-178px;left:445px;opacity:1"></div>
      </div>
      <div id="remainingblock">8 tiles remaining</div>
      <div id="pagemaintitletext"><span>Opponent</span> must place a tile</div>
      <div id="player_board_10"><div id="player_name_10">Opponent</div><div id="hand-count-10" class="tile-back-icon">1</div></div>
      <div id="player_board_20">
        <div id="player_name_20">Viewer</div><div id="hand-count-20" class="tile-back-icon">1</div>
        <div id="handtile0" class="handtile second_edition" style="background-position:86.6667% 33.3333%;opacity:1"></div>
      </div>
    </div>`;
  const snapshot = readBgaSnapshot();
  equal(snapshot.board.placed[1], { x: 5, y: -1, id: 6, turns: 3 });
  equal([snapshot.board.viewer, snapshot.board.next, snapshot.board.pile], ["20", "10", 8]);
  equal(snapshot.board.players.map(player => [player.count, player.tile?.id ?? null]), [[1, null], [1, 62]]);

  snapshot.board.players = [];
  snapshot.discards = [...tileById.keys()].filter(id => ![36, 6, 40, 62, 68].includes(id)).map(id => ({ id }));
  const fitsAboveTile = () => analyzed(snapshot).find(badge => badge.x === 5 && badge.y === -2).min;
  equal(fitsAboveTile(), 2);
  snapshot.board.placed[1].turns = 0;
  equal(fitsAboveTile(), 1);
});

test("the starter produces four orthogonal badges without any BGA placement elements", () => {
  equal(analyzed(stockFixture()).map(({ x, y }) => [x, y]), [[0, -1], [1, 0], [0, 1], [-1, 0]]);
});

test("the modern table shell recognizes a Carcassonne iframe without an ID", () => {
  const page = document.implementation.createHTMLDocument("Standalone table shell");
  page.body.innerHTML = '<iframe></iframe><iframe src="https://boardgamearena.com/10/carcassonne?table=1"></iframe>';
  equal(findBgaGameFrame(page) === page.body.lastElementChild, true);
});

test("the current table replay route identifies both a replay page and an embedded replay board", () => {
  const page = document.implementation.createHTMLDocument();
  const path = "https://boardgamearena.com/tablereplay?version=261224-1011&table=1";
  page.body.innerHTML = `<iframe></iframe><iframe src="${path}"></iframe>`;
  equal(findBgaGameFrame(page)?.src, path);
  equal(isBgaReplay({ URL: path }), true);
  equal(isBgaReplay({ URL: "https://boardgamearena.com/archive/replay/261224-1011/?table=1" }), true);
  equal(isBgaReplay({ URL: "https://boardgamearena.com/10/carcassonne?table=1" }), false);
});

test("two fits among eight unknown tiles over four draws is about 79%", () => {
  equal(Math.round(chanceOfFit(8, 2, 4) * 100), 79);
  equal(futureDraws(7, ["opponent", "viewer"], "opponent", "viewer"), 3);
  equal(futureDraws(7, ["opponent", "viewer"], "viewer", "viewer"), 4);
  equal(futureDraws(7, ["one", "two", "three"], "two", "one"), 2);
});

test("a fitting pre-dealt tile counts once and is outside the pool of future draws", () => {
  const [badge] = analyzed(stockFixture());
  equal([badge.min, badge.max, badge.probability.map(p => Math.round(p * 100))], [3, 3, [79, 79]]);
  equal(badge.matches, [
    { code: "C", min: 1, max: 1, turns: 0, probability: [0.5, 0.5] },
    { code: "D", min: 1, max: 1, turns: 2, probability: [0, 0] },
    { code: "E", min: 1, max: 1, turns: 2, probability: [0.5, 0.5] }
  ]);
});

test("per-type odds use only unknown copies when another copy is already held", () => {
  const badge = badgeAt(analyzed(stockFixture()), 1, 0);
  const { min, max, probability } = badge.matches.find(match => match.code === "U");
  equal([min, max, formatDrawOdds(probability)], [4, 4, "93%"]);
});

test("draw odds labels keep ranges and distinguish near certainty from certainty", () => {
  equal([null, [0, 0], [0.001, 0.002], [0.48, 0.995], [1, 1]].map(formatDrawOdds),
    ["", "0%", "<1%", "48%–>99%", "100%"]);
});

test("a hidden opponent hand adds to the unknown pool but adds no future draw", () => {
  const snapshot = stockFixture();
  snapshot.board.players[0].tile = null;
  const [badge] = analyzed(snapshot);
  equal([badge.min, badge.max, Math.round(badge.probability[0] * 100)], [3, 3, 72]);
  equal(formatDrawOdds(badge.matches.find(match => match.code === "E").probability), "44%");
});

test("an unidentified discard produces joint fit and probability bounds", () => {
  const snapshot = stockFixture();
  snapshot.discards[snapshot.discards.findIndex(tile => tile.id === 23)] = {};
  const [badge] = analyzed(snapshot);
  equal([badge.min, badge.max, badge.probability.map(p => Math.round(p * 100))], [3, 4, [79, 93]]);
  equal(badge.matches.map(({ code, min, max, probability }) => [code, min, max, formatDrawOdds(probability)]),
    [["C", 0, 1, "0%–50%"], ["D", 1, 1, "0%"], ["E", 1, 2, "50%–79%"]]);
});

test("zero future draws give zero odds even when a held copy fits", () => {
  const [badge] = analyzed(stockFixture(0));
  equal([badge.min, badge.max, badge.probability], [1, 1, [0, 0]]);
});

test("a newly placed adjacent tile reduces the fits and can end a draw opportunity", () => {
  const snapshot = stockFixture();
  snapshot.placed.push(41);
  snapshot.board.placed.push({ id: 41, x: 1, y: -1, turns: 1 });
  snapshot.board.pile--;
  const badges = analyzed(snapshot);
  const sharedSquare = badges.filter(badge => badge.x === 0 && badge.y === -1);
  equal(sharedSquare.map(badge => [badge.min, badge.max, badge.probability]), [[1, 1, [0, 0]]]);
  equal(badges.some(badge => badge.x === 1 && badge.y === -1), false);

  snapshot.discards.push({ id: 37 });
  snapshot.board.players[1].tile = { id: 42 };
  snapshot.board.pile--;
  const blocked = analyzed(snapshot).find(badge => badge.x === 0 && badge.y === -1);
  equal([blocked.min, blocked.max], [0, 0]);
  equal(blocked.matches, []);
});

test("an unknown turn keeps the count and omits the probability", () => {
  const snapshot = stockFixture();
  snapshot.board.next = null;
  const [badge] = analyzed(snapshot);
  equal([badge.min, badge.max, badge.probability], [3, 3, null]);
  equal(badge.matches.map(match => match.probability), [null, null, null]);
});

function badgeAt(badges, x, y) {
  return badges.find(badge => badge.x === x && badge.y === y);
}

test("a staged tile uses the held copy once across the whole board", () => {
  const snapshot = stockFixture();
  snapshot.board.next = "viewer";
  const live = analyzed(snapshot);
  snapshot.board.preview = { x: 0, y: -1, turns: 2, tile: { id: 37 } };
  const staged = analyzed(snapshot);
  equal(staged.filter(badge => badge.preview).map(({ x, y }) => [x, y]),
    [[1, 0], [0, 1], [-1, 0], [0, -2], [1, -1], [-1, -1]]);
  equal(badgeAt(staged, 0, -1), undefined);
  const liveRoad = badgeAt(live, 1, 0);
  const stagedRoad = badgeAt(staged, 1, 0);
  equal([stagedRoad.min, stagedRoad.max, stagedRoad.probability],
    [liveRoad.min - 1, liveRoad.max - 1, liveRoad.probability]);
  equal(liveRoad.matches.find(match => match.code === "D").probability, [0, 0]);
  equal(stagedRoad.matches.some(match => match.code === "D"), false);
  equal(stagedRoad.matches, liveRoad.matches.filter(match => match.code !== "D"));
  const east = badgeAt(staged, 1, -1);
  equal([east.min, east.max, east.probability, east.matches.some(match => match.code === "D")],
    [6, 6, [1, 1], false]);
  equal([countTiles(snapshot).onTable, countTiles(snapshot).inDeck], [1, 10]);
});

test("rotating and moving a preview update the fits, and cancelling restores the live board", () => {
  const snapshot = stockFixture();
  snapshot.discards = snapshot.discards.filter(tile => tile.id !== 69).concat({ id: 37 });
  snapshot.board.players[1].tile = { id: 69 };
  const live = analyzed(snapshot);
  snapshot.board.preview = { x: 0, y: -1, turns: 1, tile: { id: 69 } };
  const north = () => badgeAt(analyzed(snapshot), 0, -2);
  equal(north().matches.some(match => match.code === "C"), true);
  equal(north().matches.some(match => match.code === "B"), false);
  snapshot.board.preview.turns = 2;
  equal(north().matches.some(match => match.code === "C"), false);
  equal(north().matches.some(match => match.code === "B"), true);
  snapshot.board.preview.y = 1;
  equal(badgeAt(analyzed(snapshot), 0, 2).preview, true);
  equal(north(), undefined);
  snapshot.board.preview = null;
  equal(analyzed(snapshot), live);
});

test("a classic staged tile uses one copy of its terrain type, even if its representative ID is on the board", () => {
  const snapshot = stockFixture();
  snapshot.board.viewer = null;
  snapshot.board.players[1].tile = null;
  snapshot.board.preview = { x: 0, y: -1, turns: 2, tile: { typeId: 36 } };
  const staged = badgeAt(analyzed(snapshot), 1, -1);
  equal([staged.preview, staged.min, staged.max, staged.probability], [true, 6, 6, null]);
  equal(staged.matches.some(match => match.code === "D"), false);
});

test("the confirm button and staged tile identify a preview on a zoomed board", () => {
  fixture.innerHTML = `
    <div class="bgagame-carcassonne">
      <div id="map_container" style="position:relative;width:400px;height:370px;transform:scale(.75)">
        <div id="tile_36" class="bdtile" style="position:absolute;left:160px;top:160px;width:89px;height:89px">
          <div class="tile_art second_edition"></div><div id="place_0x0"></div>
        </div>
        <div style="position:absolute;inset:0">
          <div id="tile_current" class="bdtile" style="position:absolute;left:160px;top:71px;width:89px;height:89px">
            <div class="tile_art second_edition" style="background-position:26.6667% 22.2222%;transform:rotate(180deg)"></div>
            <div id="tile_border_current" class="tile_border"></div>
          </div>
        </div>
      </div>
      <button type="button" id="action_confirm" class="action-button bgabutton bgabutton_blue" style="display:none">Confirm Tile Placement</button>
      <div id="remainingblock">69 tiles remaining</div>
      <div id="player_board_10"><div id="hand-count-10" class="tile-back-icon">1</div></div>
      <div id="player_board_20">
        <div id="hand-count-20" class="tile-back-icon">0</div>
        <div id="handtile0" class="handtile second_edition" style="display:none"></div>
      </div>
    </div>`;
  equal(readBgaSnapshot().board.preview, null);
  const confirm = fixture.querySelector("#action_confirm");
  confirm.style.display = "inline-block";
  const staged = readBgaSnapshot();
  equal(staged.placed, [36]);
  equal(staged.board.preview, { x: 0, y: -1, turns: 2, tile: { id: 37 }, artwork: { id: 37 }, awaitingConfirm: true });
  equal([staged.board.viewer, staged.board.next, staged.board.players[1].count], ["20", "20", 1]);
  fixture.querySelector("#handtile0").remove();
  equal(readBgaSnapshot().board.viewer, "20");
  const current = fixture.querySelector("#tile_current");
  current.style.top = "150px";
  equal(readBgaSnapshot().board.preview, null);
  current.style.top = "71px";
  current.id = "tile_37";
  current.insertAdjacentHTML("beforeend", '<div id="place_0x-1"></div>');
  const committed = readBgaSnapshot();
  equal(committed.placed, [36, 37]);
  equal(committed.board.preview, null);
  equal(analyzed(committed).some(badge => badge.preview), false);
});

test("an already visible trial on the opponent's turn previews your tile and keeps the opponent next", () => {
  fixture.innerHTML = `
    <div class="bgagame-carcassonne">
      <div id="map_container" style="position:relative;width:400px;height:370px">
        <div id="tile_36" class="bdtile" style="position:absolute;left:160px;top:160px;width:89px;height:89px">
          <div class="tile_art second_edition"></div><div id="place_0x0"></div>
        </div>
        <div id="place_0x-1" class="place"></div>
        <div id="place_1x0" class="place"></div>
        <div id="tile_current" class="bdtile" style="position:absolute;left:160px;top:71px;width:89px;height:89px">
          <div class="tile_art second_edition" style="background-position:26.6667% 22.2222%;transform:rotate(180deg)"></div>
        </div>
      </div>
      <div id="remainingblock">7 tiles remaining</div>
      <div id="pagemaintitletext">Opponent must place a tile</div>
      <div id="title_tile" class="tile_art second_edition" style="background-position:46.6667% 22.2222%"></div>
      <div id="player_board_10"><div id="player_name_10">Opponent</div><div id="hand-count-10">1</div></div>
      <div id="player_board_20">
        <div id="hand-count-20">1</div>
        <div id="handtile0" class="handtile second_edition" style="background-position:26.6667% 22.2222%"></div>
      </div>
    </div>`;
  const trial = readBgaSnapshot();
  equal(trial.board.preview, { x: 0, y: -1, turns: 2, tile: { id: 37 }, artwork: { id: 37 }, awaitingConfirm: false });
  const { viewer, next, pile, players } = trial.board;
  equal([viewer, next, players.map(player => player.tile?.id)], ["20", "10", [40, 37]]);
  equal(futureDraws(pile, players.map(player => player.id), next, viewer), 3);
  equal(analyzed(trial).filter(badge => badge.preview).length, 6);

  const current = fixture.querySelector("#tile_current");
  current.style.display = "none";
  equal(readBgaSnapshot().board.preview, null);
  current.style.display = "block";
  current.style.left = "249px";
  current.style.top = "160px";
  current.querySelector(".tile_art").style.transform = "rotate(0deg)";
  const moved = readBgaSnapshot().board.preview;
  equal([moved.x, moved.y, moved.turns], [1, 0, 0]);
});

test("a trial at BGA's rendered position ignores its duplicated starter marker", () => {
  fixture.innerHTML = `
    <div class="bgagame-carcassonne" style="position:relative">
      <div id="map_container" style="position:relative;width:900px;height:680px;transform:scale(.545);transform-origin:top left">
        <div id="tile_36" class="bdtile" style="position:absolute;left:0;top:0;width:89px;height:89px">
          <div class="tile_art second_edition"></div><div id="place_0x0"></div>
        </div>
        <div id="tile_62" class="bdtile" style="position:absolute;left:534px;top:178px;width:89px;height:89px">
          <div class="tile_art second_edition"></div><div id="place_6x2"></div>
        </div>
      </div>
      <div id="current_tile_container" style="position:absolute;left:0;top:0;transform:scale(.545);transform-origin:top left">
        <div id="tile_current" class="bdtile" style="position:absolute;left:534px;top:267px;width:89px;height:89px">
          <div id="tile_art_current" class="tile_art second_edition" style="background-position:100% 33.3333%"></div>
          <div id="tile_border_current" class="tile_border" style="position:absolute;inset:0"></div>
          <div id="place_0x0"></div>
        </div>
      </div>
      <div id="remainingblock">68 tiles remaining</div>
      <div id="pagemaintitletext">Opponent must place a tile</div>
      <div id="player_board_10"><div id="player_name_10">Opponent</div><div id="hand-count-10">1</div></div>
      <div id="player_board_20">
        <div id="hand-count-20">1</div>
        <div id="handtile0" class="handtile second_edition" style="background-position:100% 33.3333%"></div>
      </div>
    </div>`;
  const snapshot = readBgaSnapshot();
  equal([snapshot.board.preview.x, snapshot.board.preview.y], [6, 3]);
  const badges = analyzed(snapshot);
  equal(badges.filter(badge => badge.preview).length, 10);
  equal(badges.some(badge => badge.x === 6 && badge.y === 3), false);
  equal(badgeAt(badges, 6, 4).preview, true);
});

test("a visible trial in another map layer can use a sprite that represents a used copy", () => {
  fixture.innerHTML = `
    <div class="bgagame-carcassonne" style="position:relative">
      <div id="map_container" style="position:relative;width:400px;height:370px;transform:scale(.75);transform-origin:top left">
        <div id="tile_36" class="bdtile" style="position:absolute;left:160px;top:160px;width:89px;height:89px">
          <div class="tile_art second_edition"></div><div id="place_0x0"></div>
        </div>
      </div>
      <div style="position:absolute;inset:0;transform:scale(.75);transform-origin:top left">
        <div id="waiting-preview" style="position:absolute;left:160px;top:71px;width:89px;height:89px">
          <div id="tile_art_current" class="tile_art second_edition" style="background-position:20% 22.2222%;transform:rotate(180deg)"></div>
          <div id="tile_border_current" class="tile_border" style="position:absolute;inset:0"></div>
        </div>
      </div>
      <div id="remainingblock">69 tiles remaining</div>
      <div id="pagemaintitletext">Opponent must place a tile</div>
      <div id="player_board_10"><div id="player_name_10">Opponent</div><div id="hand-count-10">1</div></div>
      <div id="player_board_20">
        <div id="hand-count-20">1</div>
        <div id="handtile0" class="handtile second_edition" style="background-position:20% 22.2222%"></div>
      </div>
    </div>`;
  const snapshot = readBgaSnapshot();
  equal(snapshot.board.preview, { x: 0, y: -1, turns: 2, tile: { typeId: 36 }, artwork: { id: 36 }, awaitingConfirm: false });
  equal(analyzed(snapshot).filter(badge => badge.preview).length, 6);

  fixture.querySelector("#tile_art_current").style.backgroundPosition = "33.3333% 0%";
  const conflicting = readBgaSnapshot();
  equal(conflicting.board.preview.artwork, { id: 6 });
  equal(analyzed(conflicting).some(badge => badge.preview), false);
});

test("ownership uses exact second-edition placement entries from the current log", () => {
  const placement = placementLog(sprite("93.33333333333333% 11.11111111111111%"));
  const conflict = sprite("86.6667% 11.1111%");
  renderTable({
    deck: 63,
    placed: [36, 31, 30, 23, 22, 66, 62, 64],
    logs: placement + placement +
      placementLog(conflict) + placementLog(conflict, "Opponent", "#ad2328") + placementLog(conflict) +
      placementLog(sprite("40% 11.1111%"), "Opponent", "#ad2328") +
      placementLog(sprite("45.4545% 0%", "classic")) +
      placementLog(sprite("6.6667% 44.4444%"), "MartinIJL", "#008000", "cannot play and discards") +
      placementLog(sprite("20% 22.2222%")) +
      placementLog(sprite("86.6667% 33.3333%", "hidden")) +
      placementLog(sprite("100% 11.1111%")),
    upcoming: placementLog(sprite("100% 33.3333%"))
  });
  [...fixture.querySelectorAll(".bdtile")].forEach((tile, x) => {
    tile.insertAdjacentHTML("beforeend", `<div id="place_${x}x0"></div>`);
  });
  equal(readBgaSnapshot().board.tileOwners, [
    { id: 31, x: 1, y: 0, color: "rgb(0, 128, 0)" },
    { id: 23, x: 3, y: 0, color: "rgb(173, 35, 40)" }
  ]);
});

test("ownership dots follow the board and replay steps even when there are no fit badges", () => {
  fixture.innerHTML = `
    <div class="bgagame-carcassonne">
      <div id="map_container" style="position:relative;width:625px;height:370px;transform-origin:top left">
        <div id="tile_36" class="bdtile" style="position:absolute;left:0;top:0;width:89px;height:89px">
          <div class="tile_art second_edition"></div><div id="place_0x0"></div>
        </div>
        <div id="tile_31" class="bdtile" style="position:absolute;left:445px;top:0;width:89px;height:89px">
          <div class="tile_art second_edition" style="background-position:93.3333% 11.1111%;transform:rotate(270deg)"></div>
          <div id="place_5x0"></div>
        </div>
      </div>
      <div id="logs">${placementLog('<div class="tile_art second_edition" style="background-position:93.33333333333333% 11.11111111111111%;transform:rotate(270deg)"></div>')}</div>
    </div>`;
  const tile = fixture.querySelector("#tile_31");
  const paint = () => {
    const { placed, tileOwners } = readBgaSnapshot().board;
    return paintBgaBadges(readBgaGrid(document, placed), [], undefined, tileOwners);
  };
  const dots = () => [...fixture.querySelectorAll("[data-carcassonne-tile-owner]")];
  equal(paint(), true);
  paint();
  equal(dots().map(dot => [dot.dataset.carcassonneTileOwner, dot.style.backgroundColor]), [["31", "rgb(0, 128, 0)"]]);
  const checkCorner = () => {
    const dot = dots()[0].getBoundingClientRect();
    const { x, y, width, height } = tile.getBoundingClientRect();
    const centerX = dot.x + dot.width / 2;
    const centerY = dot.y + dot.height / 2;
    equal([Math.round(100 * (centerX - x) / width), Math.round(100 * (centerY - y) / height)], [86, 86]);
    equal(tile.contains(document.elementFromPoint(centerX, centerY)), true);
  };
  checkCorner();
  tile.parentElement.style.transform = "translate(10px, 30px) scale(.8)";
  checkCorner();

  tile.style.display = "none";
  equal([paint(), dots().length], [false, 0]);
  tile.style.display = "";
  equal([paint(), dots().length], [true, 1]);
  clearBgaBadges();
  equal(dots().length, 0);
});

test("board badges stay visible over hidden and missing squares and keep native highlights clickable", () => {
  fixture.innerHTML = `
    <div id="map_container" style="position:relative;width:400px;height:400px;transform-origin:top left">
      <div id="tile_36" class="bdtile" style="position:absolute;left:160px;top:160px;width:89px;height:89px"></div>
      <div id="place_0x-1" class="place" style="position:absolute;left:160px;top:71px;width:89px;height:89px"></div>
      <div id="place_1x0" class="place" style="display:none"></div>
    </div>`;
  const snapshot = stockFixture();
  const grid = readBgaGrid(document, snapshot.board.placed);
  const badges = analyzed(snapshot);
  badges[1] = { x: 1, y: 0, min: 0, max: 0, probability: [0, 0], preview: true };
  paintBgaBadges(grid, badges);
  paintBgaBadges(grid, badges);
  const layer = fixture.querySelector("[data-carcassonne-fit-layer]");
  const label = layer.children[0];
  const square = document.getElementById("place_0x-1");
  equal([layer.childElementCount, square.childElementCount, label.textContent], [4, 0, "379%"]);
  equal([layer.children[1].textContent, getComputedStyle(layer.children[1]).visibility], ["0", "visible"]);
  equal(layer.children[1].style.outlineStyle, "dashed");
  equal(getComputedStyle(label).pointerEvents, "none");
  const initialBox = label.getBoundingClientRect();
  const hit = document.elementFromPoint(initialBox.x + initialBox.width / 2, initialBox.y + initialBox.height / 2);
  equal(hit === square, true);

  grid.parent.style.transform = "translate(10px, 30px) scale(.8)";
  const tileBox = square.getBoundingClientRect();
  const badgeBox = label.getBoundingClientRect();
  equal(Math.round(tileBox.x + tileBox.width / 2 - badgeBox.x - badgeBox.width / 2), 0);
  equal(Math.round(tileBox.y + tileBox.height / 2 - badgeBox.y - badgeBox.height / 2), 0);
  clearBgaBadges();
  equal(fixture.querySelector("[data-carcassonne-fit-layer]"), null);
});

test("Shift-clicking the count inspects the square without dispatching BGA's placement click", () => {
  fixture.innerHTML = `
    <div id="map_container" style="position:relative;width:400px;height:370px">
      <div id="tile_36" class="bdtile" style="position:absolute;left:160px;top:160px;width:89px;height:89px"></div>
      <div id="place_0x-1" class="place" style="position:absolute;left:160px;top:71px;width:89px;height:89px"></div>
    </div>`;
  const snapshot = stockFixture();
  const inspected = [];
  paintBgaBadges(readBgaGrid(document, snapshot.board.placed), analyzed(snapshot), ({ x, y }) => {
    inspected.push([x, y]);
  });
  const square = document.getElementById("place_0x-1");
  let nativePresses = 0;
  let nativeClicks = 0;
  square.addEventListener("pointerdown", () => nativePresses++);
  square.addEventListener("click", () => nativeClicks++);
  const number = fixture.querySelector("[data-carcassonne-fit]").firstElementChild;
  const box = number.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const pointer = (kind, clientX, shiftKey = false) => square.dispatchEvent(new PointerEvent(kind, {
    bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: kind === "pointerdown" ? 1 : 0,
    clientX, clientY: y, shiftKey, detail: kind === "click" ? 1 : 0
  }));
  const clickAt = (clientX, shiftKey) => {
    pointer("pointerdown", clientX, shiftKey);
    pointer("pointerup", clientX);
    pointer("click", clientX);
  };
  clickAt(x, false);
  clickAt(x, true);
  clickAt(square.getBoundingClientRect().left + 1, true);
  equal([nativePresses, nativeClicks, inspected], [2, 2, [[0, -1]]]);

  clearBgaBadges();
  clickAt(x, true);
  equal([nativePresses, nativeClicks, inspected], [3, 3, [[0, -1]]]);
});

function renderScoringBoard() {
  fixture.innerHTML = `
    <div class="bgagame-carcassonne">
      <div id="player_boards">
        <div id="player_name_10"><a style="color: #ff0000">Red</a></div><span id="player_score_10">5</span>
        <div id="player_name_20"><a style="color: #0000ff">Blue</a></div><span id="player_score_20">7</span>
      </div>
      <div id="pagemaintitletext">Red must place a tile</div>
      <div id="map_container" style="position:relative;width:240px;height:210px;transform:scale(.75)">
        <div class="bdtile" id="tile_36" style="position:absolute;left:25px;top:100px;width:89px;height:89px">
          <div class="tile_art first_edition"></div><div id="place_0x0"></div>
          <div id="city-piece" class="partisan partisanboard partisan_ff0000" style="position:absolute;left:34px;top:4px;width:20px;height:20px"></div>
          <div id="field-piece" class="partisan partisanboard partisan_0000ff fieldpartisan" style="position:absolute;left:6px;top:21px;width:20px;height:20px"></div>
        </div>
        <div class="bdtile" id="tile_22" style="display:none;position:absolute;left:25px;top:11px;width:89px;height:89px">
          <div class="tile_art first_edition" style="transform:rotate(180deg)"></div><div id="place_0x-1"></div>
        </div>
        <div class="partisan partisan_00ff00" style="position:absolute;left:50px;top:150px"></div>
      </div>
      <div id="logs"><span class="partisan partisanboard partisan_00ff00">Past piece</span></div>
    </div>`;
}

test("the BGA reader follows placed meeples, the scoreboard and scoring phases in either direction", () => {
  renderScoringBoard();
  const score = () => {
    const snapshot = readBgaSnapshot();
    return analyzeFeatureView(snapshot, placementState(snapshot, countTiles(snapshot)));
  };
  equal([...score().scores], [["10", 6], ["20", 7]]);
  const field = fixture.querySelector("#field-piece");
  const fieldBounds = field.getBoundingClientRect();
  // BGA can render pieces in a separate map layer. Their visible centers still
  // resolve to the underlying rotated tile and its local feature.
  fixture.querySelector(".bgagame-carcassonne").appendChild(field);
  Object.assign(field.style, { position: "fixed", left: `${fieldBounds.left}px`, top: `${fieldBounds.top}px`,
    width: `${fieldBounds.width}px`, height: `${fieldBounds.height}px` });
  equal([...score().analysis.bySegment.get(segmentKey(0, 0, "f0")).counts], [["20", 1]]);
  const cap = fixture.querySelector("#tile_22");
  const title = fixture.querySelector("#pagemaintitletext");
  const city = fixture.querySelector("#city-piece");
  cap.style.display = "block";
  title.textContent = "Red may place a partisan";
  equal([...score().scores], [["10", 9], ["20", 10]]);

  title.textContent = "Blue must place a tile";
  fixture.querySelector("#player_score_10").textContent = 9;
  city.style.display = "none";
  equal([...score().scores], [["10", 9], ["20", 10]]);
  const map = fixture.querySelector("#map_container");
  map.insertAdjacentHTML("beforeend", '<div class="pointscored">+3</div>');
  fixture.querySelector("#player_score_20").textContent = 10;
  equal(score().scores, null);
  map.querySelector(".pointscored").remove();
  const game = fixture.querySelector(".bgagame-carcassonne");
  game.classList.add("gamestate_gameEnd");
  title.textContent = "Red and Blue finished";
  equal([...score().scores], [["10", 9], ["20", 10]]);

  game.classList.remove("gamestate_gameEnd");
  cap.style.display = "none";
  title.textContent = "Red must place a tile";
  city.style.display = "block";
  fixture.querySelector("#player_score_10").textContent = 5;
  fixture.querySelector("#player_score_20").textContent = 7;
  equal([...score().scores], [["10", 6], ["20", 7]]);
});

test("the BGA reader retains other meeples when one has an unknown color", () => {
  renderScoringBoard();
  fixture.querySelector("#city-piece").classList.replace("partisan_ff0000", "partisan_000000");
  const snapshot = readBgaSnapshot();
  const { players, meeples } = snapshot.board.featureState;
  equal(meeples.map(({ playerId }) => playerId), [null, "20"]);
  const analysis = analyzeFeatures(snapshot.board.placed, meeples, players);
  const field = analysis.bySegment.get(segmentKey(0, 0, "f0"));
  const city = analysis.bySegment.get(segmentKey(0, 0, "c0"));
  equal([field.controlKnown, field.controllers, city.controlKnown], [true, ["20"], false]);
});

test("the BGA monastery road spot scores when the meeple is outside the schematic road", () => {
  for (const id of [66, 67]) {
    renderScoringBoard();
    fixture.querySelector("#map_container").innerHTML = `
      <div class="bdtile" id="tile_${id}" style="position:absolute;left:0;top:50px;width:89px;height:89px">
        <div class="tile_art second_edition" style="transform:rotate(270deg)"></div><div id="place_-1x0"></div>
        <div id="part_${id}_2" class="partisan partisanboard partisan_ff0000"
          style="position:absolute;left:66.2921%;top:10.1124%;width:30px;height:30px"></div>
      </div>
      <div class="bdtile" id="tile_36" style="position:absolute;left:89px;top:50px;width:89px;height:89px">
        <div class="tile_art second_edition"></div><div id="place_0x0"></div>
      </div>`;
    const snapshot = readBgaSnapshot();
    const [piece] = snapshot.board.featureState.meeples;
    equal(featureAt(id, 3, piece.u, piece.v, piece.kind), null);
    const { analysis, scores } = analyzeFeatureView(snapshot, placementState(snapshot, countTiles(snapshot)));
    equal(analysis.bySegment.get(segmentKey(-1, 0, "r0")).controllers, ["10"]);
    equal(analysis.bySegment.get(segmentKey(-1, 0, "m0")).controllers, []);
    equal([...scores], [["10", 7], ["20", 7]]);
  }
});

test("snapshot diagnostics include the native spot for a visible board meeple", () => {
  renderScoringBoard();
  const city = fixture.querySelector("#city-piece");
  city.id = "part_36_2";
  fixture.querySelector("#tile_36").insertAdjacentHTML("beforeend", `
    <div id="partspot_36_2" class="partspot" style="display:none;left:40%;top:5%;width:18%;height:18%"></div>`);
  fixture.insertAdjacentHTML("afterbegin", '<span id="move_nbr">Move #74</span>');
  const diagnostics = readBgaDiagnostics();
  equal(diagnostics.move, 74);
  equal(diagnostics.meeples.map(piece => piece.id), ["part_36_2", "field-piece"]);
  equal(diagnostics.meeples[0], {
    id: "part_36_2", classes: ["partisan", "partisanboard", "partisan_ff0000"], tile: "tile_36",
    edition: 1, left: "34px", top: "4px", spot: { left: "40%", top: "5%", width: "18%", height: "18%" }
  });
  equal(diagnostics.meeples[1].spot, null);
});

test("Shift-click distinguishes a road and a field while ordinary clicks still reach BGA", () => {
  renderScoringBoard();
  const snapshot = readBgaSnapshot();
  const grid = readBgaGrid(document, snapshot.board.placed);
  const inspected = [];
  const selection = segmentKey(0, 0, "f0");
  const shapes = [...tileFeatures(36, 0)].sort((a, b) => Number(b.kind === "road") - Number(a.kind === "road"))
    .map(feature => ({ segment: segmentKey(0, 0, feature.id), d: featurePath(36, feature.id), road: feature.kind === "road" }));
  const meepleBounds = visibleBgaMeeples(document).map(piece => piece.getBoundingClientRect());
  paintBgaBadges(grid, [], null, [], { tiles: [{ ...point(36, 0, 0), shapes }], selected: [selection], color: "#008000" },
    segment => inspected.push(segment), null, meepleBounds);
  const square = fixture.querySelector("#tile_36");
  const bounds = square.getBoundingClientRect();
  let native = 0;
  square.addEventListener("click", () => native++);
  const clickAt = (u, v, shiftKey = true) => {
    for (const type of ["pointerdown", "pointerup", "click"]) {
      square.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 1, button: 0, shiftKey,
        buttons: type === "pointerdown" ? 1 : 0, detail: type === "click" ? 1 : 0,
        clientX: bounds.left + bounds.width * u, clientY: bounds.top + bounds.height * v
      }));
    }
  };
  clickAt(0.5, 0.5);
  clickAt(0.5, 0.8);
  clickAt(0.5, 0.13);
  clickAt(0.18, 0.35);
  clickAt(0.5, 0.13, false);
  equal([inspected, native], [[segmentKey(0, 0, "r0"), segmentKey(0, 0, "f1"), segmentKey(0, 0, "c0"), selection], 1]);
  const highlighted = fixture.querySelector(`[data-feature="${selection}"]`);
  const pattern = highlighted.ownerSVGElement.querySelector("pattern");
  equal(highlighted.getAttribute("fill"), `url(#${pattern.id})`);
  equal(pattern.lastElementChild.getAttribute("stroke"), "#008000");
  const mask = highlighted.ownerSVGElement.querySelector("mask");
  equal(highlighted.parentElement.getAttribute("mask"), `url(#${mask.id})`);
  equal([mask.lastElementChild.isPointInFill(new DOMPoint(18, 35)),
    mask.lastElementChild.isPointInFill(new DOMPoint(85, 35))], [true, false]);
  clearBgaBadges();
  clickAt(0.5, 0.8);
  equal([inspected.length, native], [4, 2]);
});

fixture.replaceChildren();
result.textContent = lines.join("\n");
result.dataset.failures = failures;
document.title = failures ? "FAILED — Carcassonne checks" : "PASSED — Carcassonne checks";
