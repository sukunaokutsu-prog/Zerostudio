# ZERO Checkpoint — v1.0.1 Mesh Reality Patch — 2026-12-28

Repo: github.com/sukunaokutsu-prog/Zerostudio · branch `arena/05bc9958-zerostudio`
Commit: `e402d80` + CI artifact commit · CI run **52206829244** ALL GREEN

## User-reported defects → root causes → fixes

| # | Symptom | Root cause | Fix |
|---|---------|-----------|-----|
| 1 | Logs out when app closes | Session key `zero_session_{tabId}` where `tabId` was a fresh random string every boot | Stable device session slot `zero_session_device` (survives restarts) |
| 2 | Premade/scripted posts & reels | `defaultMesh()` injected `SEED_*` fake content on every boot and merged it under persisted state | Empty mesh; all seeds removed from store init (verified: seed handle `void_arch` absent from shipped bundle) |
| 3 | Uploaded video gone after restart | Reel `videoUrl` was a `blob:` object URL (dead after restart); mesh persisted to quota-limited localStorage which silently dropped media | Content-addressed media refs `m-<blake3>`; bytes in durable OPFS→IndexedDB blob cache; mesh JSON persisted to fabricKv (`zero_mesh_v2`); refs resolve via `useMediaUrl` |
| 4 | Second phone sees nobody | Transport was BroadcastChannel-only (same device) with a hard-coded fake `connectedPeers = 14` | **Real MQTT over WSS** (`broker.emqx.io:8084`): signed per-entity deltas (Ed25519, verified against profile keys), presence heartbeats, snapshot request/response bootstrap, retained profile directory |
| 5 | Same name+password fails on other device | Deterministic keys worked, but the fresh device had no profile/data (all device-local) | Retained profile+handle-claim directory restores the identity card; snapshot pull + drop watcher reconstruct the world on login |
| 6 | No logo | Unverifiable AI-generated PNG replaced with deterministic SVG→PNG | sharp-rendered carved-0 (verified: 2.3% white stroke px, center-top pixel 255,255,255) for in-app logo + all launcher mipmaps + foregrounds + splashes |

## Bonus fixes
- DMs no longer leak plaintext: relay tier carries only blind E2EE envelopes
  (retained dead-drops per recipient, cleared after decrypt; retry queue while peer
  profiles stream in).
- Cross-device DM delivery over retained MQTT drops; local DHT drops unchanged.
- Honest stats: connectedPeers = real relay peers, storage = media + mesh bytes.
- `versionCode 2`, `versionName 1.0.1`.

## New APK
`ZERO-v1.0.1-debug.apk` · 6,864,981 bytes · SHA-256
`d15b90c7896147341981a512326f3959d8f5c28320a86713c90147b6ffd23474`
Verified: manifest v1.0.1, mqtt chunk embedded, deterministic logo, no seeds, ZERO title.

Checks: tsc 0 errors · vite build ✓ (mqtt lazy chunk 346 KB) · jsdom boot + 8-route flow ✓
· CI green (gradle assembleDebug) · SHA matches CI-recorded hash.

## Cross-device usage notes
- Both devices need internet; the mesh syncs through the public EMQX MQTT relay
  (retained messages = offline tier). Profiles/handle claims are retained so
  discovery works even when the other person is offline.
- Login on a new device: same handle + same master password (keys are
  Argon2id-deterministic). First sync takes a few seconds — posts/reels stream in,
  videos fetch as retained chunks on first view.
