# Reál 3D Builder

Mobilně orientovaný blokový 3D editor postavený na Three.js. Tento balíček je samostatný nový prototyp vytvořený podle dodané architektonické specifikace. Původní zdrojový kód prototypu nebyl součástí `111.zip` (archiv obsahoval 41 referenčních obrázků), takže nejde o přímý patch původního projektu.

## Spuštění ve Windows

1. Nainstalujte Node.js 20 nebo novější.
2. Rozbalte archiv.
3. Spusťte `start.bat` nebo v PowerShellu `./start.ps1`.
4. Při prvním spuštění se nainstalují závislosti a Vite otevře lokální adresu.

Ruční spuštění (uzamčené verze závislostí):

```bash
npm ci
npm run dev
```

Produkční sestavení a testy:

```bash
npm test
npm run build
npm run preview
```

## Ovládání

- **Díly** – otevře knihovnu bloků a barev.
- **Přidat** – zapne ghost preview; klepnutím díl vložíte, tažením zvolíte polohu, ikonkou otočení `90°` nebo klávesou `R` otočíte náhled a tlačítkem Vložit potvrdíte polohu.
- **Scéna** – seznam objektů, viditelnost, uzamčení a galerie 41 referenčních obrázků.
- **Export** – GLB, STL a JSON.
- Klepnutí na díl jej vybere. Další tažení vybraného dílu přesune po vodorovné rovině.
- Tažení na prázdné ploše otáčí kamerou; dva prsty používají OrbitControls pro pan/zoom.
- `R` otočí náhled ve vkládacím režimu nebo vybraný díl o 90°, `Ctrl+Z` vrací změnu, `Ctrl+Shift+Z` ji opakuje, `Esc` ukončí režim vkládání.

## Geometrie a ukládání

Editor ukládá pozice bloků jako celočíselnou kotvu nejnižšího rohu `[x, y, z]`. Půdorys se při liché rotaci 90° přepne, kotvící roh zůstává stabilní a hrany zůstávají na celočíselných čarách rastru. Výška vrstvy je `0.5` jednotky; běžné bloky mají dvě vrstvy a desky jednu. Kolizní mapa používá bitově balený celočíselný klíč. Umístění kontroluje překryv a alespoň jednu podpůrnou buňku pod půdorysem.

Projekty se automaticky ukládají do IndexedDB; při nedostupnosti IndexedDB se použije localStorage. JSON import je omezen na 10 MB a nejvýše 5 000 blokových uzlů. Exportní worker vytváří GLB v metrech (1 modulární jednotka = zvolený počet mm). STL skládá z obnažených povrchů obsazených buněk (bez vnitřních stěn mezi dotýkajícími se díly), převádí osu +Y na +Z, škáluje na milimetry a posouvá model na tiskovou podložku.

## Struktura

```text
src/
  core/
    EditorCore.js        Three.js scéna, pointer interakce, výběr a render loop
    GridMath.js          Rozměry, parita, celočíselná mřížka a kolize
    VoxelSurface.js      Povrch STL bez vnitřních stěn mezi buňkami
    CommandHistory.js    Undo/Redo pomocí reverzibilních změn
    Persistence.js       IndexedDB + localStorage fallback
    HapticBridge.js      Web Vibration API a volitelné hostitelské mosty
    ExportService.js     Předání exportu do Web Workeru
    export.worker.js     GLB/STL pipeline
  ui/
    AppUI.js             Knihovna dílů, scéna, export, nastavení a reference
    icons.js             Lokální SVG ikony a jejich hydratace
  styles.css             Responzivní Dark Studio UI kit
public/reference/        41 obrázků z dodaného archivu
 tests/gridmath.test.js       Testy matematického jádra
 tests/export-service.test.js Testy exportních dat a prázdných scén
 tests/ui-icons.test.js       Testy lokální SVG sady ikon
```

## Poznámky k rozsahu prototypu

Toto je funkční vývojový základ, ne certifikovaný produkční CAD systém. Ještě nejsou implementované skupiny a stromová hierarchie uzlů, vícečetný výběr, transformační gizma, natívní iOS haptika bez hostitelského mostu, offline PWA cache ani automatické testy dotykového chování na fyzických telefonech. Přímé přesouvání je v této verzi omezené na vodorovnou rovinu; umísťování nového dílu umí cílit také na horní a boční plochy bloků. Výkon pro velmi velké scény bude vyžadovat doplnění instancovaného rendereru.

## GitHub Pages

Workflow `.github/workflows/deploy.yml` sestaví aplikaci a publikuje `dist` na GitHub Pages po pushi do větve `main`. V nastavení repozitáře musí být jako zdroj Pages zvolen **GitHub Actions**. Vite používá relativní `base: './'`, takže funguje i v podadresáři repozitáře.


## Dark Studio UI kit (2026)

The editor now ships with a dark-first component skin built on CSS design tokens and a local inline-SVG icon set (Lucide-style stroke icons; no external icon CDN or font request, and no additional runtime dependency). The UI kit includes glass panels, keyboard/focus states, mobile-safe touch targets, responsive drawers, searchable parts, export cards, scene rows, status chips, confirmation overlays, and reduced-motion support.

The Three.js viewport uses a dark radial stage, a distance-faded anti-aliased shader grid, higher-contrast selection edges, translucent mint placement previews, and a soft PCF directional shadow pass on the receiving ground plane. Scene rendering remains demand-driven; shadow maps are refreshed when the model changes.

### UI files

- `src/ui/icons.js` — local icon definitions and icon hydration helper.
- `src/styles.css` — design tokens, component styles, responsive rules, and Dark Studio skin.
- `src/ui/AppUI.js` — editor panels, search, actions, and accessible icon labels.
