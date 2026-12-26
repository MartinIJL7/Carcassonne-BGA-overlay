import { tiles, tileById, tileTotal } from "../catalog.js";
import { countTiles } from "../counter.js";
import { tileImage } from "../diagrams.js";
import { analyzePlacement, chanceOfFit, futureDraws } from "../placement.js";
import { sortTileRows } from "../sorting.js";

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

fixture.replaceChildren();
result.textContent = lines.join("\n");
result.dataset.failures = failures;
document.title = failures ? "FAILED — Carcassonne checks" : "PASSED — Carcassonne checks";
