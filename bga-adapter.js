const readBgaSnapshot = (() => {
  const gameSelector = ".bgagame-carcassonne";
  const discardPattern = /cannot play and discards|kann das Plättchen nicht anlegen und wirft es ab|ne peut pas jouer et défausse/i;
  const firstEditionGrid = [
    [1, 2, 4, 7, 9, 12, 14, 15, 17, 19, 22, 22, 27, 30, 33, 36, 40, 40, 48, 48, 48, 57, 57],
    [61, 62, 66, 68, 69, 72]
  ];

  function isVisible(element) {
    return element?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ?? false;
  }

  function gridIndex(percent, intervals) {
    const index = Math.round(percent * intervals / 100);
    return index >= 0 && index <= intervals && Math.abs(percent - index * 100 / intervals) < 0.05
      ? index : null;
  }

  function visibleSprite(element) {
    if (!isVisible(element)) return null;
    const position = element.style.backgroundPosition.match(/^(-?[\d.]+)%\s+(-?[\d.]+)%$/);
    if (!position) return null;
    const classic = element.classList.contains("first_edition");
    const column = gridIndex(Number(position[1]), classic ? 22 : 15);
    const row = gridIndex(Number(position[2]), classic ? 3 : 9);
    if (column == null || row == null) return null;
    if (classic) return { typeId: firstEditionGrid[row]?.[column] ?? null };
    return { id: row * 16 + column + 1 };
  }

  function readDeck(game) {
    const block = game.getElementById("remainingblock");
    if (!isVisible(block)) return null;
    const text = block.innerText.trim();
    const numbers = text.match(/\b\d{1,3}\b/g) ?? [];
    const number = (numbers.length === 1 ? numbers[0] : null) ??
      text.match(/(?:tiles? (?:left|remaining)|remaining tiles?|tiles? in (?:the )?(?:bag|deck))\s*[:：]?\s*(\d{1,3})\b/i)?.[1] ??
      text.match(/\b(\d{1,3})\s+(?:tiles? (?:left|remaining)|remaining tiles?)\b/i)?.[1];
    return number == null ? null : Number(number);
  }

  function readDiscards(game) {
    // The main log follows the board during a replay. The replay navigation log can contain later turns.
    return [...game.querySelectorAll("#logs .log_replayable")]
      .filter(entry => isVisible(entry) && discardPattern.test(entry.innerText))
      .map(entry => visibleSprite(entry.querySelector(".tile_art")) ?? {});
  }

  function snapshot(page = document) {
    const frame = page.querySelector("iframe#gameIframe");
    const game = frame ? frame.contentDocument : page;
    // Let a separately injected reader answer when the board is in a cross-origin frame.
    if (!game) return null;
    if (frame && game.URL === "about:blank" && !game.querySelector(gameSelector)) return { state: "loading" };
    if (!game.querySelector(gameSelector)) return { state: "other-game" };
    const board = game.getElementById("map_container");
    if (!board) return { state: "loading" };

    const placed = [...board.querySelectorAll(".bdtile[id^='tile_']")]
      .filter(element => isVisible(element) && /^tile_\d+$/.test(element.id))
      .map(element => Number(element.id.slice(5)));
    if (!placed.length) return { state: "loading" };

    // BGA uses tile 36 as the standard starter. River replaces it during setup.
    const pile = readDeck(game);
    const discards = readDiscards(game);
    const revealedIds = [...placed, ...discards.flatMap(tile => tile.id == null ? [] : [tile.id])];
    const unsupported = !placed.includes(36) ||
      (pile != null && pile + placed.length > 72) ||
      revealedIds.some(id => id < 1 || id > 72) ||
      ["handtile1", "handtile2"].some(id => visibleSprite(game.getElementById(id)));
    return unsupported ? { state: "unsupported" } : { state: "ready", placed, discards };
  }

  return snapshot;
})();

globalThis.chrome?.runtime?.onMessage?.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.type !== "read-carcassonne-table") return;
  // The shell can read a same-origin game iframe directly, so only one listener replies.
  if (window.frameElement?.id === "gameIframe") return;
  const snapshot = readBgaSnapshot();
  if (snapshot && (window === window.top || snapshot.state !== "other-game")) reply(snapshot);
});
