import { tiles, tileById, tileTotal } from "../catalog.js";
import { countTiles } from "../counter.js";
import { tileImage } from "../diagrams.js";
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

fixture.replaceChildren();
result.textContent = lines.join("\n");
result.dataset.failures = failures;
document.title = failures ? "FAILED — Carcassonne checks" : "PASSED — Carcassonne checks";
