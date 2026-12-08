# Deploy spike (task-20, throwaway)

A throwaway spike that checks on real Google Cloud resources whether the deploy strategy proposed in [ADR-0007](../../docs/adr/0007-runtime-and-deploys.md) keeps a room running through a release, on both host pools. The results are in [research 003 → Spike results](../../docs/research/003-gcp-runtime-and-deploys.md#spike-results-task-20). Nothing here is production code: [#28](https://github.com/AndriiZakopets/pet-game/issues/28) deletes this directory when it builds the real room servers and pipelines.

## What is here

- `src/server.mjs`: a minimal room server. It runs one fake game per room: a counter (`seq`) at 10 Hz, with a safe point every 5 s. It implements:
  - drain by pull: it reads the release manifest every `MANIFEST_POLL_S` seconds;
  - `RoomHandoff` through the room record: Firestore with `exists` / `updateTime` preconditions;
  - pinning a room to its build's URL;
  - `retry` when another instance of the same build holds the room.

  The same image runs on Cloud Run (standard pool) and on the VM (realtime pool).
- `src/decide.mjs`: the pure decisions (join, claim, hand-off, drain target), unit-tested.
- `src/io.mjs`: the room record store (local files, or Firestore over REST) and the manifest reader (a local file, or Cloud Storage), authenticated through the metadata server.
- `src/bot.mjs`: a bot that creates or joins a room and logs every disconnect, how long it lasted and the seq gap. It resolves the room through the room record on every reconnect.
- `deploy/spike.sh`: the temporary project, with `setup`, the deploy commands for both pools and `teardown`, in the style of `prototypes/netcode/deploy/gcp.sh` (the netcode prototype was deleted by #28; [last commit that had it](https://github.com/AndriiZakopets/pet-game/tree/909decce2e573a107ca5e6e04025c5ff0032569c/prototypes/netcode/)).
- `deploy/vm-startup.sh`: the realtime VM (Container-Optimized OS). It runs:
  - a Caddy proxy that routes `/b/<build>/` to each build's container;
  - an optional A record upsert for TLS through a domain;
  - a supervisor that follows the manifest (`build` and `candidate`), removes drained empty containers and stops an idle VM.
- `deploy/run-metrics.py`: Cloud Run instance count and billable instance time per revision, from Cloud Monitoring.
- `netcode.Dockerfile`: the task-14 netcode live server in a container (its build context `prototypes/netcode/` was deleted by #28; [last commit that had it](https://github.com/AndriiZakopets/pet-game/tree/909decce2e573a107ca5e6e04025c5ff0032569c/prototypes/netcode/)), used for the 8-player CPU test and for WebRTC inside a container.

## Run it locally

```sh
cd prototypes/deploy-spike
npm install
npm test                      # unit tests + a two-build release on localhost (file store, manifest file)
```

## Run it on Google Cloud

The owner must approve every resource and its cost first (task-20 Notes).

```sh
deploy/spike.sh setup                 # temporary project, $5 budget alert, Firestore, registry, manifest bucket
deploy/spike.sh images                # needs local Docker
POLL_S=5 deploy/spike.sh run-deploy 1 # Cloud Run b-1 (takes the traffic: first deploy)
node src/bot.mjs --api <main URL> --name bot1 --log bot1.jsonl &
POLL_S=5 deploy/spike.sh run-deploy 2 # b-2, no traffic
deploy/spike.sh run-promote 2         # main URL -> b-2
deploy/spike.sh manifest standard 2   # drain signal: rooms on b-1 migrate at their next safe point
POLL_S=5 deploy/spike.sh vm-up        # realtime VM (t2d-standard-1, Standard tier)
deploy/spike.sh manifest realtime 1
deploy/spike.sh vm-timing 5           # stop/start, time to a healthy room server
deploy/spike.sh teardown              # deletes the budget alert and the whole project
```
