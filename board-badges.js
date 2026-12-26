const bgaFitBadges = new Map();
const bgaTileOwnerDots = new Map();
let bgaBadgeLayer;
let bgaBadgeTimeout;
let bgaBadgeEvents;
let inspectBgaSquare;

function clearBgaBadges() {
  clearTimeout(bgaBadgeTimeout);
  bgaBadgeEvents?.abort();
  bgaBadgeLayer?.remove();
  bgaBadgeLayer = null;
  inspectBgaSquare = null;
  bgaFitBadges.clear();
  bgaTileOwnerDots.clear();
}

function fitPercent(value) {
  if (value > 0 && value < 0.005) return "<1%";
  if (value < 1 && value >= 0.995) return ">99%";
  return `${Math.round(value * 100)}%`;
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

  function consume(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  // Hit-test only a shifted press. The badge stays transparent to regular pointer events.
  view.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    suppressClick = false;
    pressed = null;
    if (!inspectBgaSquare || !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    const badge = numberAt(event);
    if (!badge) return;
    pressed = { badge, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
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
    const { badge, moved } = pressed;
    pressed = null;
    suppressClick = true;
    consume(event);
    if (!moved && numberAt(event) === badge) inspectBgaSquare?.(badge);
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

function paintBgaBadges(grid, badges, inspect, tileOwners = []) {
  if (!grid || (!badges.length && !tileOwners.length)) {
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

  const active = new Set();
  for (const badge of badges) {
    const square = `${badge.x},${badge.y}`;
    active.add(square);
    const count = badge.min === badge.max ? String(badge.min) : `${badge.min}–${badge.max}`;
    const percent = badge.max === 0 ? [] : badge.probability?.map(fitPercent) ?? [];
    const odds = [...new Set(percent)].join("–");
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
  clearTimeout(bgaBadgeTimeout);
  // The side panel renews the lease while open. Closing or switching tabs stops renewals.
  bgaBadgeTimeout = setTimeout(clearBgaBadges, 2400);
  return true;
}
