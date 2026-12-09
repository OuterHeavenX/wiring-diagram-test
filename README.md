# Wiring Diagram App

A wiring-diagram drawing app for HVAC work. Draw diagrams with pre-drawn devices: fans, relays, contactors, valves, controllers, sensors, thermostats. It includes a Pelican section (Z8/24 zone controller, TA1, TC1–TC4 thermostats, Pearl Economizer Controller, Thermostat Wiring Module).

## Using it

Open `index.html` in a browser, or turn on GitHub Pages for this repo (Settings → Pages → Deploy from branch → `main`, root).

- **Wiring:** tap a terminal, then tap another terminal to connect them. Tap a wire instead to tie onto it; a dot marks the tie. A new wire takes the color of the wire it ties onto, or of a wire already on the terminal you land on.
- **Saving:** diagrams save automatically in the browser you're using.
- **Backups:** ⋯ menu → **Back up all diagrams** downloads every diagram as one `.wiring.json` file. **Import diagram file…** brings a file back, or moves diagrams to another phone or computer. **Export diagram file** saves just the open diagram.
- **iPhone tip:** in Safari, tap Share → **Add to Home Screen**. The app then opens full screen and works with no signal. Safari also keeps its saved diagrams, whereas a website you haven't visited in 7 days gets its storage cleared.
- **Updates:** ⋯ menu → **Check for updates** compares your copy with the live site. If there's a newer version, tap it again to install; the open diagram is saved first.
- **Pictures:** ⋯ menu → **Export as SVG** or **PNG**.

## Changing the app

The code lives in `src/`. `index.html` at the top level is **built** from it. Don't edit `index.html` by hand.

```
src/
  App.jsx                 the editor screen (header, menu, canvas, panels)
  components/             canvas items (devices, wires), device palette, buttons
  devices/library.jsx     every device: drawing, terminals, palette category
  devices/shapes.jsx      shared drawing styles and helpers
  lib/router.js           wire routing (path finding around devices)
  lib/routing.js          runs routing in the background, keeps the screen smooth
  lib/storage.js          saving to the browser, upgrading older saved data
  lib/diagram.js          diagram data format and clean-up
  lib/exporters.js        SVG / PNG / diagram-file export and import
  lib/history.js          undo / redo
  styles.css              Tailwind + app styles
  index.html, sw.js       page template and offline service worker
scripts/build.mjs         builds index.html + sw.js
scripts/test.mjs          quick checks
```

The version number shown in the app (canvas corner and bottom of the ⋯ menu) comes from `version` in `package.json`. Bump it when you ship a change.

To build on your own computer, run `npm install` once, then `npm run build` and `npm test`.

When you push changes to `src/` on GitHub, the **Build** action rebuilds `index.html` for you.

### Adding a device

Add an entry to `DEVICES` in `src/devices/library.jsx`; the comment at the top of that file explains each field. Never rename an existing device `type` or terminal `id`, because saved diagrams refer to them.

## History

Originally built in Muse and exported as a single compiled file. Version 2 recovered readable source from that export and fixed several problems:

- Dragging is smooth on big diagrams. Wire layout no longer reruns on every finger movement, and it now runs in the background.
- New users start with an empty diagram instead of a leftover test layout.
- Backup, export and import of diagram files.
- Saved data that can't be read is backed up instead of overwritten.
- PNG export works on big diagrams on iPhone and shows an error if it fails.
- Works offline and can be installed to the Home Screen.
- Two open tabs no longer overwrite each other's changes.
- Pinch-zoom works when a finger starts on a device. Two-finger trackpad scrolling pans instead of zooming.
- Curved wires leave terminals in the direction the terminal faces.
- Clear error messages instead of silent failures.

Diagrams saved by version 1 are upgraded automatically the first time version 2 opens.
