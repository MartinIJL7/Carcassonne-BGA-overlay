const size = 72;
const midpoint = size / 2;
const angles = { N: 0, E: Math.PI / 2, S: Math.PI, W: Math.PI * 1.5 };
const ends = { N: [36, 0], E: [72, 36], S: [36, 72], W: [0, 36] };
const cityShapes = {
  NESW: [[0, 0], [72, 0], [72, 72], [0, 72]],
  NEW: [[0, 0], [72, 0], [72, 72], [58, 60], [49, 48], [23, 48], [14, 60], [0, 72]],
  EW: [[0, 0], [15, 16], [57, 16], [72, 0], [72, 72], [57, 56], [15, 56], [0, 72]],
  NW: [[0, 0], [72, 0], [61, 13], [50, 20], [33, 23], [23, 33], [20, 50], [13, 61], [0, 72]],
  N: [[0, 0], [72, 0], [61, 10], [50, 18], [36, 22], [22, 18], [11, 10]]
};

function tileRandom(code) {
  let state = code.charCodeAt(0);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function patch(context, x, y, width, height, color) {
  context.beginPath();
  context.ellipse(x, y, width, height, 0, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
}

function drawMeadow(context, random) {
  const meadow = context.createLinearGradient(0, 0, size, size);
  meadow.addColorStop(0, "#a8be66");
  meadow.addColorStop(0.52, "#7b9f4f");
  meadow.addColorStop(1, "#527a43");
  context.fillStyle = meadow;
  context.fillRect(0, 0, size, size);
  for (let index = 0; index < 280; index++) {
    const color = index % 2 ? "#304c3226" : "#f0d98a32";
    patch(context, random() * size, random() * size, random() * 2.8 + 0.3, random() * 1.5 + 0.3, color);
  }
  for (let index = 0; index < 20; index++) {
    const x = 4 + random() * 64;
    const y = 4 + random() * 64;
    patch(context, x + 1, y + 1, 2.5, 1.8, "#314b326b");
    patch(context, x, y, 2, 1.6, "#507047");
    patch(context, x - 0.5, y - 0.3, 1.1, 0.8, "#9eac60");
  }
}

function drawRoof(context, x, y, width, height, color) {
  context.fillStyle = "#49332960";
  context.fillRect(x + 1.6, y + 1.9, width, height);
  context.fillStyle = "#dec09b";
  context.fillRect(x, y, width, height + 1);
  context.fillStyle = color;
  context.fillRect(x - 0.4, y - 0.8, width + 0.8, height);
  context.fillStyle = "#301f263a";
  context.fillRect(x - 0.4, y + height / 2 - 0.8, width + 0.8, height / 2);
  context.fillStyle = "#ffd1a967";
  context.fillRect(x, y + height / 2 - 1.1, width, 0.6);
}

function drawCity(context, edges, random) {
  context.save();
  if (edges.length === 1) {
    context.translate(midpoint, midpoint);
    context.rotate(angles[edges]);
    context.translate(-midpoint, -midpoint);
  }
  const points = cityShapes[edges.length === 1 ? "N" : edges];
  const path = new Path2D();
  path.moveTo(...points[0]);
  for (const point of points.slice(1)) path.lineTo(...point);
  path.closePath();

  context.save();
  context.clip(path);
  context.fillStyle = "#c19d76";
  context.fillRect(0, 0, size, size);
  const roofColors = ["#9d573c", "#b2714e", "#8e4a3d", "#a9845b", "#6f7a73"];
  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 9) {
      if (random() < 0.12) continue;
      const color = roofColors[Math.floor(random() * roofColors.length)];
      drawRoof(context, x + random() * 2, y + random() * 2, 4.5 + random() * 3, 3.8 + random() * 2, color);
    }
  }
  context.restore();

  context.lineJoin = "round";
  context.strokeStyle = "#465339";
  context.lineWidth = 4;
  context.stroke(path);
  context.strokeStyle = "#e3d2aa";
  context.lineWidth = 2.5;
  context.stroke(path);
  context.setLineDash([2, 3]);
  context.strokeStyle = "#9c8765";
  context.lineWidth = 1.2;
  context.stroke(path);
  context.restore();
}

function drawRoads(context, roads) {
  if (!roads.length) return;
  context.beginPath();
  if (roads.length === 2) {
    context.moveTo(...ends[roads[0]]);
    if (roads === "EW") context.bezierCurveTo(51, 36, 24, 45, 0, 36);
    else if (roads === "NS") context.bezierCurveTo(36, 23, 29, 49, 36, 72);
    else context.quadraticCurveTo(midpoint, midpoint, ...ends[roads[1]]);
  } else {
    for (const edge of roads) {
      context.moveTo(...ends[edge]);
      context.quadraticCurveTo((ends[edge][0] + midpoint) / 2 + 1, (ends[edge][1] + midpoint) / 2 - 1, midpoint, midpoint);
    }
  }
  context.lineJoin = "round";
  context.lineWidth = 6.5;
  context.strokeStyle = "#6e6445";
  context.stroke();
  context.lineWidth = 4.3;
  context.strokeStyle = "#dec497";
  context.stroke();
  if (roads.length > 2) {
    patch(context, 36, 36, 5, 4, "#d0b386");
    drawRoof(context, 32, 30, 5, 4, "#a66044");
    drawRoof(context, 38, 37, 4, 3, "#8d5140");
  }
}

export function tileImage(tile) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * 2;
  const context = canvas.getContext("2d");
  context.scale(2, 2);
  const random = tileRandom(tile.code);
  drawMeadow(context, random);
  drawRoads(context, tile.roads);
  for (const city of tile.cities) drawCity(context, city, random);

  if (tile.feature === "monastery") {
    patch(context, 36, 36, 13, 13, "#c8bc82");
    drawRoof(context, 31, 25, 10, 20, "#85584d");
    drawRoof(context, 27, 32, 18, 8, "#9e6554");
    drawRoof(context, 33, 31, 6, 8, "#725a4d");
  }
  const image = new Image(canvas.width, canvas.height);
  image.className = "tile-art";
  image.alt = "";
  image.src = canvas.toDataURL("image/png");
  return image;
}
