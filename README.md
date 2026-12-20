# ShadowSeat

**Offline solar-geometry seat picker for Even Realities G2 smart glasses (+ R1 ring).**

Pick the shady (or sunny) side of any train, tram, or elevated metro in 1 second — zero cloud, zero GPS, zero API keys, zero waiting.

**Live Web Demo:** https://antoine-olivier.github.io/shadowseat/  
**Privacy Policy (EN/FR):** https://antoine-olivier.github.io/shadowseat/privacy.html  
**Even Hub Package ID:** `com.antoineolivier.shadowseat` (`v0.1.0`, SDK `0.0.16`, `permissions: []`)


![ShadowSeat Eclipse default HUD](./media/shadowseat-eclipse-hero.png)

## Why ShadowSeat?

Sunlight rarely hits both sides of a rail line equally, and broadside perpendicular glare hits harder than glancing rear sun (`cos(alt) · |sin(rel)|`). ShadowSeat computes exact NOAA/Meeus solar geometry on-device with DST-aware IANA timezones (`CET`/`CEST`, `GMT`/`BST`, `EST`/`EDT`, `JST`) and renders directly to the G2 `576×288` monochrome green 4-bit waveguide (`0` = transparent glass).

## 4 Live Optical Watch-Faces

![ShadowSeat 4 watch-faces comparison](./media/shadowseat-watchfaces-2x2.png)

- **Eclipse (default)** — 1-tile broken astronomical ring (`40.5 KB`, ~`110 ms` estimated atomic push, `75%` clear glass).
- **SBB Dual-Rail** — Swiss punched stencil `L`/`R` plate + legend-free dual glare rails (`1-tile` mode/seat flip).
- **Open Aisle** — `288 px` unobstructed center corridor with peripheral glare bars.
- **Carved POV** — First-person seated bay with Bayer `4×4` halftone glare shading.

## Features

- **10 built-in verified corridors**: Paris (`M6`, `M2 viaduct`, `RER A`, `RER B`), Clermont-Ferrand (`Tram A`), Lyon (`T1`), Bordeaux (`Tram A`), London (`DLR`), New York (`Line 7`), Tokyo (`Yamanote`).
- **Offline custom tracks**: import `.gpx`, `.geojson`, GTFS `shapes.txt` / `stops.txt` (auto-simplified `≤ 48` points, strict validation, linear `O(N)` parser), or export GPX.
- **Bilingual companion UI**: `EN | FR` live toggle (`app.json`: `supported_languages: ["en", "fr"]`). Compact glasses HUD tokens stay universal (`LEFT`/`RIGHT`/`SHADE`/`SUN`/`FWD`/`REV`) to prevent clipping across fixed-width containers.
- **Full edge-state handling**: mid-ride `FLIP +Xm`, `NIGHT` (crescent + 4 stars), `100% TUNNEL`, `EITHER`, backward-facing seats (`REV`), antimeridian crossing, and intra-segment sunrise/sunset sub-stepping.

## Controls (Even R1 + Temples)

| Input | Action |
|---|---|
| R1 Ring click | Flip travel direction (`outbound ↔ return`) |
| Right Temple (`eventSource: 1`) | Toggle `SHADE ↔ SUN` |
| Left Temple (`eventSource: 3`) | Toggle `FWD ↔ REV` seat facing |
| Swipe Up / Down | Cycle transit corridors |
| Root Double-Tap | Clean exit via `shutDownPageContainer(1)` |

## Local Development

```bash
npm install
npm test
npm run build
npm run preview
```

## Verification Status

- `node --test` : **33/33** unit & regression tests pass (solar geometry, manifest QA, official `24×24` `#F4F4F4` `2×2`-block icon, GPX/GeoJSON/GTFS importers, DST/IANA, XSS hardening, `O(N)` GPX parsing, EN/FR parity).
- Async bridge mock (`verify_bridge.mjs`) : **PASS** (incl. protobuf3 zero-elided `CLICK_EVENT = 0` on sourced `sysEvent`, queue merge, retry, rebuild convergence).
- TypeScript `tsc --noEmit` : **0 errors** against `@evenrealities/even_hub_sdk@0.0.16`.
- Official `@evenrealities/evenhub-cli` pack : `shadowseat.ehpk` verified (`warnings: []`, `min_app_version: 2.2.10`).
- Browser & `evenhub-simulator 0.9.5` : `0` app console/CSP errors (`connect-src 'none'` intentionally blocks Tauri's simulator-only `ipc.localhost/console_log`), XSS `<svg onload=alert(1)>` neutralized.
- **Not yet tested on physical hardware**: Beta verification on physical Even G2 glasses + R1 ring (BLE latency, raw Gray8 decoding, locked-phone survival, outdoor readability > 10,000 lux).

## Privacy

100% offline (`permissions: []`, CSP `connect-src 'none'`). No GPS, no analytics, no accounts, no network requests.

## License

MIT — see [LICENSE](./LICENSE) (local staging archive; no repository published yet).
