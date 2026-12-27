import { countTiles } from "./counter.js";
import { tiles } from "./catalog.js";
import { tileImage } from "./diagrams.js";
import { analyzePlacement, placementState } from "./placement.js";
import { sortTileRows } from "./sorting.js";
import { analyzeFeatureView } from "./features.js";
import { featureOverlay, renderFieldList, renderFeatures, toggleFeature } from "./panel-features.js";

const version = globalThis.chrome?.runtime?.getManifest?.().version;
if (version) document.getElementById("extension-version").textContent = `v${version}`;

const summary = document.querySelector(".summary");
const breakdown = document.getElementById("breakdown");
const rows = document.getElementById("tile-rows");
const status = document.getElementById("status");
const boardLegend = document.getElementById("board-legend");
const previewLegend = document.getElementById("preview-legend");
const fitDetails = document.getElementById("fit-details");
const fitHeading = document.getElementById("fit-heading");
const fitEmpty = document.getElementById("fit-empty");
const fitList = document.getElementById("fit-list");
const deckTotal = document.getElementById("deck");
const tableTotal = document.getElementById("on-table");
const counterPage = document.getElementById("counter-page");
const fieldsPage = document.getElementById("fields-page");
const fieldsHeading = document.getElementById("fields-heading");
const openFields = document.getElementById("open-fields");
const downloadSnapshot = document.getElementById("download-snapshot");
const snapshotStatus = document.getElementById("snapshot-status");
const fieldsList = document.getElementById("fields-list");
const sortButtons = [...document.querySelectorAll("[data-sort]")];
const rowControls = new Map();
const tilesByCode = new Map(tiles.map(tile => [tile.code, tile]));
let previousResult = "";
let tileRows = [];
let sortColumn = null;
let ascending = false;
let badgeTab = null;
let badgeRevision = null;
let badgeTableId = null;
let badgeReader = null;
let badges = [];
let fitsBySquare = new Map();
let selectedSquare = null;
let shownMatches = "";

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
  summary.hidden = !count;
  breakdown.hidden = !count || selectedSquare != null;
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

function showAllTiles() {
  selectedSquare = null;
  shownMatches = "";
  fitDetails.hidden = true;
  breakdown.hidden = summary.hidden;
}

document.getElementById("all-tiles").addEventListener("click", () => {
  showAllTiles();
  breakdown.focus();
});

function showMatchingTiles() {
  const square = fitsBySquare.get(selectedSquare);
  if (!square) {
    showAllTiles();
    return;
  }
  const { x, y, preview, matches } = square;
  const signature = JSON.stringify([x, y, preview, matches]);
  if (signature === shownMatches) return;
  shownMatches = signature;
  fitHeading.textContent = `${preview ? "Preview fits" : "Fits"} at (${x}, ${y})`;
  fitEmpty.hidden = matches.length > 0;
  const entries = matches.map(match => ({ ...match, tile: tilesByCode.get(match.code) }));
  entries.sort((a, b) => a.tile.name.localeCompare(b.tile.name, "en"));
  fitList.replaceChildren(...entries.map(({ tile, min, max, turns, probability }) => {
    const item = document.createElement("li");
    item.className = "fit-tile";
    const image = tileImage(tile);
    image.style.transform = `rotate(${turns * 90}deg)`;
    const name = document.createElement("span");
    name.textContent = tile.name;
    const stats = document.createElement("div");
    stats.className = "fit-stats";
    const copies = document.createElement("span");
    copies.className = "fit-copies";
    copies.textContent = `${formatRange(min, max)} ${min === 1 && max === 1 ? "copy" : "copies"}`;
    stats.append(copies);
    const odds = formatDrawOdds(probability);
    if (odds) {
      const drawChance = document.createElement("span");
      drawChance.className = "fit-odds";
      drawChance.textContent = `${odds} to draw`;
      stats.append(drawChance);
    }
    item.append(image, name, stats);
    return item;
  }));
  breakdown.hidden = true;
  fitDetails.hidden = false;
}

function showFields(show) {
  fieldsPage.hidden = !show;
  counterPage.hidden = show;
  if (show) {
    renderFieldList();
    fieldsHeading.focus();
  } else {
    openFields.focus();
  }
}

openFields.addEventListener("click", () => showFields(true));
document.getElementById("close-fields").addEventListener("click", () => showFields(false));
fieldsList.addEventListener("click", event => {
  const row = event.target.closest("button[data-field-segment]");
  if (row && toggleFeature(row.dataset.fieldSegment)) sendBadges();
});

globalThis.chrome?.runtime?.onMessage?.addListener((message, sender) => {
  if (document.hidden ||
      sender.id !== chrome.runtime.id || sender.tab?.id !== badgeTab ||
      message?.tableId !== badgeTableId || message?.readerId !== badgeReader || message?.revision !== badgeRevision) return;
  if (message.type === "inspect-carcassonne-feature") {
    if (toggleFeature(message.segment)) sendBadges();
    return;
  }
  if (message.type !== "inspect-carcassonne-square") return;
  const square = `${message.x},${message.y}`;
  if (!fitsBySquare.has(square)) return;
  if (!fieldsPage.hidden) showFields(false);
  selectedSquare = square;
  showMatchingTiles();
});

function sendBadges() {
  if (document.hidden || badgeTab == null) return Promise.resolve(false);
  return chrome.tabs.sendMessage(badgeTab, {
    type: "show-carcassonne-fits", readerId: badgeReader, revision: badgeRevision, badges, features: featureOverlay()
  }).catch(() => false);
}

function stopBadges() {
  if (badgeTab != null) {
    chrome.tabs.sendMessage(badgeTab, { type: "clear-carcassonne-fits" }).catch(() => {});
  }
  badgeTab = badgeRevision = badgeTableId = badgeReader = null;
  badges = [];
  fitsBySquare.clear();
  renderFeatures(null);
  showAllTiles();
  boardLegend.hidden = true;
  previewLegend.hidden = true;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopBadges();
});
window.addEventListener("pagehide", stopBadges);

async function readTable(tabId, includeDiagnostics = false) {
  const request = { type: "read-carcassonne-table", includeDiagnostics };
  if (badgeTab === tabId && badgeReader != null) {
    const snapshot = await chrome.tabs.sendMessage(tabId, { ...request, readerId: badgeReader }).catch(() => null);
    if (snapshot) return snapshot;
  }
  const discovered = await chrome.tabs.sendMessage(tabId, request).catch(() => null);
  return discovered ?? chrome.tabs.sendMessage(tabId, { ...request, statusOnly: true }, { frameId: 0 });
}

downloadSnapshot.addEventListener("click", async () => {
  downloadSnapshot.disabled = true;
  snapshotStatus.hidden = false;
  snapshotStatus.textContent = "Reading the current board…";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const fallback = { state: tab?.id == null ? "other-game" : "disconnected" };
    const snapshot = tab?.id == null ? fallback : await readTable(tab.id, true).catch(() => fallback);
    const { state, tableId, placed, discards, board, diagnostics } = snapshot ?? fallback;
    // The feature reader uses player names for display. Scores and meeples only need the matching player IDs.
    const featureState = board?.featureState;
    const players = featureState?.players?.map(({ id, color, score }) => ({ id, color, score })) ?? null;
    const data = {
      extensionVersion: version,
      capturedAt: new Date().toISOString(),
      state, tableId, placed, discards, diagnostics,
      board: board && { ...board, featureState: { ...featureState, players } }
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    try {
      const link = document.createElement("a");
      link.href = url;
      const timestamp = data.capturedAt.replace(/[:.]/g, "-");
      link.download = `carcassonne-snapshot-${timestamp}.json`;
      link.click();
      snapshotStatus.textContent = state === "ready" ? "Snapshot download requested." :
        "Snapshot download requested. No board data was available.";
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  } catch {
    snapshotStatus.textContent = "Could not download a snapshot. Try again.";
  } finally {
    downloadSnapshot.disabled = false;
  }
});

async function update() {
  let state = "other-game";
  try {
    if (document.hidden) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (badgeTab != null && badgeTab !== tab?.id) stopBadges();
    if (tab?.id != null) {
      state = "disconnected";
      const snapshot = await readTable(tab.id);
      render(snapshot ?? { state });
      if (document.hidden || !snapshot?.board) {
        stopBadges();
        return;
      }

      const readerChanged = badgeReader !== snapshot.readerId;
      const tableChanged = badgeTab !== tab.id || badgeTableId !== snapshot.tableId || readerChanged;
      if (tableChanged || badgeRevision !== snapshot.revision) {
        if (tableChanged) {
          if (readerChanged && badgeTab === tab.id) {
            stopBadges();
          } else {
            showAllTiles();
            renderFeatures(null);
          }
        }
        const count = countTiles(snapshot);
        const placement = placementState(snapshot, count);
        const squares = analyzePlacement(snapshot, count, placement);
        renderFeatures(analyzeFeatureView(snapshot, placement));
        fitsBySquare = new Map(squares.map(square => [`${square.x},${square.y}`, square]));
        badges = squares.map(({ x, y, min, max, probability, preview }) => ({ x, y, min, max, probability, preview }));
        badgeTab = tab.id;
        badgeRevision = snapshot.revision;
        badgeTableId = snapshot.tableId;
        badgeReader = snapshot.readerId;
        if (selectedSquare != null) showMatchingTiles();
      }
      const shown = await sendBadges();
      boardLegend.hidden = document.hidden || !shown || !badges.length;
      previewLegend.hidden = boardLegend.hidden || !badges.some(badge => badge.preview);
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
