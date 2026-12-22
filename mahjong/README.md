# Mahjong at the Jade Table

A 3D multiplayer Mahjong game for two to four players, each on their own phone or computer. Classic rules, ivory-and-jade tiles with raised relief, three photoreal rooms (café, kitchen, backyard pool), live camera avatars and voice, and practice games against bots.

Live version (Claude artifact): https://claude.ai/artifact/7GnL5oD3MgYifSUMsWGyYK

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page layout, all styles, the start screen, lobby, scoreboard, menus and panels |
| `main.js` | Game flow: tables, seats, turns, calls, scoring screens, invites, call history, camera and voice |
| `game.js` | Classic Mahjong rules engine (deal, draws, discards, Pung/Kong/Chow, winning hands, scoring) |
| `scene.js` | The 3D table in three.js: tiles with real relief, rooms, camera moves, touch and mouse controls |
| `tiles.js` | Loads the tile face artwork |
| `faces/` | 42 tile faces: colour (`NN.jpg`), height map (`NN_h.png`) and normal map (`NN_n.jpg`) |
| `rooms/` | Room backdrops, table woods and the jade texture for tile backs |
| `brand/` | Logo, wordmark, start-screen artwork and the animated logo layers |
| `mat.jpg` | The peacock table mat |

## Running it

The page loads three.js r128 from cdnjs and has no build step: serve the folder with any static server, for example

```
cd mahjong
python3 -m http.server 8000
```

then open http://localhost:8000.

Practice games against bots work anywhere. Online tables, invites, live camera avatars and voice use Claude artifact capabilities (`db`, `room`, `user`, `camera`, `microphone`, `ui`) and only work when the page runs as a Claude artifact.
