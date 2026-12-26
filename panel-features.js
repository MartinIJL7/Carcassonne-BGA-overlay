import { featurePath } from "./feature-geometry.js";

// Test monastery interiors before road strokes and the surrounding field.
const kinds = { monastery: "Monastery", road: "Road", city: "City", field: "Field" };
const meepleColors = new Map([
  ["rgb(255, 0, 0)", "red"], ["rgb(0, 128, 0)", "green"], ["rgb(0, 0, 255)", "blue"],
  ["rgb(0, 0, 0)", "black"], ["rgb(255, 165, 0)", "yellow"]
]);
const playerNames = new Intl.ListFormat("en");
const boardAnalysis = document.getElementById("board-analysis");
const details = document.getElementById("feature-details");
const scoreTable = document.getElementById("score-table");
const scoreRows = document.getElementById("score-rows");
const scoreStatus = document.getElementById("score-status");
const scoreHeading = document.getElementById("score-heading");
const nowHeading = document.getElementById("score-now-heading");
const previewHeading = document.getElementById("score-preview-heading");
let view;
let selectedSegment;
let tiles;
let lastScores;

function colorDot(color) {
  const dot = document.createElement("span");
  dot.className = "player-color";
  dot.style.backgroundColor = color;
  dot.setAttribute("aria-hidden", "true");
  return dot;
}

function renderScores() {
  const { analysis, players, scores, preview, previewScores, phase } = view ?? {};
  const signature = JSON.stringify([players, scores && [...scores], preview, previewScores && [...previewScores], phase, analysis?.controlKnown]);
  if (signature === lastScores) return;
  lastScores = signature;
  scoreHeading.textContent = phase === "final" ? "Final scores" : "Projected scores";
  scoreTable.hidden = !players;
  scoreStatus.hidden = false;
  if (!scores && players && analysis?.controlKnown === false && phase !== "waiting") {
    scoreStatus.textContent = "Projected totals are unavailable while a meeple’s position or color is unresolved.";
  } else if (!players || !scores) {
    scoreStatus.textContent = "Waiting for BGA’s board and scores to sync.";
  } else if (preview && !previewScores) {
    scoreStatus.textContent = "Score with the staged tile is unavailable.";
  } else {
    scoreStatus.hidden = true;
  }
  nowHeading.hidden = phase === "final";
  previewHeading.hidden = !preview;
  scoreRows.replaceChildren(...(players ?? []).map(player => {
    const row = document.createElement("tr");
    const name = document.createElement("th");
    name.scope = "row";
    name.append(colorDot(player.color), player.name);
    row.append(name);
    row.insertCell().textContent = player.score ?? "—";
    if (phase !== "final") row.insertCell().textContent = scores?.get(player.id) ?? "—";
    if (preview) row.insertCell().textContent = previewScores?.get(player.id) ?? "—";
    return row;
  }));
}

function detailRow(list, label, value) {
  const term = document.createElement("dt");
  term.textContent = label;
  const detail = document.createElement("dd");
  detail.append(value);
  list.append(term, detail);
}

function renderFeatureDetails() {
  const feature = view?.analysis?.bySegment.get(selectedSegment);
  if (!feature) {
    details.replaceChildren();
    return;
  }

  const known = feature.controlKnown && view.phase !== "waiting";
  const claimed = feature.counts.size > 0 && view.phase !== "waiting";
  const card = document.createElement("article");
  card.className = "feature-card";
  const heading = document.createElement("div");
  heading.className = "feature-card-heading";
  const name = document.createElement("h2");
  name.textContent = kinds[feature.kind];
  const claim = document.createElement("span");
  claim.className = "feature-claim";
  claim.textContent = claimed ? "Claimed" : known ? "Unclaimed" : "Claim status unavailable";
  heading.append(name, claim);
  card.append(heading);

  const facts = [];
  if (view.preview) facts.push("With staged tile");
  if (feature.kind === "field") {
    const count = feature.completedCities;
    facts.push(`${count} completed ${count === 1 ? "city" : "cities"} touching this field`);
  } else {
    facts.push(feature.complete ? "Complete" : "Incomplete");
    facts.push(feature.kind === "monastery" ? `${feature.points - 1} of 8 surrounding tiles` :
      `${feature.tiles.size} ${feature.tiles.size === 1 ? "tile" : "tiles"}`);
  }
  const context = document.createElement("p");
  context.className = "feature-hint";
  context.textContent = facts.join(" · ");
  card.append(context);

  const rows = document.createElement("dl");
  if (!claimed) {
    detailRow(rows, "Meeples", known ? "0" : "Unavailable");
    detailRow(rows, "Control", known ? "None" : "Unavailable");
  } else {
    const pieces = document.createElement("ul");
    pieces.className = "feature-meeples";
    const playerById = new Map(view.players.map(player => [player.id, player]));
    for (const [id, count] of feature.counts) {
      const player = playerById.get(id);
      const group = document.createElement("li");
      const dot = colorDot(player.color);
      const color = meepleColors.get(dot.style.backgroundColor);
      group.append(dot, color ? `${count} ${color}` : `${player.name} × ${count}`);
      pieces.append(group);
    }
    const owners = feature.controllers.map(id => playerById.get(id).name);
    detailRow(rows, known ? "Meeples" : "Known meeples", pieces);
    const control = owners.length > 1 ? `Tied between ${playerNames.format(owners)}` : owners[0];
    detailRow(rows, "Control", known ? control : "Unavailable");
  }
  if (feature.kind === "field" || !feature.complete) {
    const points = `${feature.points} ${feature.points === 1 ? "point" : "points"}`;
    const perPlayer = known && feature.controllers.length > 1 ? " each" : "";
    detailRow(rows, "End-game value", points + perPlayer);
  }
  card.append(rows);
  details.replaceChildren(card);
}

export function toggleFeature(segment) {
  const connected = view?.analysis?.bySegment;
  const clicked = connected?.get(segment);
  if (!clicked || !kinds[clicked.kind]) return false;
  selectedSegment = connected.get(selectedSegment) === clicked ? null : segment;
  renderFeatureDetails();
  return true;
}

function buildOverlay(analysis) {
  const squares = new Map();
  for (const kind of Object.keys(kinds)) {
    for (const feature of analysis.features) {
      if (feature.kind !== kind) continue;
      for (const { id, key, tile } of feature.segments) {
        const { x, y, turns, staged } = tile;
        const square = `${x},${y}`;
        if (!squares.has(square)) squares.set(square, { x, y, turns, staged, shapes: [] });
        squares.get(square).shapes.push({ segment: key, d: featurePath(tile.id, id), road: kind === "road" });
      }
    }
  }
  return [...squares.values()];
}

export function renderFeatures(next) {
  const previous = view?.analysis?.bySegment.get(selectedSegment)?.segments.find(segment => segment.key === selectedSegment);
  view = next;
  boardAnalysis.hidden = !view;
  tiles = view?.analysis ? buildOverlay(view.analysis) : null;
  renderScores();
  const nextAnchor = view?.analysis?.bySegment.get(selectedSegment)?.segments.find(segment => segment.key === selectedSegment);
  if (!nextAnchor || (previous?.tile.staged && nextAnchor.tile.id !== previous.tile.id)) selectedSegment = null;
  renderFeatureDetails();
}

export function featureOverlay() {
  if (!tiles) return null;
  const feature = view.analysis.bySegment.get(selectedSegment);
  const player = view.phase !== "waiting" && feature?.controlKnown && feature.controllers.length === 1 &&
    view.players?.find(player => player.id === feature.controllers[0]);
  return { tiles, selected: feature?.segments.map(segment => segment.key) ?? [], color: player?.color || "#247672" };
}
