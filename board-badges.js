const bgaFitBadges = new Map();
let bgaBadgeLayer;
let bgaBadgeTimeout;

function clearBgaBadges() {
  clearTimeout(bgaBadgeTimeout);
  bgaBadgeLayer?.remove();
  bgaBadgeLayer = null;
  bgaFitBadges.clear();
}

function fitPercent(value) {
  if (value > 0 && value < 0.005) return "<1%";
  if (value < 1 && value >= 0.995) return ">99%";
  return `${Math.round(value * 100)}%`;
}

function paintBgaBadges(grid, badges) {
  if (!grid || !badges.length) {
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
  }

  const active = new Set();
  for (const badge of badges) {
    const square = `${badge.x},${badge.y}`;
    active.add(square);
    const count = badge.min === badge.max ? String(badge.min) : `${badge.min}–${badge.max}`;
    const percent = badge.max === 0 ? [] : badge.probability?.map(fitPercent) ?? [];
    const odds = [...new Set(percent)].join("–");
    const lines = [count, odds].filter(Boolean);
    const signature = lines.join("\n");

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
        background: "rgba(25, 45, 37, .88)",
        font: "600 14px/1.1 system-ui, sans-serif",
        textAlign: "center",
        whiteSpace: "nowrap",
        pointerEvents: "none"
      });
      bgaBadgeLayer.appendChild(element);
      existing = { element, signature: "" };
      bgaFitBadges.set(square, existing);
    }

    existing.element.style.left = `${originX + badge.x * stepX}px`;
    existing.element.style.top = `${originY + badge.y * stepY}px`;
    if (existing.signature !== signature) {
      existing.element.replaceChildren(...lines.map((text, index) => {
        const line = game.createElement("span");
        line.textContent = text;
        if (index === 0) line.style.fontSize = "20px";
        return line;
      }));
      existing.signature = signature;
    }
  }

  for (const [square, { element }] of bgaFitBadges) {
    if (active.has(square)) continue;
    element.remove();
    bgaFitBadges.delete(square);
  }

  clearTimeout(bgaBadgeTimeout);
  // The side panel renews the lease while open. Closing or switching tabs stops renewals.
  bgaBadgeTimeout = setTimeout(clearBgaBadges, 2400);
  return true;
}
