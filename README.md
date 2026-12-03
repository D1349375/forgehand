# Forgehand

**Develop hardware by talking and using your hands.** Forgehand is a new way of developing: like working with a coding agent in a terminal session, except you mostly speak, the results are 3D parts in your webcam view, and you adjust, assemble and even wear them with your own hands while the agent keeps helping.

> Status: early prototype. The text-to-3D workbench, part editing, exploded view and a webcam arm-tracking prototype work today. The agent harness, realtime voice and a general "attach to body" tool are being built next, with [Kiro](https://kiro.dev). See [docs/PRIOR_WORK.md](docs/PRIOR_WORK.md) for what existed before that.

## The idea

You describe a device ("a mechanical hand that runs from a glove up the forearm"). An agent with a tool harness turns that into parts you can see in the camera view. You grab and resize parts, assemble them, ask "is this assembly feasible?", split it into an exploded view to design the inside, ask for a weight and cost estimate, and say "put it on my hand" to see it follow your real forearm.

Wearing, exploded views and checks are **tools the agent calls**, the same way a coding agent opens a file. They are not hard-coded effects: they apply to whatever you designed.

```
voice / text + hands + pointing in the camera view
        │
realtime voice front end ── listens, can be interrupted, answers at once
        │
development agent (tool loop) ── understands intent, calls tools, reports real results
        │
shared project state ── parts, assemblies, selection, versions, checks
        │
camera view ── 3D parts over the webcam image, following your hands or body
```

## What works now

- **Text → 3D concept**: a description becomes a validated part model (boxes, cylinders, spheres, cones, tori, tubes) rendered as a translucent holographic object over the live webcam image.
  A `shell` is a closed hollow box whose wall comes from `tubeRatio` (wall = (1 − `tubeRatio`) × the smallest dimension / 2); hollow housings export with an internal void, and a bought component sealed inside one is reported with a warning.
  Two levels of detail, chosen with the level-of-detail control above the prompt (the choice is kept in the browser): **concept** is the default and follows the description as before; **detailed** also adds the typical internals of the product category (for example a cell, a circuit board, a motor, a switch) as interior parts inside a hollow shell, with typical published sizes from a built-in table of about 20 components, and uses at most about 20 parts. Detailed mode is slower. The internal layout is a typical arrangement for the category, not taken from a specific product.
- **Edit parts**: click to select, change size, position, rotation and colour, drag handles, undo/redo, or edit by text ("make the legs 50 cm and raise the top").
- **Exploded view**: computed locally from the part hierarchy and bounding boxes; no model call, no change to the data.
- **Arm tracking prototype**: MediaPipe hand and pose landmarks in a web worker (GPU with CPU fallback) drive a cuff on your forearm in the mirrored camera view, with smoothing, prediction and continuity rules measured on real recordings.
- **Interchangeable model back ends**: Codex CLI, Claude Code CLI or the OpenAI API behind one `ModelProvider` interface.

The UI is currently in Traditional Chinese; an English UI is planned.

## Hand control

Turn the camera on (開啟攝影機) and move your hands in front of it. Hand control is on by default and has its own switch, 手勢. Both hands are tracked and drawn as skeletons over the view; one hand is enough for everything below. Each skeleton has a short badge that says what the hand is doing, so colour is never the only signal.

- **Grab and move a part**: point at a part until its ring appears, pinch thumb and index finger, move, and open the fingers. The part moves with your hand, its child parts follow, and 復原 (undo) puts it back in one step. A quick pinch without moving only selects the part. A pinch engages when thumb and index are closer than about 4 cm and releases when they are farther apart than about 5.5 cm. The moment your fingers start to open, the part stops following your hand and stays where it was; it is saved when the release is confirmed (about 0.06 s), so opening your hand does not drag the part.
- **Turn the view**: pinch on empty space and move. The view turns while you pinch and stays where it is when you let go.
- **Finer moves**: zoom in with the mouse wheel. The same hand movement then moves a part less.
- **Zoom with two hands**: while one hand turns the view, pinch with the other and move the hands apart to zoom in or together to zoom out. Let go with the second hand and the first keeps turning the view from where it is.
- **Fist**: make a fist over an object to hold the whole object (a filled square shows at your palm), move it and open your hand; 復原 puts it back in one step. While you hold it, pinch with the other hand and move it away from the fist to pull the object apart (exploded view), or toward the fist to close it again. A fist also works while the exploded view is open.
- **Rotate with two hands**: while one hand grabs a part, pinch with the other and move it around the first hand. The part turns about the view direction the same way on screen, and an arc shows the angle. Let go with the second hand and the part keeps its turn while the first hand goes on moving it; opening the first hand saves the move and the turn as one 復原 step.
- **Rotate with a fist knob**: while one hand grabs a part, make a fist with the other hand (anywhere) and twist your wrist like a knob. The part turns about the view direction by the same amount, clockwise on screen when your fist turns clockwise on screen; the fist's position does not matter. Open the fist to keep the turn; opening the first hand saves it as one 復原 step. A fist that was already closed before the grab does not count: open it and close it again.
- **A second hand** can only start the two-hand gestures above; any other pinch or fist while the first hand is busy is shown as inactive until you open it.
- **View-only and off**: while the exploded view is open or the agent is running, a pinch only turns the view, and the status line under the camera says so. While the arm try-on (護臂試戴) runs, or when the tracker is too slow for gestures (under 5 frames per second), hand control is off and the mouse works as usual. The skeletons stay visible in both cases.
- **If tracking is lost** for more than about a third of a second during a drag, the part goes back to where it was and the status line says so.
- **隱藏鏡頭畫面** hides the camera image and keeps tracking and the skeletons running, for a plain backdrop. Turning the camera off and on shows the image again. The agent can hide or show the camera image too: ask 「把鏡頭畫面藏起來」 or 「顯示鏡頭畫面」 while the camera is on.
- Turn 手勢 off to use the mouse only. Everything above is local; no video or landmark leaves the browser.

Add `?hands=debug` to the address to show tracking numbers (delegate, frames per second, recognition time, pinch distance in mm, and the pinch engage and release thresholds in mm) and gesture counters (drags, commits, cancels, losses). `?hands-min-fps=<number>` changes the speed threshold for slow machines (0 switches the speed check off).

## Assembly joints

Objects in the workspace can be joined, so a design says how its parts are fixed together and what to buy and print.

- **Four fixing methods** suit printed prototypes: screws with heat-set inserts (M2 or M3), disc magnets, dowel pins (press fit on both sides, or press on one side and sliding on the other) and glue (CA, two-part epoxy, or solvent for ABS). Sizes come from published standards and datasheets (ISO 4762 screws, ISO 273 clearance holes, ISO 8734 pins, CNC Kitchen inserts), listed with their sources in `shared/standard-parts.ts`.
- **Join with the mouse**: press 新增接合, click a part of one object, then a part of another. The faces that face each other are aligned and the cue 可以接合 shows. 換一組面 steps through the other facing faces, 確認接合 creates the joint (one undo step) and opens its card, and 取消接合 or Esc puts everything back. Joined objects form an assembly and move together, whether you move one in the 物件 panel or with the agent.
- **Join with two pinches**: pinch a part of one object, then pinch a part of a different object with the other hand. The part you grabbed goes back, and both hands now hold whole objects (shown with a ring and 捏住) and work like the two fists below: faces that line up snap and show 可以接合, and opening either hand creates the joint (one undo step, the card opens). A second pinch on the same object or on empty space still rotates the part as described above.
- **Join with two fists**: hold one object with a fist, then hold a second object with the other fist and bring it close. Both objects (with the assemblies they belong to) move with your hands. When two faces line up, they glow, the second object snaps into place and 可以接合 shows; open either hand to create the joint (one undo step, the card opens). Open a hand before the faces snap and both objects are just moved, or put back if you lose tracking.
- **The joint card** lists the recommendation with its reasons. Set 負重 (load) and 拆裝 (how often it is taken apart) and the method follows, until you choose a method yourself (確認方式). The card shows the derived parts (screw length, insert and hole sizes), the checks (for example 已分開, with 重新對齊 to bring the faces back together) and 預覽「…」列印件, which builds the printable part with its holes, pockets and bosses cut. Nothing is stored in a joint except your choices: holes and lengths follow the part dimensions and the printer profile.
- **Materials**: each object has a 材料 (PLA, PETG, ABS, TPU, nylon, resin, aluminium or steel). It decides which glue and which method the recommendation prefers. A part marked as an internal component is treated as a bought part and never gets holes.
- **Printer profile**: 列印設定 holds the tolerances of your printer in millimetres (sliding and press fit per side, hole and depth compensation, extra clearance for PETG). The values are starting points. Print a tolerance test piece first, then adjust them; the holes, markers and checks follow at once. The profile is stored in your browser, not in the design.

## Body fit
Body fit lets you try a designed object on your real wrist before you print it. Press 試戴 (try on) and the object is drawn on your arm in the camera picture, with a panel that says how it fits. The first version covers the wrist only, with the demo 智慧手環 (smart bracelet) as the example. Measurements stay in the browser tab and are cleared when 試戴 turns off.
- **Three sources for the scale.** Each length in millimetres comes from one of three sources, shown as 尺寸來源 in the panel: the **camera estimate** (the palm bones' length from the hand tracking, which assumes an average hand), a **bank card** (a card of 85.6 × 54 mm laid on the back of the wrist, which corrects the camera scale), or a **tape measure** (the wrist circumference you type, in mm or cm).
- **Measure the wrist.** 量手腕 has up to three steps: 量寬度 (palm facing the camera, wrist relaxed and still), 量厚度 (turn the wrist 90° so the thumb points up), and 量手掌最寬處 (only for a closed bracelet: thumb toward the little finger). Each step waits while the hand moves and reports 量測完成 when it has enough frames.
- **Card calibration.** Lay the card flat on the back of the wrist with its long side along the arm. The picture freezes when the card is still. Drag its four edges onto the card (or use Tab and the arrow keys), and the panel reports whether the camera estimate agrees with the card.
- **Tape.** Type the circumference in the tape field. A tape value replaces the camera estimate, and the panel shows the camera's error against it. Values outside the allowed range are refused.
- **Fit map and colours.** The fit map on the object and the dial in the panel use three colours: green 合適 (fits), vermilion 壓迫 (presses), orange 偏鬆 (loose). The panel also gives the spare in millimetres, the tightest and loosest points, and any opening.
- **Clearance presets.** 貼合 (snug) is 6 mm, 舒適 (comfort) 13 mm (the default) and 寬鬆 (loose) 25 mm. These are the extra millimetres of inner circumference over the wrist. A custom value from 0 to 40 mm is also possible.
- **Placement.** The slide, tilt and roll fields move and turn the object on the wrist. You can also choose which part is the ring, and whether the ring is closed, open or has a clasp.
- **Make it fit.** 調整為合適尺寸 (resize to fit) in the panel resizes a tube or torus ring to the wrist, with no model call. The change is one undo step. Other shapes need the agent: ask it in the agent panel, for example 「幫我把手環調整成適合我的手腕」. The agent's result appears as a fit card under the panel's numbers, with the state before and after.
- **Debug line.** Add `?fit=debug` to the address to show the tracking rate, the age of the mask, the light and the timings under the panel.
- **Model download.** The first time fitting starts, the browser downloads the body segmentation model (about 16 MB, `selfie_multiclass_256x256`) from Google's public model storage.

## Voice

Voice lets you talk to the workbench. Press 語音 (Voice) in the toolbar at the top, then press **Start voice**. OpenAI's realtime model GPT-Live (`gpt-live-1.1`) listens over WebRTC and answers. When you ask for a design or a change, it hands the request to the same agent the typed panel uses, so the same tools, undo steps and limits apply. The agent's reply goes back to GPT-Live, which says it aloud and writes it in the transcript.

- **What you need.** Put an OpenAI API key in the server's `.env` as `OPENAI_API_KEY`. The same key runs the `openai` model back end, so no second key is needed. The key's project must have access to GPT-Live. If it does not, the panel says so. Restart the app after you add the key. Without a key, the panel says voice needs a key and nothing starts.
- **Before the first start.** The first press shows a short notice: your voice goes to OpenAI, OpenAI bills by the minute (about $0.05 a minute while active), the camera image is never sent, and the conversation is not saved. Agreeing is remembered in this browser. The microphone is requested only after you press, never on page load.
- **Cost limits.** While the service is idle it moves the session to standby (about $0.02 a minute). A session stops by itself after two minutes with no speech and no agent work, and after ten minutes in total (about $0.50 at the active rate). The panel warns one minute before the ten-minute limit. Stop voice ends the session at once, and leaving the page closes it.
- **What is sent.** While voice is on, your voice is sent to OpenAI. The text of each request, and the workbench state the agent needs, go to the model back end you chose (Codex CLI, Claude Code CLI or OpenAI), as typed requests do. The camera image never leaves the browser. Hand tracking runs on your machine. Model back ends receive only text and model data, never video. The transcript stays in the panel until the next start and is not saved.
- **Languages.** The tested language is English. The panel and the notice are available in Traditional Chinese, but Chinese speech is experimental and has not been measured. Say your commands in English for the demo.
- **Microphone.** Use a headset so the voice model does not hear its own answer through the speakers. The panel shows the microphone it uses. If no speech arrives within 20 seconds, it asks you to check the microphone choice in the browser.
- **Voice and the agent.** Stopping voice while the agent is working cancels that run. Changes it already applied stay, and you can undo them. A typed request is never cancelled by voice.
- **Standby is not a stop.** When the service pauses the session, the panel keeps it open.
- **Tests never call OpenAI.** `npm run check` and `npm run test:e2e` use a fake voice peer and never call the service.
- **Opt-in real check (spends money).** `npm run verify:voice` prints the estimated cost and does nothing else. It calls the real service only with `npm run verify:voice -- --confirm`, which runs the English demo (about $0.10, estimated from the per-minute price). `--scenario=all` runs the English demo, a Traditional Chinese check and a long-run check (about $0.25 in total). The check needs Windows speech voices (`en-US`, and `zh-TW` for the Chinese check), writes the sample audio and a JSON report to `artifacts/local/`, and stops the server it started. Run it only when you approve the cost. Check your OpenAI usage page for the real bill.
- **Try it without spending money.** Run `npm run dev` and open the page. Press 語音 and then Start voice. Without a key, the panel reports that voice needs a key. The rest of the app works the same with or without a key.

## Export

Press 匯出套件 to turn the workspace (or one assembly) into a kit you can print and assemble. The dialog builds every file in your browser, lists the problems it found, and 下載完整套件 saves one zip (each file can also be saved on its own).

- **What the kit contains**: one binary STL per print piece (`stl/P01-….stl`, in millimetres, resting flat with its top facing up), `kit.3mf` for slicers, `bom.csv` and `bom.md` (print pieces, parts to buy, machined parts, standard parts such as screws and inserts), `assembly.html` (an assembly sheet with the numbered steps, printable to A4), `exploded.png` (the exploded image with step numbers) and `workspace.glb` (the assembled design with part names and colours, for Blender or another glTF viewer).
- **3MF and GLB**: `kit.3mf` lays the pieces out flat on one plate, with identical pieces repeated, so a slicer can print them as they are. `workspace.glb` keeps the assembled view.
- **Print pieces**: parts that touch or overlap are fused into one print piece, because a printer cannot make them separately. A joint between two parts keeps them apart: each side becomes its own piece with the joint's holes, pockets and bosses cut in. Bought components (internal parts) and metal parts are not printed; they appear in the BOM. Identical pieces share one file and are counted in the BOM.
- **Problems are listed, not hidden**: the dialog and `bom.md` list joints that are unconfirmed or failing, parts that are too large for a common print bed, loose pieces and bought components that sit inside a solid part. Fix them and the kit is rebuilt.
- **Print a tolerance test first**: hole and fit sizes follow your 列印設定 (printer profile). Print the two small blocks of a screw joint, check that the insert and the screw fit, and adjust 列印設定 before printing the whole design.
- **Ask the agent**: 「幫我匯出可以列印的套件」 makes the agent open the export dialog and summarise the kit and its problems. The agent cannot save files; you press 下載完整套件 yourself.
- **Local only**: export makes no network request and uploads nothing. The files exist only in your browser until you save them.

The kit is a concept design: sizes and bought parts come from the model, so check them before you buy or print.

## Run it locally

Requires Node.js 22.12+ and one model back end: a signed-in [Codex CLI](https://github.com/openai/codex) (default), Claude Code CLI (`MODEL_PROVIDER=claude`), or an OpenAI API key (`MODEL_PROVIDER=openai`).

```bash
npm ci
npm run build
npm start
```

Open http://127.0.0.1:5173. To change the back end, copy `.env.example` to `.env` and edit it. Keys are read only by the local server; `.env` is git-ignored. The server binds to `127.0.0.1` only.

`npm run dev` starts Vite with hot reload plus the API server.

## Deploy (Render)

The hosted demo runs on Render's free web service. One process serves the built front end and the API, as `npm run start` does locally.

Service settings:

- Service type: Web Service, instance type Free.
- Build Command: `npm install && npm run build`
- Start Command: `npm run start`
- Auto-Deploy: off. Deploy by hand.

Environment variables (set them in the Render dashboard, never in the repository):

| Name | Value |
|---|---|
| `HOST` | `0.0.0.0` |
| `ALLOWED_ORIGINS` | your Render address, for example `https://forgehand-abcd.onrender.com` |
| `SITE_USER` | the user name for the site, for example `judge` |
| `SITE_PASSWORD` | a long random password |
| `DAILY_MODEL_LIMIT` | the most model runs per UTC day, for example `100` |
| `DAILY_VOICE_LIMIT` | the most voice sessions per UTC day, for example `20` |
| `MODEL_PROVIDER` | `openai` |
| `OPENAI_API_KEY` | your OpenAI key. Voice reads the same key. |
| `OPENAI_MODEL` | optional. Leave it empty for the default model. |

Render sets `PORT` itself, so do not set it. If a value is wrong, the server stops at start and the Render log names the variable.

Notes:

- The Codex and Claude CLI back ends need a signed-in CLI on the machine. A hosted instance has no such sign-in, so the hosted demo uses `MODEL_PROVIDER=openai`.
- The site password is HTTP Basic. The browser asks for `SITE_USER` and `SITE_PASSWORD` once. `GET /api/health` needs no login and serves as the health check.
- The daily limits count in memory. They reset at each UTC day and whenever the process restarts. The OpenAI project's own budget is the hard stop, so set a budget there too.
- The free instance sleeps after 15 minutes without traffic. The first request after that takes about a minute while it wakes.
- The camera works because Render serves the site over HTTPS. Browsers allow camera access only on HTTPS or on localhost.

## Tests

```bash
npm test
npx playwright install chromium
npm run test:e2e
```

The e2e suite starts its own server on ports 5197/8797 (override with `E2E_PORT` / `E2E_API_PORT`) and stops with an error if those ports are taken. Browser tests use a simulated camera and model service but render the real Three.js scene. They never call a real model. `npm run verify:real` and `npm run verify:edit` call the selected back end on purpose and use its quota.

## Privacy

The camera image stays in your browser. Hand tracking runs on your machine whenever the camera is on; turning the camera on downloads the MediaPipe hand and pose model files from Google's public model storage, and the video and the hand landmarks never leave the browser. Model back ends receive text, not video. Export runs locally: the kit is built in your browser and nothing is uploaded.
While body fit is on, camera frames, the wrist mask and the landmarks stay in the browser. The body segmentation model is downloaded from Google's public model storage the first time fitting starts. An agent request sent during fitting carries only the measurement numbers (the sizes and their sources, the card calibration, placement, clearance, closure and the ring choice), never an image, a mask or a landmark.

## Credits

- [manifold-3d](https://github.com/elalish/manifold) 3.2.1 (Apache-2.0) builds the printable geometry of joint parts (holes, pockets and bosses). It loads only when a printable part is built, and its WebAssembly file ships with the app, so nothing is fetched from the network.
- [fflate](https://github.com/101arrowz/fflate) 0.8.3 (MIT) writes the zip files of the export kit (the download and the 3MF package). It ships with the app and runs in your browser.

## License

[MIT](LICENSE)
