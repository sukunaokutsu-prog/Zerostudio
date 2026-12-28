# ZERO-FABRIC Architecture

ZERO is a 100% serverless social platform. There is **no Supabase, no Firebase, no central
backend**. Everything — identity, social graph, posts, Reels, direct messages, notifications,
ranking — runs inside the app on a peer-to-peer fabric called ZERO-FABRIC, packaged as a
Capacitor 6 Android app (`app.zero.fabric`).

## Modules (`src/fabric/`)

| Module | Responsibility | Key mechanics |
| --- | --- | --- |
| `fabric-transport.ts` | Peer discovery + message transport | Gossip over `BroadcastChannel('zero_fabric_mesh_v1')` with a tab-id origin guard; relay fleet (Nostr `wss://relay.damus.io`, `wss://relay.primal.net`, BitTorrent `wss://tracker.openwebtorrent.com`, MQTT `wss://broker.emqx.io:8084/mqtt`); STUN `stun:stun.cloudflare.com:3478`; presence beacons |
| `fabric-identity.ts` | Self-sovereign identity | Argon2id (16 MB, 2 iters, hash-wasm) Brain-Key → 12-word recovery phrase; Ed25519 signing keys; X25519 for E2EE; PoW handle claim (2 leading zero nibbles of BLAKE3(`CLAIM:{user}:{pub}:{nonce}`)); AES-256-GCM vault (`zero_vault_v1`) |
| `fabric-dht.ts` | Distributed hash table + dead-drops | 24-peer Kademlia ring (XOR distance), 16-peer replicated profile vaults (`zero_fabric_dht_profiles_v1`, `zero_fabric_handle_claims_v1`), 7-peer blind offline dead-drops (`zero_fabric_deaddrops_v1`) for DM delivery when recipients are offline |
| `fabric-state.ts` | Durable local state + CRDT merge | `PersistedKv` (OPFS → IndexedDB → localStorage fallback chain), `LWWRegister` last-writer-wins registers keyed by `updatedAt`, `mergeMeshState` union merge, append-only `meshJournal` with snapshotting |
| `fabric-blobs.ts` | Content-addressed media | 64 KB BLAKE3 chunks, systematic Reed–Solomon RS(6+4) over GF(256) (byte-exact: reconstructs any 4-of-10 shard loss), WebP PFP compression (≤40 KB), Reel encoding report ≈8% + 0.2 MB, 120 MB LRU cache cap |
| `fabric-e2ee.ts` | End-to-end encrypted DMs | Double Ratchet (DH ratchet every 10 messages, BLAKE3 chain keys, AES-256-GCM AAD `{binding}:{n}:{dhPub}`) for interactive sessions + deterministic thread ratchet (`threadRootHex → ratchetRootAt → messageKeyFor`) so offline dead-dropped messages stay decryptable |
| `fabric-push.ts` | Notifications | Android channels `zero_dms` (importance 5) + `zero_social` (importance 4), small icon `ic_stat_zero` (white carved-`0` vector); in-app floating Notification Island bus; Capacitor Local Notifications |
| `ZeroRank.ts` | The local algorithm | 100% on-device feed ranking. Weights (`zero_rank_weights_v1`): watchCompletion 4.5, rewatch 3.0, likes 3.2, shares 4.0, followingBoost 2.5, wildcardDiscovery 1.5; dislike −6.0, quickSkip −2.5, commented +2.2. Signals stored in `zero_rank_signals_v1`; 5-slot variable-ratio pacing |

## Data flow

```
UI (React 19 + TanStack Router)
   │
zeroStore ── sign / encrypt / rank ──► fabric modules
   │                                     │
PersistedKv (OPFS/IDB/LS)          BroadcastChannel mesh
   │                                     │
LWW merge ◄── gossip ──► relay fleet (Nostr/BT/MQTT over WebSocket)
   │
DHT ring (24 peers) ── profile vaults (16 peers) ── blind dead-drops (7 peers)
```

- **State sync**: every mutation bumps `updatedAt` and gossips a signed delta; peers merge
  via `LWWRegister` and persist through `PersistedKv`. Conflicts resolve last-writer-wins.
- **Offline DMs**: sender X25519-encrypts to the recipient's public key and writes a blind
  dead-drop to the 7 closest peers; the recipient drains drops on wake and decrypts with the
  deterministic thread ratchet. A floating Notification Island surfaces the delivery.
- **Media**: posts/Reels/PFPs become content-addressed blob trees; missing shards are
  repaired with RS(6+4) erasure coding before playback.
- **ZeroRank**: swipes/watches/likes feed local signals; re-rank finishes <5 ms after each
  interaction; no server ever sees an engagement.

## Persistence keys

`zero_mesh_state_v1`, `zero_session_{tabId}`, `zero_vault_v1`, `zero_kv_*`,
`zero_fabric_dht_profiles_v1`, `zero_fabric_handle_claims_v1`, `zero_fabric_deaddrops_v1`,
`zero_rank_signals_v1`, `zero_rank_weights_v1`.

## Build

- Web: `npm ci && npm run build` (Vite 6 → `dist/`).
- Android: committed Capacitor project in `android/`; CI (`.github/workflows/build-apk.yml`)
  runs `npm ci → tsc → vite build → embed dist into android assets → gradlew assembleDebug`
  on JDK 21 and publishes `ZERO-v1.0.1-debug.apk` (artifact + `ci-out/` on the branch).
