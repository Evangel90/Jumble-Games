# Jumble Games app

The game client: Vite, React 19 and TypeScript, with the 3D show in three.js through
react-three-fiber. What the game is and how to play it are in the [root README](../README.md).

```sh
cd app
npm install     # also copies the Zama SDK's encrypt worker into public/
npm run dev     # http://localhost:5173
npm run build   # type-check, then build to dist/
npm run lint
```

Node 22 (see `.nvmrc` in the repo root).

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `VITE_SEPOLIA_RPC` | `https://ethereum-sepolia-rpc.publicnode.com` | Sepolia RPC. Set it in `app/.env.local` to an Alchemy or Infura URL for real play; the public node rate-limits and prunes old logs. |

Contract addresses and ABIs are generated: `src/chain/deployments.json` and `src/chain/abi.ts` come
from `npm run export:abi` in `contracts/`. Don't edit them by hand.

## URLs

| URL | View |
|---|---|
| `/` | Title screen: play online (Sepolia) or practice offline |
| `/?room=N` | Join or rejoin online room N |
| `/?practice` | Straight into offline Game 1 |
| `/?game=2`, `/?game=3` | Offline Game 2, offline final |
| `/?game=2&watch` | Offline Game 2 seen from the audience, as when you fall in Game 1 |
| `/?view=cast` | Cast and animation check |

## Layout

| Folder | Contents |
|---|---|
| `src/chain/` | The game wallet (`session.ts`), Zama SDK calls (`zama.ts`), transactions, the event poller (`logs.ts`, `net.ts`), one driver per game that turns chain events into show events, the transaction ledger for the end credits |
| `src/stage/` | The Dome, the three sets (`trapdoor/`, `path/`, `duel/`), the shared broadcast camera (`broadcast.ts`), HUD, LED walls, end credits |
| `src/audio/` | Procedural score and the commentary booth |
| `src/front/`, `src/lobby/` | Title screen, how to play, online lobby |
| `src/scene/characters/` | Cast loading and animation retargeting |
| `public/` | Character models, animation clips, commentary audio |

Offline practice runs the same show from a local simulation of each game; online play drives it from
contract events. Every game camera goes through the one shared rig so the framing is the same in all
three games.
