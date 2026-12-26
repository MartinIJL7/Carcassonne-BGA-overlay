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
const fieldsPage = document.getElementById("fields-page");
const fieldsList = document.getElementById("fields-list");
const fieldsStatus = document.getElementById("fields-status");
const scoreTable = document.getElementById("score-table");
const scoreRows = document.getElementById("score-rows");
const scoreStatus = document.getElementById("score-status");
const scoreHeading = document.getElementById("score-heading");
const nowHeading = document.getElementById("score-now-heading");
const previewHeading = document.getElementById("score-preview-heading");
const previewGap = document.getElementById("preview-gap");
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

function appendMeepleCount(container, player, count) {
  const dot = colorDot(player.color);
  const color = meepleColors.get(dot.style.backgroundColor);
  container.append(dot, color ? `${count} ${color}` : `${player.name} × ${count}`);
}

function renderScores() {
  const { analysis, players, scores, preview, previewScores, phase, gap } = view ?? {};
  const signature = JSON.stringify([players, scores && [...scores], preview, previewScores && [...previewScores], phase, analysis?.controlKnown, gap]);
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
  previewGap.hidden = !gap;
  if (gap) {
    const name = players.find(player => player.id === gap.player).name;
    const label = gap.isViewer ? "Your gap with tile" : `Gap with tile for ${name}`;
    const position = document.createElement("strong");
    position.textContent = gap.after === 0 ? "Tied" : `${Math.abs(gap.after)} ${gap.after > 0 ? "ahead" : "behind"}`;
    const change = Math.abs(gap.change);
    const impact = change === 0 ? "no change" : `${change} ${change === 1 ? "point" : "points"} ${gap.change > 0 ? "better" : "worse"}`;
    previewGap.replaceChildren(`${label} · `, position, ` · ${impact}`);
  }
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

function describeClaim(feature) {
  const known = feature.controlKnown && view.phase !== "waiting";
  const claimed = feature.counts.size > 0 && view.phase !== "waiting";
  return { known, claimed, label: claimed ? "Claimed" : known ? "Unclaimed" : "Claim status unavailable" };
}

function featureValueText(feature, known) {
  const points = `${feature.points} ${feature.points === 1 ? "point" : "points"}`;
  return known && feature.controllers.length > 1 ? `${points} each` : points;
}

function renderFeatureDetails() {
  const feature = view?.analysis?.bySegment.get(selectedSegment);
  if (!feature) {
    details.replaceChildren();
    return;
  }

  const { known, claimed, label } = describeClaim(feature);
  const card = document.createElement("article");
  card.className = "feature-card";
  const heading = document.createElement("div");
  heading.className = "feature-card-heading";
  const name = document.createElement("h2");
  name.textContent = kinds[feature.kind];
  const claim = document.createElement("span");
  claim.className = "feature-claim";
  claim.textContent = label;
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
      const group = document.createElement("li");
      appendMeepleCount(group, playerById.get(id), count);
      pieces.append(group);
    }
    const owners = feature.controllers.map(id => playerById.get(id).name);
    detailRow(rows, known ? "Meeples" : "Known meeples", pieces);
    const control = owners.length > 1 ? `Tied between ${playerNames.format(owners)}` : owners[0];
    detailRow(rows, "Control", known ? control : "Unavailable");
  }
  if (feature.kind === "field" || !feature.complete) {
    detailRow(rows, "End-game value", featureValueText(feature, known));
  }
  card.append(rows);
  details.replaceChildren(card);
}

function updateFieldSelection() {
  if (fieldsPage.hidden) return;
  const bySegment = view?.analysis?.bySegment;
  const selected = bySegment?.get(selectedSegment);
  for (const row of fieldsList.querySelectorAll("[data-field-segment]")) {
    row.setAttribute("aria-pressed", Boolean(selected && bySegment.get(row.dataset.fieldSegment) === selected));
  }
}

export function renderFieldList() {
  if (fieldsPage.hidden) return;
  const fields = (view?.analysis?.features ?? []).filter(feature => feature.kind === "field");
  const status = !view ? "Open a Carcassonne table or replay to see its fields." :
    !view.analysis ? "Waiting for BGA’s board to sync." :
      !fields.length ? "There are no fields on the board yet." : view.preview ? "With staged tile" : "";
  fieldsStatus.textContent = status;
  fieldsStatus.hidden = !status;
  const focused = document.activeElement?.dataset.fieldSegment;
  const playerById = new Map((view?.players ?? []).map(player => [player.id, player]));
  const startingSquares = new Map();
  const entries = fields.map(feature => {
    const anchor = feature.segments[0];
    const square = `${anchor.tile.x}, ${anchor.tile.y}`;
    startingSquares.set(square, (startingSquares.get(square) ?? 0) + 1);
    return { feature, anchor, square, ...describeClaim(feature) };
  });
  const rank = ({ claimed, known }) => claimed ? 0 : known ? 1 : 2;
  entries.sort((a, b) => rank(a) - rank(b) || b.feature.points - a.feature.points);

  let restoreFocus;
  fieldsList.replaceChildren(...entries.map(({ feature, anchor, square, known, claimed, label }) => {
    const item = document.createElement("li");
    const row = document.createElement("button");
    row.type = "button";
    row.className = "field-row";
    row.dataset.fieldSegment = anchor.key;
    if (focused === anchor.key) restoreFocus = row;

    const heading = document.createElement("span");
    heading.className = "field-row-heading";
    const name = document.createElement("strong");
    const number = startingSquares.get(square) > 1 ? ` ${Number(anchor.id.slice(1)) + 1}` : "";
    name.textContent = `Field${number} at (${square})`;
    const value = document.createElement("span");
    value.className = "field-row-value";
    value.textContent = featureValueText(feature, known);
    heading.append(name, value);

    const control = document.createElement("span");
    control.className = "field-row-control";
    control.textContent = label;
    if (!claimed && known) control.append(" · 0 meeples");
    if (claimed && !known) control.append(" · Control unavailable");
    if (claimed && known) {
      control.append(feature.controllers.length > 1 ? " · Tied between " : " · ");
      for (const [index, id] of feature.controllers.entries()) {
        if (index) control.append(index === feature.controllers.length - 1 ? " and " : ", ");
        const player = playerById.get(id);
        const name = document.createElement("span");
        name.append(colorDot(player.color), player.name);
        control.append(name);
      }
    }

    const cities = document.createElement("span");
    cities.className = "field-row-cities";
    const finished = `${feature.completedCities} completed ${feature.completedCities === 1 ? "city" : "cities"}`;
    const unfinished = `${feature.unfinishedCities} unfinished ${feature.unfinishedCities === 1 ? "city" : "cities"}`;
    cities.textContent = `${finished} · ${unfinished}`;
    row.append(heading, control);
    if (claimed) {
      const meeples = document.createElement("span");
      meeples.className = "field-row-meeples";
      meeples.textContent = known ? "Meeples" : "Known meeples";
      for (const [id, count] of feature.counts) {
        const entry = document.createElement("span");
        appendMeepleCount(entry, playerById.get(id), count);
        meeples.append(" · ", entry);
      }
      row.append(meeples);
    }
    row.append(cities);
    item.append(row);
    return item;
  }));
  updateFieldSelection();
  restoreFocus?.focus({ preventScroll: true });
}

export function toggleFeature(segment) {
  const connected = view?.analysis?.bySegment;
  const clicked = connected?.get(segment);
  if (!clicked || !kinds[clicked.kind]) return false;
  selectedSegment = connected.get(selectedSegment) === clicked ? null : segment;
  renderFeatureDetails();
  updateFieldSelection();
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
  renderFieldList();
}

export function featureOverlay() {
  if (!tiles) return null;
  const feature = view.analysis.bySegment.get(selectedSegment);
  const player = view.phase !== "waiting" && feature?.controlKnown && feature.controllers.length === 1 &&
    view.players?.find(player => player.id === feature.controllers[0]);
  return { tiles, selected: feature?.segments.map(segment => segment.key) ?? [], color: player?.color || "#247672" };
}
