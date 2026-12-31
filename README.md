# FREAKQUENCY
Make noise. Break patterns. A browser music studio: two decks, blocks sequencer, synths, tracks, effects, export.

## Run on your computer
1. Install **Node.js** (LTS, version 22.12 or newer) from nodejs.org, and Git from git-scm.com.
2. Unzip, open a terminal inside the `freakquency` folder.
3. `npm install`
4. `npm run dev`, then open http://localhost:5173.

## Put it online (free)
1. On github.com, create an **empty** repo called `freakquency` (no README).
2. In the same folder:
   ```
   git init -b main
   git add .
   git commit -m "FREAKQUENCY"
   git remote add origin https://github.com/danieltheparasite/freakquency.git
   git push -u origin main
   ```
3. On vercel.com, sign in with GitHub: **Add New → Project → Import** `freakquency`.
4. Keep the defaults (framework: Vite) and click **Deploy**.

## Turn on YouTube search
1. console.cloud.google.com: create a project.
2. **APIs & Services → Library**: enable **YouTube Data API v3**.
3. **Credentials → Create credentials → API key**. Under API restrictions, pick YouTube Data API v3.
4. Vercel: **Settings → Environment Variables**: name `YOUTUBE_API_KEY`, paste the key.
5. **Deployments → ⋯ → Redeploy**.

Locally, copy `.env.example` to `.env.local`, paste the key and restart `npm run dev`.
Never commit the key. Without one, pasting a video link still works. The free quota limits searches per day.

## Update it later
Run these one at a time, then Vercel redeploys by itself:

    git add .
    git commit -m "what changed"
    git push

## Design system
- **Anatomy:** each module reads top to bottom: identity, display, controls, actions.
- **Colour:** off-white and black neutrals; red = actions, records and both decks; green = live signal. Instrument blocks each keep their own colour.
- **Type:** Archivo for the interface, Doto only for readouts and the name.
- **Space:** 4 px grid. Corners: 20 module, 12 surface, 8 control.
- Tokens live at the top of `src/style.css`.

## Keys
| Key | Does |
|---|---|
| A W S E D F T G Y H U J K | notes |
| Z / X | octave down / up |
| Shift (hold) | sustain |
| 1–8 | drum pads |
| Space | play / pause |
| Ctrl/⌘ + Z, Y, S | undo, redo, save |

## Code map
- `src/audio` sound only: mixer (shared by playback and export), effects, synths, engine
- `src/state.ts` project data, undo, IndexedDB
- `src/ui` screens and controls
- `api/youtube.js` serverless search (the key never reaches the browser)

## Limits
- YouTube decks are stream only: volume, speed, cues, loop. No waveform, EQ, effects or export.
- Deck tempo changes pitch too. Use **Tone** to correct it.
- BPM and beat sync are estimates.
- Export renders blocks and tracks. Record a take to capture decks and live playing.
- No headphone pre-cue.
- All sounds are synthesised, so there are no sample licences. MP3 export uses `lamejs` (LGPL-3.0).
