# Reál 3D Builder: audit kvality a roadmapa

**Stav ověření:** 24. 12. 2026
**Rozsah:** zdrojový kód, dokumentace, automatické testy a poslední GitHub Actions běh. Jde o technický audit kvality, nikoli o bezpečnostní audit, certifikaci CAD aplikace ani fyzický test na mobilu.

## Shrnutí

Základ aplikace je funkční prototyp s odděleným jádrem, UI, persistencí a exportním workerem. Audit odhalil dvě konkrétní vady a obě jsou opravené: CI nemělo npm lockfile, kvůli čemuž se zastavilo před instalací; export mohl u všech skrytých dílů vytvořit prázdný GLB, zatímco STL hlásilo chybu. Repozitář nyní používá npm lockfile, workflow `npm ci` a oba formáty před spuštěním workeru odmítnou prázdný viditelný výběr.

Spolehlivá instalace a production build nyní procházejí lokálně. Zbývá získat běh nové CI konfigurace na GitHubu, rozšířit testy načítání/ukládání projektů a exportního workeru, automatizovat hlavní uživatelské scénáře a výkon větších scén ladit až na základě měření.

## Co bylo ověřeno

| Kontrola | Výsledek | Podrobnosti |
| --- | --- | --- |
| `npm test` | **Prošlo: 14/14** | Mřížka/rotace, kolize/opora, STL voxel povrch, SVG ikony a nově exportní payload i prázdný/skrytý výběr. |
| `npm run build` | **Prošlo** | Čistá instalace přes `npm ci` následovaná Vite produkčním buildem. |
| Předchozí GitHub Actions běh `51672658610` | **Selhal před instalací** | `actions/setup-node@v4` nenašel podporovaný npm lockfile. |
| Správa závislostí a workflow | **Opraveno** | Je přidán `package-lock.json`; deployment workflow instaluje deterministicky přes `npm ci`. |
| Rozsah automatických testů | **Částečný** | Tři Node testovací sady; UI interakce, persistence a celý exportní worker stále nemají browser/integration pokrytí. |
| Zařízení a výstupní soubory | **Neověřeno** | `QA-REPORT.md` uvádí, že nebyl proveden fyzický iOS/Android test ani kontrola exportů v Blenderu či sliceru. |

Audit zdrojů zahrnul `package.json`, `.github/workflows/deploy.yml`, jádro editoru, import projektů, persistenci, exportní službu/worker, testy, README a existující `QA-REPORT.md`. Poslední CI běh byl ověřen z logu GitHub Actions.

## Zjištění a doporučení

### P0 — deterministický build a CI (opraveno a ověřeno)

Původní workflow končilo v `actions/setup-node`, protože npm cache očekávala lockfile, který chyběl. Nyní je přidán `package-lock.json`, jediným správcem balíčků je npm a workflow i Windows start skripty instalují přes `npm ci`. Pull requesty do `main` spouštějí test/build, ale nespouštějí Pages deployment. GitHub Actions běh `51678721781` potvrdil instalaci, testy, build a artifact upload na feature refu; deployment byl přeskočen. Po sloučení hlavní běh `51678589951` úspěšně prošel a nasadil Pages.

Po nalezení souběhu mezi ověřovacím během a deploymentem byl concurrency group izolován podle Git refu v navazující změně; cílem je zabránit tomu, aby testovací běh jiné větve rušil deployment `main`.

**Kritérium přijetí:** čistá lokální instalace, test/build na GitHubu i post-merge Pages deployment úspěšně proběhly.

### P1 — otestovat hranice projektu, persistenci a export

- Přidat testy `loadProject` pro podporované/verzované schéma, chybné uzly, duplicitní ID, limity 5 000 uzlů, pozice, kolize a chybějící oporu. Ověřit, že import nepoškodí aktuální projekt při neplatném vstupu.
- Otestovat persistenci včetně IndexedDB, localStorage fallbacku, nedostupného úložiště, poškozeného záznamu a hlášení chyby. `load`/`list` nyní při chybě úložiště přecházejí na fallback nebo vracejí prázdný výsledek; navrhnout způsob, jak odlišit „projekt neexistuje“ od „úložiště selhalo“.
- Otestovat exportní worker a formáty GLB/STL pro více barev, osu/jednotky a podložení modelu na Z=0. Prázdný nebo plně skrytý výběr nyní oba formáty odmítají před spuštěním workeru a má pro to regresní test; skutečné výstupní soubory ale ještě nebyly validovány externím parserem/slicerem.
- Výstupní soubory ověřit nezávislým parserem/viewerem a slicerem, ne pouze testem vnitřních funkcí. Zachovat export mimo hlavní vlákno.

**Kritérium přijetí:** uvedené hraniční scénáře mají automatické regresní testy; neplatný import ani export nevytvoří úspěšně vypadající poškozený/prázdný výstup.

### P2 — automatizovat klíčové uživatelské scénáře

Přidat browser E2E pokrytí v reálném prohlížeči pro přidání, otočení a výběr dílu, přesun, zamknutí/viditelnost, undo/redo, uložení a obnovu projektu, import a export. Ověřit drawer, klávesnici, focus stavy a viewporty přibližně 360, 390 a 430 CSS px. Touch a pointer scénáře musí zahrnout `pointercancel`, přepnutí na gesto více prsty a bezpečné ukončení tažení.

Browser testy provozovat jako samostatnou CI fázi nebo workflow; jejich závislosti a dobu běhu držet odděleně od rychlé Node testovací sady. Dokumentovat i krátký manuální acceptance průchod pro iOS Safari a Android Chrome, dokud není spolehlivá automatizace reálných zařízení dostupná.

**Kritérium přijetí:** hlavní vytvořit–uložit–obnovit scénář projde automaticky; mobilní rozměry a manuální device pass mají zaznamenaný výsledek, ne pouze plán.

### P3 — výkon, přístupnost a provozní odolnost

- Změřit vykreslení a odezvu s rostoucím počtem bloků na dohodnutém referenčním zařízení. Aktuální editor vytváří samostatné mesh skupiny a při výběru testuje průsečíky proti viditelným blokům; README již upozorňuje, že větší scény budou vyžadovat instancovaný renderer. Načítání scén doplňuje occupancy mapu inkrementálně namísto opakovaného přepočtu všech vložených bloků.
- Produkční build nyní odděluje aplikační kód (57.12 kB minifikovaně) od Three.js vendor chunku (548.95 kB, 135.96 kB gzip); Vite stále hlásí upozornění na velikost vendor chunku. Stanovit výkonový rozpočet po měření reálného načtení a optimalizovat naměřené hotspoty (např. instancing či picking), ne pouze potlačit varování.
- Přidat benchmark, který zachytí regresi výkonu ve vykreslování, picking a aktualizaci occupancy po zavedení optimalizací.
- Ověřit ovládání pouze klávesnicí, čtečku obrazovky pro stavové změny, kontrast, fokus, zmenšený pohyb a dotykové cíle. Zachovat existující lokální ikony, `aria-live` stavy a cíle 48 px tam, kde již jsou použity.
- Přidat provozní diagnostiku pro neúspěšné ukládání a obnovu WebGL kontextu bez tichého maskování chyb.

**Kritérium přijetí:** pro každý optimalizační zásah existuje před/po měření; klíčové úkony jsou dostupné klávesnicí a mobilní cíle jsou ověřené na zařízení.

## Navržené pořadí realizace

1. **Stabilizace CI:** npm lockfile a `npm ci` jsou sjednoceny; ověřit novou pull-request CI na GitHubu.
2. **Spolehlivost dat:** testovat validaci importu, persistenci a chybové stavy; ověřit GLB/STL výstupní soubory a doplnit worker integration testy.
3. **Uživatelská regrese:** přidat automatické browser scénáře a popsat opakovatelný iOS/Android acceptance průchod.
4. **Kvalita ve větším měřítku:** stanovit výkonnostní a přístupnostní baseline, následně optimalizovat podle měření.

## Rozhodnutí před implementací

- Vybrat referenční mobilní zařízení/prohlížeče a požadovanou velikost realistické scény před stanovením výkonových limitů.
- Rozhodnout, zda jsou browser E2E testy součástí deployment workflow, nebo samostatného workflow s blokujícími kontrolami pro releasy.

## Odkazy v repozitáři

- `README.md` — spuštění, funkce, omezení prototypu a export.
- `QA-REPORT.md` — předchozí QA pass a ruční acceptance kroky.
- `.github/workflows/deploy.yml` — build/test/deploy pipeline.
- `tests/` — současné automatické testy.
