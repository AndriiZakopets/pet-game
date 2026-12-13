# Changelog

## [0.2.0](https://github.com/AndriiZakopets/pet-game/compare/v0.1.3...v0.2.0) (2026-12-13)


### Features

* **game-contract:** add the game contract in code with a conformance kit and boundary checks ([#282](https://github.com/AndriiZakopets/pet-game/issues/282)) ([3f2dc4f](https://github.com/AndriiZakopets/pet-game/commit/3f2dc4f5eb9e158767718a897cf72426461300d1))
* **hurtom:** add player stacking: riders, towers and the no-lifting rule ([#290](https://github.com/AndriiZakopets/pet-game/issues/290)) ([9fb04cc](https://github.com/AndriiZakopets/pet-game/commit/9fb04cc3aa4200d6bc0b18b61928a26a8ac9e022))
* **hurtom:** add the bounded input codec and the delta snapshot codec with an egress test ([#291](https://github.com/AndriiZakopets/pet-game/issues/291)) ([61a3995](https://github.com/AndriiZakopets/pet-game/commit/61a3995ffd4267b79acea7c1251a4edded093f7b))
* **rooms:** pre-start the realtime VM and harden Starting with host ready, timeout and cancel ([#287](https://github.com/AndriiZakopets/pet-game/issues/287)) ([ad22ab8](https://github.com/AndriiZakopets/pet-game/commit/ad22ab8acef1e234288fe421c571c7f71deb9365))
* **skyline:** add movement, the jump assists and the shared camera to the core ([#285](https://github.com/AndriiZakopets/pet-game/issues/285)) ([beda4ed](https://github.com/AndriiZakopets/pet-game/commit/beda4ed1aee69e0b322904644bc7232c744cdf76))
* **skyline:** add the game core package with fixed-point math and a golden replay harness ([#276](https://github.com/AndriiZakopets/pet-game/issues/276)) ([2d5e833](https://github.com/AndriiZakopets/pet-game/commit/2d5e833d51ec7ad8825f988c2098bd3bc01ac76b))
* **skyline:** add the runtime level format and solid-tile collision ([#281](https://github.com/AndriiZakopets/pet-game/issues/281)) ([422c111](https://github.com/AndriiZakopets/pet-game/commit/422c111a91604109591e1254be693a802d8354f8))
* **web:** show nicknames in the game and seat numbers in the lobby ([#286](https://github.com/AndriiZakopets/pet-game/issues/286)) ([98a1c1f](https://github.com/AndriiZakopets/pet-game/commit/98a1c1fc0b5314cf77acd7486b973881c9c9e5d7))
* **web:** show the build commit in the footer, drop the third-party licenses link ([#275](https://github.com/AndriiZakopets/pet-game/issues/275)) ([8faf0e9](https://github.com/AndriiZakopets/pet-game/commit/8faf0e9c75db2ebb3d7fe2d42a3e01fa344b6908))


### Bug Fixes

* **hurtom:** give the core tests a 30 s timeout for slow CI runners ([#296](https://github.com/AndriiZakopets/pet-game/issues/296)) ([b945595](https://github.com/AndriiZakopets/pet-game/commit/b9455959e49d033d05904250fd6fc1e3a82714d7))
* **tests:** wait for events, not the clock, in the room-server restart and bots tests ([#268](https://github.com/AndriiZakopets/pet-game/issues/268)) ([6deb78e](https://github.com/AndriiZakopets/pet-game/commit/6deb78e2e5646a0a828eab304c7038dae5ceaef8))

## [0.1.3](https://github.com/AndriiZakopets/pet-game/compare/v0.1.2...v0.1.3) (2026-12-12)


### Bug Fixes

* **bots:** keep only warmed hosts, never the realtime VM's address ([#265](https://github.com/AndriiZakopets/pet-game/issues/265)) ([2c2deef](https://github.com/AndriiZakopets/pet-game/commit/2c2deefefb8a183a77dcc6519bb78c2890cce65d))

## [0.1.2](https://github.com/AndriiZakopets/pet-game/compare/v0.1.1...v0.1.2) (2026-12-12)


### Bug Fixes

* **budget-guard:** register the guard as a CloudEvent function ([#251](https://github.com/AndriiZakopets/pet-game/issues/251)) ([fe6cb47](https://github.com/AndriiZakopets/pet-game/commit/fe6cb474d641ee23f79d6ba413b44e328c1df501))
* **infra:** let the guard build read its gcf-v2-sources bucket ([#250](https://github.com/AndriiZakopets/pet-game/issues/250)) ([31e5889](https://github.com/AndriiZakopets/pet-game/commit/31e588959e515f2439e1768f4406709b000b01ee))
* **release:** create the rt. record up front and smoke realtime in production ([#245](https://github.com/AndriiZakopets/pet-game/issues/245)) ([61ca019](https://github.com/AndriiZakopets/pet-game/commit/61ca019b8585d69f3eee876c1ef334cf2376b909))
* **release:** keep runner DNS and VM boot out of Form B's verdicts ([#247](https://github.com/AndriiZakopets/pet-game/issues/247)) ([66a76db](https://github.com/AndriiZakopets/pet-game/commit/66a76db0c2fe2f4d43dbe3dbb9cd137a52bb0ff9))

## [0.1.1](https://github.com/AndriiZakopets/pet-game/compare/v0.1.0...v0.1.1) (2026-12-12)


### Bug Fixes

* **ci:** keep release-please's manifest out of the format check ([#228](https://github.com/AndriiZakopets/pet-game/issues/228)) ([4ed873d](https://github.com/AndriiZakopets/pet-game/commit/4ed873dba13b7dbc9ce81ab2911a2936b45e1046))
* **release:** let release-please tag the merged Release PR ([#235](https://github.com/AndriiZakopets/pet-game/issues/235)) ([ef99347](https://github.com/AndriiZakopets/pet-game/commit/ef9934715924f53137a56bcae2cd951d8d0dda94))

## 0.1.0 (2026-12-11)


### Features

* **infra:** add log retention and exclusion, the cost dashboard and prod uptime alerts ([#215](https://github.com/AndriiZakopets/pet-game/issues/215)) ([1537ec1](https://github.com/AndriiZakopets/pet-game/commit/1537ec119f2438f630c97246b3aacc4535e907f8))
* **infra:** add the budget guard function with the kill switch in simulate mode ([#213](https://github.com/AndriiZakopets/pet-game/issues/213)) ([52a939f](https://github.com/AndriiZakopets/pet-game/commit/52a939f5f5e277021b56a147a7ded80f0103730a))
* **infra:** run realtime builds side by side on the VM ([#187](https://github.com/AndriiZakopets/pet-game/issues/187)) ([ed5aab2](https://github.com/AndriiZakopets/pet-game/commit/ed5aab20e22e96977363914c7f93387d9a7d6cdc))
* **observability:** room-server metrics line, busy count and browser error reports ([#218](https://github.com/AndriiZakopets/pet-game/issues/218)) ([74ab46d](https://github.com/AndriiZakopets/pet-game/commit/74ab46dd100c9089bb6b8324567b93863b312e71))
* **realtime:** count VM hours and egress in the supervisor and stop at the caps ([#214](https://github.com/AndriiZakopets/pet-game/issues/214)) ([3ea0e5f](https://github.com/AndriiZakopets/pet-game/commit/3ea0e5feaaf8d9ac621863477d35497d67571d04))
* **release:** carry web assets, test the release order, sweep stale previews ([#189](https://github.com/AndriiZakopets/pet-game/issues/189)) ([cb12c4e](https://github.com/AndriiZakopets/pet-game/commit/cb12c4ecb6a169fccfb33eea654a9edee19469b3))
* **room-server:** move rooms in a game to the new build at a safe point ([#192](https://github.com/AndriiZakopets/pet-game/issues/192)) ([69f10f0](https://github.com/AndriiZakopets/pet-game/commit/69f10f0bd0b2d24d374f52b593028475addb5800))


### Bug Fixes

* **ci:** check out file contents where the release plan diffs commits ([#188](https://github.com/AndriiZakopets/pet-game/issues/188)) ([7d7d1de](https://github.com/AndriiZakopets/pet-game/commit/7d7d1de2aa778fc8109f6356ee371f70bf4ade7e))
* **ci:** run a preview cleanup's Hosting commands where firebase.json is ([#186](https://github.com/AndriiZakopets/pet-game/issues/186)) ([7cfb7db](https://github.com/AndriiZakopets/pet-game/commit/7cfb7db0d91bc418af97ffe984ae2b7da8fc2072))
* **ci:** write a release's room-server candidates before the dark revision starts ([#184](https://github.com/AndriiZakopets/pet-game/issues/184)) ([e9d18ac](https://github.com/AndriiZakopets/pet-game/commit/e9d18ac49414b4516ad0f69eadf46f4da6fe65f4))
* **deps:** repair the lockfile's budget-guard entries after [#217](https://github.com/AndriiZakopets/pet-game/issues/217)'s yaml ([#221](https://github.com/AndriiZakopets/pet-game/issues/221)) ([c79531d](https://github.com/AndriiZakopets/pet-game/commit/c79531d080675f0a3cc5500c2ddb585983f5d1c8))
* **realtime:** wait 30 s before removing a drained room server; Form B nits ([#208](https://github.com/AndriiZakopets/pet-game/issues/208)) ([7ee66b1](https://github.com/AndriiZakopets/pet-game/commit/7ee66b198f1a2eb743d974710a08493fa89c83da))
* **release:** keep WebSockets across Caddy reloads; Form B verdicts per room server ([#206](https://github.com/AndriiZakopets/pet-game/issues/206)) ([5727725](https://github.com/AndriiZakopets/pet-game/commit/5727725851171f853c3ef42bf09cdace473861a7))
* **release:** play a realtime game in the staging smoke ([#199](https://github.com/AndriiZakopets/pet-game/issues/199)) ([e7abb9f](https://github.com/AndriiZakopets/pet-game/commit/e7abb9fe4c49a1fae69d4120a2e808b3b73a3590))
