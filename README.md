# Carcassonne Tile Counter

A Chrome side panel for counting standard base-game Carcassonne tiles on Board Game Arena.

## Load in Chrome

1. Visit `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this project folder.
3. Open or refresh a Carcassonne table or replay. Open **Carcassonne Tile Counter** from Chrome’s **Extensions** menu.

The panel reads the board and visible discard history as you play or step through a replay. **On table** counts placed tiles. **In deck** includes both the draw pile and players’ hands, with ranges by type when BGA shows a discard without identifying it. Tiles that differ only by a shield share a row. Click **In deck** or **On table** to sort, then click again to reverse the order. Click a tile thumbnail to rotate it clockwise. The project supports the standard 72-tile inventory and both BGA tile art editions.

While the side panel is open, every empty square that shares an edge with a laid tile shows how many remaining copies fit in any rotation. A square with no fits shows 0. Personal odds estimate the chance of a new fitting draw before game end, assuming the square's current neighbors and ordinary turn order. Odds are omitted when the visible table does not establish your future draws.

Shift-click a fit count to inspect that square in the sidebar. Each row shows the remaining copies of that type, your chance of drawing at least one, and a thumbnail in a fitting orientation. **All tiles** returns to the full counter.

On tables and replays with second-edition artwork, a colored dot identifies who placed each tile that can be matched to the English placement log.

When you select a position for your tile, amber badges with dashed borders show the fit counts and draw odds across the board as if that tile were already placed. This works before confirming your own placement and while trying a placement on an opponent’s turn. Shift-click an amber badge to see the preview matches.

After updating the project files, click **Reload** on the extension card in `chrome://extensions`, then refresh the BGA tab.

## Check the extension

With the extension loaded, copy its ID from `chrome://extensions` and open `chrome-extension://<extension-id>/tests/counter.html` in Chrome. The test page checks the tile catalog, counter, and BGA adapter with rendered fixtures.
