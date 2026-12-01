# Prism Pulse ⚡

A daily optical-laser puzzle that lives in a Reddit post. Built with **Devvit Web** (React 19, Tailwind CSS 4, Vite, Hono, Redis) for **Reddit's Game of the Day Hackathon**.

Every UTC day brings three new, guaranteed-solvable stages. Rotate mirrors, split beams, teleport through portals, and **mix red, green, and blue light** so every faceted crystal glows the exact color it asks for. Fewer moves than par earns a higher rank tier.

## How it maps to the judging criteria

| Criterion | What Prism Pulse does |
|-----------|-----------------------|
| **Delightful UX** | Zero-friction launch directly onto the live puzzle with a non-blocking onboarding hint that clears on first move, pointer-aware hover halos on mirrors/splitters, faceted prismatic gems, radial stage-clear shockwaves, `↶ Undo (Z)`, `💡 Hint (H)`, procedural Web Audio feedback, full keyboard play (Arrows + Enter/Space + `Z`/`H`/`Enter` to advance), and stage-clear celebration banners. |
| **Polish** | HiDPI canvas with additive light mixing and particle bursts, colorblind-safe letter badges and inline mix recipes (`R+G`, `R+B`, `G+B`, `R+G+B`), accessible native `<dialog>` modals opening at top scroll position with Top-Layer status toasts, accessible `tablist`/`tabpanel` leaderboard switching, and verified zero horizontal overflow across 320px–1280px viewports. |
| **Reddit-y** | Reddit Snoovatar & `u/username` identity badge, Rank Tier Medals (`💎 Prism Master`, `⚡ Photon Ace`, `✨ Light Crafter`, `🔦 Beam Seeker`), daily rank & `Top X%` percentile, Today's Top + All-Time `Streak Legends 🔥` leaderboards, "how everyone did" histogram, spoiler-free emoji score card posted one-tap to comments, and a 14-day practice archive. |
| **Fresh daily content** | A deterministic generator seeds three escalating stages (`5×5 Warmup`, `6×6 Prism Mix` with color mixing and a splitter, `7×7 Master Circuit` with portals and multiple splitters) from the UTC date. Same puzzle for everyone, new one every day. |

## Gameplay

- Tap/click a mirror or splitter to rotate it (`/` ↔ `\`). Each rotation is a move (including `Undo (Z)`, preserving strict server parity).
- **Mirrors** bounce light 90°. **Splitters** (gold) pass light through *and* bounce a copy. **Portals** (purple) teleport a beam to its twin. **Walls** block light; crystals let light pass through.
- Colors add: R+G = Yellow, R+B = Magenta, G+B = Cyan, R+G+B = White. A crystal locks only when its color matches exactly.
- Par is computed by brute force (the true minimum number of rotations).
- **Fair results:** the server regenerates the day's puzzle and re-simulates the submitted board, rejects impossible move counts, and records only the first result per user per day. Archive days are practice and never touch the leaderboard or streak.

## Architecture

```
src/shared   deterministic engine + daily generator + rank tiers + API types (client AND server)
  engine.ts    beam simulation, brute-force par, hint finder
  daily.ts     UTC day math, constructive solvable-puzzle generator, rank tiers, share text
  engine.test.ts  13 unit tests incl. 100-day x 3-stage stress test + tier/share/parity tests
src/server   Hono routes on the Devvit server
  routes/api.ts   GET /api/init, POST /api/complete, POST /api/share-comment
  routes/menu.ts  moderator menu: "Create Daily Prism Pulse Post"
src/client   React UI
  SplashApp.tsx / splash.tsx   glowing inline card (animated SVG preview, streak, countdown)
  GameApp.tsx / game.tsx       expanded game (zero-friction board, undo, stage clear, modals)
  components/LaserCanvas.tsx   HiDPI canvas renderer, faceted gems, hover/pointer/keyboard input
  components/Modals.tsx        native <dialog> modals (how to play, archive, tabbed victory)
```

### Redis keys

`pp:day:{YYYY-MM-DD}:solvers` · `:totalMoves` · `:hist` (hash) · `:lb` (sorted set, score = moves·1e6 + ms) · `:done` (hash userId → result) · `pp:user:{userId}:stats` (streak, maxStreak, lastDay, totalSolved) · `pp:all:streaks` (all-time streak leaderboard sorted set). Daily keys expire after 45 days.

## Develop & Verify

```bash
npm install
npm run test:unit   # engine, generator, rank tier, and move-parity tests
npm run test:types  # tsc --build
npm run lint        # eslint (0 errors, 0 warnings)
npm run build       # vite build
npm run login       # devvit login (once)
npm run dev         # devvit playtest on your test subreddit
npm run deploy      # type-check, lint, devvit upload
```

Outside Reddit (plain browser), the client automatically runs in a **local preview mode** (`localStorage` + deterministic sample community/leaderboard data) so the UI can be tested standalone. Inside Reddit it uses live Devvit Redis and Reddit APIs (including `reddit.getSnoovatarUrl` and `reddit.submitComment`).

## Credits

Built for the Reddit Game of the Day Hackathon with the Devvit Web platform. Sounds are synthesized in the browser (Web Audio); no external assets.
