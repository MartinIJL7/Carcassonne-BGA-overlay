# Carcassonne Tile Counter

A Chrome side panel for counting standard base-game Carcassonne tiles on Board Game Arena.

## Load in Chrome

1. Visit `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this project folder.
3. Open or refresh a Carcassonne table or replay. Open **Carcassonne Tile Counter** from Chrome’s **Extensions** menu.

The panel reads the board and visible discard history as you play or step through a replay. **On table** counts placed tiles. **In deck** includes both the draw pile and players’ hands, with ranges by type when BGA shows a discard without identifying it. Tiles that differ only by a shield share a row. Click **In deck** or **On table** to sort, then click again to reverse the order. The project supports the standard 72-tile inventory and both BGA tile art editions.

After updating the project files, click **Reload** on the extension card in `chrome://extensions`, then refresh the BGA tab.

## Check the extension

With the extension loaded, copy its ID from `chrome://extensions` and open `chrome-extension://<extension-id>/tests/counter.html` in Chrome. The test page checks the tile catalog, counter, and BGA adapter with rendered fixtures.
