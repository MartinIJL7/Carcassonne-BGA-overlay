const bgaFitBadges = new Map();
const bgaTileOwnerDots = new Map();
const bgaFeatureTiles = new Map();
const svgNamespace = "http://www.w3.org/2000/svg";
let bgaBadgeLayer;
let bgaBadgeTimeout;
let bgaBadgeEvents;
let inspectBgaSquare;
let inspectBgaFeature;
let bgaPreviewTile;

function clearBgaBadges() {
  clearTimeout(bgaBadgeTimeout);
  bgaBadgeEvents?.abort();
  bgaBadgeLayer?.remove();
  bgaBadgeLayer = null;
  inspectBgaSquare = null;
  inspectBgaFeature = null;
  bgaPreviewTile = null;
  bgaFitBadges.clear();
  bgaTileOwnerDots.clear();
  bgaFeatureTiles.clear();
}

function listenForBadgeClicks(game) {
  const board = game.getElementById("map_container");
  const view = game.defaultView;
  if (!board || !view) return;
  bgaBadgeEvents = new AbortController();
  const options = { capture: true, signal: bgaBadgeEvents.signal };
  let pressed = null;
  let suppressClick = false;

  function numberAt(event) {
    if (!board.contains(event.target)) return null;
    for (const badge of bgaFitBadges.values()) {
      const { left, right, top, bottom } = badge.count.getBoundingClientRect();
      if (event.clientX >= left && event.clientX < right && event.clientY >= top && event.clientY < bottom) {
        return badge;
      }
    }
    return null;
  }

  function featureAt(event) {
    const onBoard = board.contains(event.target);
    if (!inspectBgaFeature || (!onBoard && !bgaPreviewTile?.contains(event.target))) return null;
    for (const tile of bgaFeatureTiles.values()) {
      if (!onBoard && !tile.staged) continue;
      const { left, right, top, bottom } = tile.svg.getBoundingClientRect();
      if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) continue;
      const matches = tile.paths.filter(path => {
        const transform = path.getScreenCTM();
        if (!transform) return false;
        const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
        return path.dataset.road === "true" ? path.isPointInStroke(position) : path.isPointInFill(position);
      });
      if (matches.filter(path => path.dataset.road === "true").length > 1) return null;
      if (matches.length) return matches[0];
    }
    return null;
  }

  function targetAt(event) {
    return numberAt(event) ?? featureAt(event);
  }

  function consume(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  // The overlay stays transparent to ordinary clicks and board gestures.
  view.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    suppressClick = false;
    pressed = null;
    if (!event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = targetAt(event);
    if (!target) return;
    pressed = { target, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    consume(event);
  }, options);

  view.addEventListener("pointermove", event => {
    if (event.pointerId !== pressed?.pointerId) return;
    if (!event.buttons) {
      pressed = null;
      return;
    }
    if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 6) pressed.moved = true;
    consume(event);
  }, options);

  view.addEventListener("pointerup", event => {
    if (event.pointerId !== pressed?.pointerId || event.button !== 0) return;
    const { target, moved } = pressed;
    pressed = null;
    suppressClick = true;
    consume(event);
    if (moved || targetAt(event) !== target) return;
    if (target.dataset?.feature) inspectBgaFeature?.(target.dataset.feature);
    else inspectBgaSquare?.(target);
  }, options);

  view.addEventListener("click", event => {
    // Chrome can still dispatch a click after a cancelled pointer press.
    if (!suppressClick || !event.detail || event.button !== 0) return;
    suppressClick = false;
    consume(event);
  }, options);

  view.addEventListener("pointercancel", event => {
    if (event.pointerId === pressed?.pointerId) pressed = null;
  }, options);
  view.addEventListener("blur", () => {
    pressed = null;
    suppressClick = false;
  }, options);
}

function paintBgaTileOwnerDots(grid, tileOwners) {
  const { originX, originY, stepX, stepY } = grid;
  const active = new Set();
  for (const { id, x, y, color } of tileOwners) {
    active.add(id);
    let dot = bgaTileOwnerDots.get(id);
    if (!dot) {
      dot = bgaBadgeLayer.ownerDocument.createElement("span");
      dot.dataset.carcassonneTileOwner = id;
      Object.assign(dot.style, {
        position: "absolute",
        width: "9px",
        height: "9px",
        transform: "translate(-50%, -50%)",
        border: "1.5px solid white",
        borderRadius: "50%",
        boxShadow: "0 0 0 1px #0009",
        pointerEvents: "none"
      });
      bgaBadgeLayer.appendChild(dot);
      bgaTileOwnerDots.set(id, dot);
    }
    dot.style.left = `${originX + (x + 0.36) * stepX}px`;
    dot.style.top = `${originY + (y + 0.36) * stepY}px`;
    dot.style.backgroundColor = color;
  }

  for (const [id, dot] of bgaTileOwnerDots) {
    if (active.has(id)) continue;
    dot.remove();
    bgaTileOwnerDots.delete(id);
  }
}

function svgElement(game, tag, attributes = {}) {
  const element = game.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

function featurePaint(game, turns) {
  const id = `carcassonne-${crypto.randomUUID()}`;
  const patternId = `${id}-hatch`;
  const maskId = `${id}-meeples`;
  const pattern = svgElement(game, "pattern", {
    id: patternId, patternUnits: "userSpaceOnUse", width: 14, height: 14,
    patternTransform: `rotate(${45 - turns * 90})`
  });
  const hatch = svgElement(game, "path", { d: "M7 0V14", "stroke-width": 2.6 });
  pattern.append(svgElement(game, "path", { d: "M7 0V14", stroke: "#fff", "stroke-width": 4.3 }), hatch);

  const area = { x: -6, y: -6, width: 112, height: 112 };
  const mask = svgElement(game, "mask", { id: maskId, maskUnits: "userSpaceOnUse", ...area });
  const cutouts = svgElement(game, "path", { fill: "#000" });
  mask.append(svgElement(game, "rect", { ...area, fill: "#fff" }), cutouts);
  const definitions = svgElement(game, "defs");
  definitions.append(pattern, mask);
  return { definitions, hatch, cutouts, fill: `url(#${patternId})`, mask: `url(#${maskId})` };
}

function paintMeepleCutouts(tile, meepleBounds) {
  const box = tile.svg.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const padding = 2;
  const localX = x => Math.round((x - box.left) * 1000 / box.width) / 10;
  const localY = y => Math.round((y - box.top) * 1000 / box.height) / 10;
  // Use screen bounds so pieces in any BGA layer are protected at the current zoom.
  const gaps = meepleBounds.filter(piece => piece.width && piece.height &&
    piece.right + padding > box.left && piece.left - padding < box.right &&
    piece.bottom + padding > box.top && piece.top - padding < box.bottom).map(piece =>
    `M${localX(piece.left - padding)},${localY(piece.top - padding)}H${localX(piece.right + padding)}` +
    `V${localY(piece.bottom + padding)}H${localX(piece.left - padding)}Z`
  ).join("");
  if (gaps !== tile.cutouts.getAttribute("d")) tile.cutouts.setAttribute("d", gaps);
  if (gaps) tile.regions.setAttribute("mask", tile.mask);
  else tile.regions.removeAttribute("mask");
}

function paintBgaFeatures(grid, overlay, meepleBounds) {
  const { originX, originY, stepX, stepY } = grid;
  const game = bgaBadgeLayer.ownerDocument;
  const active = new Set();
  const selectedSegments = new Set(overlay?.selected);
  for (const { x, y, turns, shapes, staged } of overlay?.tiles ?? []) {
    const key = `${x},${y}`;
    const signature = JSON.stringify([turns, shapes]);
    active.add(key);
    let tile = bgaFeatureTiles.get(key);
    if (tile?.signature !== signature) {
      tile?.svg.remove();
      const svg = game.createElementNS(svgNamespace, "svg");
      svg.setAttribute("viewBox", "0 0 100 100");
      svg.setAttribute("preserveAspectRatio", "none");
      Object.assign(svg.style, { position: "absolute", pointerEvents: "none", overflow: "visible" });
      const paths = shapes.map(({ segment, d, road }) => {
        const path = game.createElementNS(svgNamespace, "path");
        path.setAttribute("d", d);
        path.setAttribute("transform", `rotate(${turns * 90} 50 50)`);
        path.setAttribute("fill-rule", "evenodd");
        path.setAttribute("stroke-linejoin", "round");
        path.setAttribute("stroke-linecap", "round");
        path.setAttribute("stroke-width", road ? "11" : "1.8");
        path.dataset.road = road;
        path.dataset.feature = segment;
        return path;
      });
      const { definitions, ...paint } = featurePaint(game, turns);
      const regions = svgElement(game, "g");
      regions.append(...paths);
      svg.append(definitions, regions);
      bgaBadgeLayer.prepend(svg);
      tile = { svg, paths, regions, signature, ...paint };
      bgaFeatureTiles.set(key, tile);
    }
    Object.assign(tile.svg.style, {
      left: `${originX + (x - 0.5) * stepX}px`, top: `${originY + (y - 0.5) * stepY}px`,
      width: `${stepX}px`, height: `${stepY}px`
    });
    tile.staged = staged;
    let highlighted = false;
    for (const path of tile.paths) {
      const selected = selectedSegments.has(path.dataset.feature);
      highlighted ||= selected;
      const road = path.dataset.road === "true";
      path.setAttribute("fill", selected && !road ? tile.fill : "none");
      path.setAttribute("stroke", selected ? road ? overlay.color : "#ffffff" : "transparent");
      path.setAttribute("opacity", selected ? (staged ? "0.86" : "0.72") : "0");
      if (selected && staged) path.setAttribute("stroke-dasharray", "4 3");
      else path.removeAttribute("stroke-dasharray");
    }
    if (highlighted) {
      tile.hatch.setAttribute("stroke", overlay.color);
      paintMeepleCutouts(tile, meepleBounds);
    } else tile.regions.removeAttribute("mask");
  }
  for (const [key, { svg }] of bgaFeatureTiles) {
    if (active.has(key)) continue;
    svg.remove();
    bgaFeatureTiles.delete(key);
  }
}

function paintBgaBadges(grid, badges, inspect, tileOwners = [], overlay = null, inspectFeature = null, previewTile = null, meepleBounds = []) {
  if (!grid || (!badges.length && !tileOwners.length && !overlay?.tiles.length)) {
    clearBgaBadges();
    return false;
  }
  const { parent, originX, originY, stepX, stepY } = grid;
  const game = parent.ownerDocument;
  if (bgaBadgeLayer?.parentNode !== parent) {
    clearBgaBadges();
    bgaBadgeLayer = game.createElement("div");
    bgaBadgeLayer.dataset.carcassonneFitLayer = "";
    bgaBadgeLayer.setAttribute("aria-hidden", "true");
    // Inside BGA's map layer, the badges share the board's pan and zoom transforms.
    Object.assign(bgaBadgeLayer.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: "0",
      height: "0",
      pointerEvents: "none",
      zIndex: "5"
    });
    parent.appendChild(bgaBadgeLayer);
    listenForBadgeClicks(game);
  }
  inspectBgaSquare = inspect;
  inspectBgaFeature = inspectFeature;
  bgaPreviewTile = previewTile;

  const active = new Set();
  for (const badge of badges) {
    const square = `${badge.x},${badge.y}`;
    active.add(square);
    const count = badge.min === badge.max ? String(badge.min) : `${badge.min}–${badge.max}`;
    const odds = badge.max === 0 ? "" : formatDrawOdds(badge.probability);
    const lines = [count, odds].filter(Boolean);
    const signature = [badge.preview ? "preview" : "live", ...lines].join("\n");

    let existing = bgaFitBadges.get(square);
    if (!existing || existing.element.parentNode !== bgaBadgeLayer) {
      const element = game.createElement("span");
      element.dataset.carcassonneFit = "";
      element.setAttribute("aria-hidden", "true");
      Object.assign(element.style, {
        position: "absolute",
        transform: "translate(-50%, -50%)",
        display: "grid",
        justifyItems: "center",
        width: "max-content",
        boxSizing: "border-box",
        padding: "3px 4px",
        borderRadius: "5px",
        color: "#fff",
        font: "600 14px/1.1 system-ui, sans-serif",
        textAlign: "center",
        whiteSpace: "nowrap",
        pointerEvents: "none"
      });
      bgaBadgeLayer.appendChild(element);
      existing = { element, signature: "", x: badge.x, y: badge.y };
      bgaFitBadges.set(square, existing);
    }

    existing.element.style.left = `${originX + badge.x * stepX}px`;
    existing.element.style.top = `${originY + badge.y * stepY}px`;
    if (existing.signature !== signature) {
      existing.element.style.background = badge.preview ? "#784609" : "rgba(25, 45, 37, .88)";
      existing.element.style.outline = badge.preview ? "1.5px dashed #ffd183" : "none";
      existing.element.replaceChildren(...lines.map((text, index) => {
        const line = game.createElement("span");
        line.textContent = text;
        if (index === 0) line.style.fontSize = "20px";
        return line;
      }));
      existing.count = existing.element.firstElementChild;
      existing.signature = signature;
    }
  }

  for (const [square, { element }] of bgaFitBadges) {
    if (active.has(square)) continue;
    element.remove();
    bgaFitBadges.delete(square);
  }

  paintBgaTileOwnerDots(grid, tileOwners);
  paintBgaFeatures(grid, overlay, meepleBounds);
  clearTimeout(bgaBadgeTimeout);
  // The side panel renews the lease while open. Closing or switching tabs stops renewals.
  bgaBadgeTimeout = setTimeout(clearBgaBadges, 2400);
  return true;
}
