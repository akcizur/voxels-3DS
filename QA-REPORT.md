# QA report – Reál 3D Builder / Dark Studio

## Checks completed in the build workspace

- JavaScript syntax check (`node --check`) across the app, UI modules, core modules, worker and tests: passed.
- Node test suite: **12/12 passed**. Includes grid snapping, rotation, collisions, support, STL exposed-face generation and the local SVG icon helper.
- HTML parsing: passed.
- Static HTML element IDs: **33 unique IDs**, no duplicates.
- CSS structural brace check: passed.
- Local relative module import targets: all present.
- Reference gallery manifest: **41 JPEG files** listed and present.
- SVG icon coverage: header, camera controls, editor dock, selection actions, parts search, scene visibility/lock, export actions, settings, dialogs and confirmations use the local icon kit.
- No remote icon font/CDN or added UI framework dependency; icons are inline SVG generated from `src/ui/icons.js`.
- Searchable parts library and Escape-to-close drawer interaction are wired.
- Mobile hit areas for main icon actions, view controls and scene actions use a 48 px target.
- Three.js scene palette updated for Dark Studio; the distance-faded anti-aliased shader grid, PCF soft shadow receiver, shadow intensity, selected outlines and mint ghost preview are configured.
- Existing project JSON import limits, visibility filtering, ghost placement rotation, integer grid and export geometry code remain in place.

## Checks not completed

- `npm install` / `npm run build` could not complete because the npm registry hostname could not be resolved (`EAI_AGAIN registry.npmjs.org`). No successful Vite production build is claimed.
- No live WebGL interaction test completed because Three.js could not be installed in this workspace.
- A headless Chromium visual capture timed out; visual appearance still needs acceptance testing in a normal browser session.
- GLB/STL output has not been opened in Blender or a slicer. Axis and unit conversion are implemented in the export worker, but a real-file export test remains required.
- No physical iOS/Android device test has been performed. Haptic behaviour and responsive thumb reach require device validation.

## Recommended manual acceptance pass

1. Install dependencies with network access and run `npm run build`.
2. Open at phone widths around 360, 390 and 430 CSS px; verify dock, drawer and 48 px touch targets around system safe areas.
3. Test top-bar, dock, context actions, left-handed mirroring, drawer Escape close and part search.
4. Add 1×1, 2×1 and 2×2 blocks; rotate previews, test overlaps and unsupported placements, then drag an existing block.
5. Test camera orbit, zoom/pan, undo/redo, lock, visibility, duplicate and delete.
6. Reload the page and confirm the project is restored from IndexedDB.
7. Export GLB and STL; inspect GLB in a viewer, and confirm STL is upright, in millimetres and rests on Z=0 in a slicer.
8. Repeat on iOS Safari and Android Chrome, including reduced-motion settings and one-handed left/right layouts.
