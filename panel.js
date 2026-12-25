import { countTiles } from "./counter.js";
import { tileImage } from "./diagrams.js";
import { analyzePlacement } from "./placement.js";
import { sortTileRows } from "./sorting.js";

const summary = document.querySelector(".summary");
const breakdown = document.getElementById("breakdown");
const rows = document.getElementById("tile-rows");
const status = document.getElementById("status");
const boardLegend = document.getElementById("board-legend");
const deckTotal = document.getElementById("deck");
const tableTotal = document.getElementById("on-table");
const sortButtons = [...document.querySelectorAll("[data-sort]")];
const rowControls = new Map();
let previousResult = "";
let tileRows = [];
let sortColumn = null;
let ascending = false;
let badgeTab = null;
let badgeRevision = null;
let badges = [];

const messages = {
  "other-game": "Open a Carcassonne table or replay on Board Game Arena.",
  loading: "Waiting for the Carcassonne board…",
  unsupported: "Unsupported tile set. Open a standard base-game table.",
  disconnected: "Open a Carcassonne table or replay. If it’s already open, refresh the BGA tab.",
  inconsistent: "Count unavailable. Waiting for the board and game log to sync."
};

function formatRange(min, max) {
  return min === max ? String(min) : `${min}–${max}`;
}

function updateTileRow({ tile, minInDeck, maxInDeck, onTable }) {
  if (!rowControls.has(tile.code)) {
    const row = rows.insertRow();
    const type = document.createElement("th");
    type.scope = "row";
    const label = document.createElement("span");
    label.className = "tile-label";
    const image = tileImage(tile);
    const rotate = document.createElement("button");
    rotate.type = "button";
    rotate.className = "tile-rotate";
    rotate.title = "Rotate 90° clockwise";
    rotate.setAttribute("aria-label", `Rotate ${tile.name} 90 degrees clockwise`);
    rotate.append(image);
    let turns = 0;
    rotate.addEventListener("click", () => {
      turns = (turns + 1) % 4;
      image.style.transform = `rotate(${turns * 90}deg)`;
    });
    const text = document.createElement("span");
    text.textContent = tile.name;
    label.append(rotate, text);
    type.append(label);
    row.append(type);
    rowControls.set(tile.code, { row, inDeck: row.insertCell(), onTable: row.insertCell() });
  }
  const cells = rowControls.get(tile.code);
  cells.row.classList.toggle("exhausted", maxInDeck === 0);
  cells.inDeck.textContent = formatRange(minInDeck, maxInDeck);
  cells.onTable.textContent = onTable;
  return cells.row;
}

function paintRows() {
  for (const [index, entry] of sortTileRows(tileRows, sortColumn, ascending).entries()) {
    const row = updateTileRow(entry);
    if (rows.children[index] !== row) rows.insertBefore(row, rows.children[index] ?? null);
  }
}

for (const button of sortButtons) {
  button.addEventListener("click", () => {
    const column = button.dataset.sort;
    ascending = column === sortColumn && !ascending;
    sortColumn = column;
    for (const other of sortButtons) {
      if (other === button) other.parentElement.setAttribute("aria-sort", ascending ? "ascending" : "descending");
      else other.parentElement.removeAttribute("aria-sort");
    }
    paintRows();
  });
}

function render(snapshot) {
  const { state, placed, discards } = snapshot;
  const currentResult = JSON.stringify({ state, placed, discards });
  if (currentResult === previousResult) return;
  previousResult = currentResult;

  const count = snapshot.state === "ready" ? countTiles(snapshot) : null;
  summary.hidden = breakdown.hidden = !count;
  if (!count) {
    status.hidden = false;
    status.textContent = messages[snapshot.state === "ready" ? "inconsistent" : snapshot.state];
    return;
  }

  deckTotal.textContent = count.inDeck;
  tableTotal.textContent = count.onTable;
  if (count.unidentified) {
    const tileLabel = count.unidentified === 1 ? "discarded tile has" : "discarded tiles have";
    status.textContent = `${count.unidentified} ${tileLabel} an unknown type.`;
  }
  status.hidden = count.unidentified === 0;
  tileRows = count.rows;
  paintRows();
}

function stopBadges() {
  if (badgeTab != null) {
    chrome.tabs.sendMessage(badgeTab, { type: "clear-carcassonne-fits" }).catch(() => {});
  }
  badgeTab = badgeRevision = null;
  badges = [];
  boardLegend.hidden = true;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopBadges();
});
window.addEventListener("pagehide", stopBadges);

async function update() {
  let state = "other-game";
  try {
    if (document.hidden) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (badgeTab != null && badgeTab !== tab?.id) stopBadges();
    if (tab?.id != null) {
      state = "disconnected";
      const snapshot = await chrome.tabs.sendMessage(tab.id, { type: "read-carcassonne-table" });
      render(snapshot ?? { state });
      if (document.hidden || !snapshot?.board) {
        stopBadges();
        return;
      }

      if (badgeTab !== tab.id || badgeRevision !== snapshot.revision) {
        badges = analyzePlacement(snapshot, countTiles(snapshot));
        badgeTab = tab.id;
        badgeRevision = snapshot.revision;
      }
      const shown = await chrome.tabs.sendMessage(tab.id, {
        type: "show-carcassonne-fits",
        revision: snapshot.revision,
        badges
      }).catch(() => false);
      boardLegend.hidden = document.hidden || !shown || !badges.length;
    } else {
      render({ state });
    }
  } catch {
    stopBadges();
    render({ state });
  } finally {
    // The adapter only scans the table while its side panel is open.
    setTimeout(update, 800);
  }
}

update();
