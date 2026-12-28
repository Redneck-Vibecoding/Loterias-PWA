# [1.13.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.12.0...v1.13.0) (2026-12-28)


### Features

* **ui:** implement native horizontal CSS scroll-snap tab pager on mobile ([dee5d20](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/dee5d20afe78444ced54f483b8ba8ab943b20891))

# [1.12.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.11.0...v1.12.0) (2026-12-28)


### Features

* **ui:** lock viewport zoom, adapt mobile forms, and add swipe tab navigation ([54872a0](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/54872a0a98ee3a39a3aaeb909fe834b7bd9020c6))

# [1.11.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.10.0...v1.11.0) (2026-12-28)


### Bug Fixes

* **pwa:** enable autoUpdate, iOS Safari resume update checks, and fix release sync ([64b331d](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/64b331db3fb0f8bc24955309a0941e42a601f46e))
* **sorteos:** parse RTVE Navidad major-prize colspan rows for pedrea verification ([b8207a5](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/b8207a50e2536b34ad1c93ff585ed14a3f455ed8))


### Features

* **verification:** fix Navidad prize detection, automate checks on sync, and add home status indicators ([cdc95a8](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/cdc95a87677e06fbe19f359c9bbb417c953c7f7e))

# [1.10.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.9.0...v1.10.0) (2026-12-28)


### Features

* **sync:** add startup Google Drive reconnect modal and home sync button ([02449c5](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/02449c521b9ecee17f0646825aa0f7702294f406))

# [1.9.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.8.5...v1.9.0) (2026-12-28)


### Features

* **scanner:** decode SELAE QR and Lotería Nacional barcodes locally into ticket form ([00fc050](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/00fc0502287ed7992b8a2adf3e3fd4d06623ad1c))

## [1.8.5](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.8.4...v1.8.5) (2026-12-27)


### Bug Fixes

* **ocr:** avoid oversharpening digits and tolerate OCR digit confusions in dates and stars ([c672736](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/c6727366644cabf30bd3959ac4a75a8c22f30edc))

## [1.8.4](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.8.3...v1.8.4) (2026-12-27)


### Bug Fixes

* **cropper:** select full ticket image by default to avoid clipping OCR and QR ([0617de4](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/0617de42010efeccc1300e8b536c585bbcc404c6))

## [1.8.3](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.8.2...v1.8.3) (2026-12-27)


### Bug Fixes

* **scanner,ocr:** fix local barcode/QR scanning, ticket OCR, and multi-date draws ([41f8cf0](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/41f8cf0b1b486496fd606501ae30f6f1cf59874f))

## [1.8.2](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.8.1...v1.8.2) (2026-12-26)


### Bug Fixes

* **ci:** replace pull_request_target action with inline PR title check ([b6d7910](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/b6d7910ccbe18007971acde92fd616bc1d82d7a4))
* **deps:** apply non-breaking npm security updates ([763c93f](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/763c93fb285eba2b4e2b2aec9091130e55e3a119))

## [1.8.1](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.8.0...v1.8.1) (2026-12-24)


### Bug Fixes

* **security:** bundle Nuxt UI Lucide icons locally and disable Iconify API fallback ([685c747](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/685c7474650db4aabee7f87c5a154698c6b94e13))

# [1.8.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.7.0...v1.8.0) (2026-12-24)


### Bug Fixes

* **ci:** sync lockfile optional peer for npm 10 and upgrade workflows to Node 22 ([7c5832e](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/7c5832e9423e11907297d2e13a5c7e59af1c54c8))
* **security:** harden Google OAuth session, invite confirmation, photo URLs, and CSP ([886e3b1](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/886e3b11cd2a6526f9ce3bf645aa303360fc79b6))


### Features

* **security:** migrate Google Drive to least-privilege drive.file scope with Google Picker ([b9d2d46](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/b9d2d464a2fc3dd8480e6f310f01ad5058a2291f))

# [1.7.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.6.2...v1.7.0) (2026-12-17)


### Features

* **changelog:** open commit-based changelog popup from version badge ([04551cc](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/04551cc240792da19dcacea5bf94f2c559faf693))

## [1.6.2](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.6.1...v1.6.2) (2026-12-17)


### Bug Fixes

* install modern-web-guidance, fix DrawResultForm parsing, and expand test coverage ([817d21b](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/817d21b2577dc849924c8443d5083a5d5896302d))

## [1.6.1](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.6.0...v1.6.1) (2026-12-15)


### Bug Fixes

* **tickets:** remove sample tickets data and start with a clean state ([845b156](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/845b15677aece97cb6f756cd0df3a699b7b090e4))

# [1.6.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.5.0...v1.6.0) (2026-12-15)


### Features

* **sync:** add shared lottery ticket synchronization via Google Drive ([6c592ec](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/6c592ecb07c64df8ed84c1d784199f006cf20cf2))

# [1.5.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.4.0...v1.5.0) (2026-12-15)


### Features

* **sorteos:** add public Spanish cloud fallback for results fetcher and mobile auto-sync ([05970af](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/05970afa1726399485fe7c0653a2c8f5c33bf52f))

# [1.4.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.3.2...v1.4.0) (2026-12-09)


### Features

* **comprobacion:** add core SELAE draw checker engine, store and IndexedDB repo ([36255a5](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/36255a5e0e343c717b752bccae0dadfe52c1c95f))
* **comprobacion:** add draw results UI, confirmation panel and claim deadline alerts ([34ccd18](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/34ccd18f756b48830ed094bd0b3db74d4c6c122a))
* **comprobacion:** add ticket adapter, verification composable and unit tests ([c6950de](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/c6950deb5d9d3de4e6792fc4d4d69e4a79ed5e49))
* **nacional:** add Lotería Nacional verification, ticket presets and game stats filter ([7ac6596](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/7ac659654a188d52a702450719e47fa0161813e2))
* **scanner:** add local barcode and QR scanner for lottery tickets ([a0e45a8](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/a0e45a84739512d38ee6476c0d1e2c7c5b8027ee))
* **sorteos:** añadir obtención automática de resultados SELAE, histórico de 10 sorteos y caché offline ([79316b4](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/79316b4b56f223418801b9d5375d9b080ad02a62))
* **version:** add dev version suffix on non-main builds and show release date inside version badge ([1cd701d](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/1cd701d48a92981f9c3fad172c30737a5eea8d54))

## [1.3.2](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.3.1...v1.3.2) (2026-11-24)


### Bug Fixes

* **settings:** align version notice left and share button right in top banner ([#2](https://github.com/Redneck-Vibecoding/Loterias-PWA/issues/2)) ([b01cb13](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/b01cb13f0711c4af52980754d6fd9e56dabbecb7))

## [1.3.1](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.3.0...v1.3.1) (2026-11-24)


### Bug Fixes

* **ci:** resolve lint errors and run lint and typecheck in CI ([#1](https://github.com/Redneck-Vibecoding/Loterias-PWA/issues/1)) ([d4ef596](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/d4ef5964032ad4c8d31bc1b1a4e81bec1723d345))

# [1.3.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.2.1...v1.3.0) (2026-11-24)


### Features

* **settings:** move share app button into top blue version banner ([fe01257](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/fe01257682be6b02ba05dee006a59c91fbdc7dff))

## [1.2.1](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.2.0...v1.2.1) (2026-11-24)


### Bug Fixes

* **ci:** split build and deploy jobs to prevent duplicate pages artifacts on rerun ([723f361](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/723f3616baa6f3c9214bb6585394fbe5f3bbddbb))

# [1.2.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.1.0...v1.2.0) (2026-11-24)


### Features

* **settings:** add share app button for GitHub Pages URL ([55841f9](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/55841f94d0be54cc7f6d8a12aad0594161185eaa))

# [1.1.0](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.0.2...v1.1.0) (2026-11-21)


### Features

* **branding:** replace startup splash and PWA icons with lottery logo and show app version in settings ([79a3b1b](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/79a3b1b9a5b1dd7916b5b48bafe8f42ef336265d))

## [1.0.2](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.0.1...v1.0.2) (2026-11-21)


### Bug Fixes

* **ci:** prevent semantic-release errors from blocking github pages deploy ([479ccde](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/479ccde852f19530ed4c1cb5d7162555bd516654))

## [1.0.1](https://github.com/Redneck-Vibecoding/Loterias-PWA/compare/v1.0.0...v1.0.1) (2026-11-21)


### Bug Fixes

* **tickets:** declare resetForm before immediate watcher to prevent TDZ crash ([6dd2abc](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/6dd2abc061211d60b043675c3dfabdcc5da24306))

# 1.0.0 (2026-11-21)


### Bug Fixes

* **pwa:** configure main branch pages deployment, fix ticket OCR/photo handling and unit tests ([d663fcc](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/d663fcc24a2cb986bbc5ba84c2c74c20bacb564f))


### Features

* **lottery:** implement lottery tracking PWA with photo storage, ONLAE/ONCE/Others classification, temporal filters and financial statistics ([aec196b](https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/aec196ba13f588717e4cc2187fa2bc0834271e94))

# Changelog

All notable changes to this project will be documented in this file.
