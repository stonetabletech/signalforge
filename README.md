# SignalForge

Free, open-source, AI-assisted design and documentation for AV, lighting and IT systems, built first for church tech teams.
You draw every device, cable, dongle, DI box, hub and multiplug once. SignalForge keeps the inventory, cable schedule, patch sheets, labels, power, heat and weight reports, and rack elevations in step with the drawing. Google's Gemini AI, on its free tier, researches equipment online and reviews the system.

**Open SignalForge: https://stonetabletech.github.io/signalforge/**

It runs in any modern browser (Chrome, Edge, Firefox, Safari) on any computer with internet, with nothing to install, and works best on a computer screen. Your projects are saved in your own browser, not on a server.

## Getting started

1. Open the link above.
2. Connect the AI (free, with any Google account; everything except the AI features works without it):
   1. Open https://aistudio.google.com/apikey and sign in with your Google account.
   2. Click **Create API key**. The first time, accept Google's terms. Copy the key.
   3. In SignalForge open **Settings** (gear icon, top right), paste the key, click **Save key**, then **Test connection**.
3. Optional: install it as an app. In Chrome or Edge, click the install icon at the right of the address bar. SignalForge then opens in its own window and works offline; the AI features still need internet.

No card or billing is needed. Google sets daily limits on the free tier. If one model's allowance runs out, SignalForge moves on to the next free model by itself.

## A typical first session

1. **Add device** (top bar) and type what is printed on the equipment, e.g. `ALLEN & HEATH ZED2402 MIXER S/NO. Z242X-01001330`. The serial number is split off and stored on that unit; it is never sent to the AI. Known models appear instantly. Anything else is researched in the background (ports and their layout, power draw, dimensions, weight, the South African SKU and price, with sources), and the device fills in when it finishes. You can also add photos of the label or back panel.
2. Or **Import list**: paste or photograph an invoice, spreadsheet or handwritten list. Every line becomes a device or a spare cable.
3. Drag generic items (DI boxes, multiplugs, dongles, adapters, cube adaptors, wall sockets) from the library on the left.
4. **Draw cables** by dragging from one port dot to another. Each cable is numbered automatically (e.g. `A-001` for audio) and gets the right plugs at both ends. Problems are flagged straight away, such as a VGA cable carrying audio, output into output, a 6 m unbalanced run, or a multiplug plugged into a multiplug.
5. Use the **Power** layer to draw mains and DC leads (SANS 164 plugs, IEC C1-C20, DC barrels, EIAJ-01 to 05). **Identify plug** (camera icon) identifies a plug or cable from a photo.
6. Open the **Advisor** and run the **AI system review** for simplification, redundancy and best-value upgrade suggestions in Rand. The **Assistant** (chat or voice) can add and wire equipment, explain problems, and suggest accessories or a shopping list.

Every change can be undone with Ctrl+Z (including the assistant's changes) and is saved automatically.

## What is in Phase 1

| Area | What you get |
|---|---|
| Schematic | Interactive block or front/rear panel view of every device with all ports in order. Port-to-port cables with smart plug selection. Signal-family layer tabs (audio, video, network, control, data/USB, power, RF). Colour by signal, jacket colour or zone. Zone frames. One-click signal-flow auto-layout. PNG/SVG export. |
| Devices | AI research of exact models (including SA-local and no-name items), a custom device builder (ports, power, dimensions, rack units, modular I/O cards), AI diagram-from-photos, unit photos, serial and asset numbers, statuses (active/spare/faulty/storage/planned/retired). |
| Library | 74 generic templates (mics, DI boxes, mixers, wireless, speakers, video, computers, dongles, hubs, network, multiplugs, UPS/inverters, PSUs, wall sockets). Every researched or custom model is saved for reuse. |
| Catalogues | 56 signal types, 186 connector types (including SANS 164-1 to 164-6 and the dedicated variants, IEC 60320 C1-C20, DC barrels, EIAJ-01 to 05), 50 cable types and 78 device categories. |
| Checks | Live validation (signal/connector compatibility, direction, duplicate IDs, over-used ports, unbalanced run lengths, cable type vs signal, power overloads and daisy-chains, rack clashes) plus rule-based design advice (e.g. "move this DI box from the vocal mic to the guitar"). |
| Cables | Editable cable schedule, run sheet, cut list (with allowance), cable inventory by type/ends/colour/length, bulk renumber and auto-label. |
| Inventory | Live BOM (by model, zone, rack or type, including cables) and the full itemised inventory with serial numbers. |
| Racks | 2D front/rear elevations with drag-and-drop U placement, half-width gear and totals, plus a 3D view. |
| Power | Typical and maximum W, amps, BTU/hr and kg, by zone and rack. Power distribution tree with load bars, UPS/inverter runtime, unfed devices. |
| Labels | Printable cable labels (both ends) and equipment labels with QR codes and signal colour bands. |
| Reports | One-click installation pack. Every report exports to PDF, Word, Excel or CSV, or copies straight into Google Sheets (export Word and open it in Google Docs). |
| AI (Gemini) | Device research with Google Search and manual reading, photo identification of devices and plugs, BOM/invoice parsing, a whole-system review with South African price checks, and a design assistant with tools that edit the project (chat and en-ZA voice). |

## How the free AI is used

- **Research** first searches Google with **Gemini 2.5 Flash-Lite**. On the free tier that is the only model that includes Google Search, about 500 searches a day. The main model then reads the manual and product pages it found and writes the port-by-port specification. Without search, it works from the model's own knowledge and marks the result "not checked online".
- **Main model**: **Gemini Flash (latest)** by default. Settings lists every Gemini model your key can use.
- **Limits**: if Google's per-minute limit is reached, SignalForge waits and retries. If a model's daily allowance is used up or Google retires it, SignalForge moves on to the next free model.
- **Background work**: research runs two at a time while the page is open. If you close it partway through, unfinished research starts again the next time you open the project.
- **Paid plans**: if you switch on billing for your Google AI Studio project, the same key gets the higher limits. Google Search then works on every model, and Google doesn't use your data. A Google One / Google AI Pro subscription for the Gemini app does not change the API's limits.

## Your data and privacy

- **Projects, your device library and photos** are stored in this browser on this computer (its IndexedDB storage). There are no SignalForge accounts and no SignalForge server; nobody else can see your projects.
- **Another computer**: open **Projects** and click **Export this project** (photos included), then **Import a project file** in SignalForge on the other computer. **Back up everything** saves every project, your library and all photos in one file, and **Restore a backup** brings them back.
- **Keep a backup**: clearing your browser's site data (or uninstalling the browser) deletes your projects, so download **Back up everything** now and then. SignalForge also keeps automatic backups of each project (at most one every 10 minutes, the last 30) and keeps deleted projects in **Recently deleted** for 30 days.
- **Your Gemini key** is stored only in this browser and is sent only to Google. Each computer or browser needs it pasted once. On a shared computer, click **Remove key** in Settings when you finish.
- **What goes to Google:** the make and model text you type, photos and documents you attach, and, for the assistant and the system review, your device and cable list. Serial numbers are never included, although a photo of a label can still show one. On Gemini's free tier Google may use what is sent to improve its products, and people may review it, so don't attach photos of anything private.

## Troubleshooting

- **"Gemini is not connected"**: paste a key in Settings (see Getting started).
- **"Google did not accept the Gemini API key"**: copy the key again from https://aistudio.google.com/apikey, or create a new one.
- **"The free Gemini allowance for today is used up"**: it resets daily. Meanwhile everything except the AI features keeps working.
- **"Not checked online"** on a researched device: Google Search wasn't available (e.g. its daily searches were used up). Press **Research again** later, or check the ports against the real unit.
- **"SignalForge could not open its storage"**: private / incognito windows, or settings that block site data, stop the browser saving projects. Use a normal window.
- **My projects are not there**: projects belong to the browser they were made in. Open SignalForge in that browser on that computer, or import an exported project file / restore a backup.
- **Research is wrong or incomplete**: select the device, use **Edit ports / model** to correct it, then **Save to my library**. Or press **Research again** with a note (e.g. "the 2019 version with USB-C").

## Publish your own copy

SignalForge is a static website, so anyone can host a copy for free on GitHub Pages:

1. Fork this repository (or push it to a new repository of your own).
2. In the repository open **Settings → Pages**, and under **Build and deployment → Source** choose **GitHub Actions**.
3. Push to `main` (or run the **Publish website** workflow from the **Actions** tab). The site appears at `https://<your-github-name>.github.io/<repository>/` after a minute or two.

## Development

```powershell
npm install
npm run dev        # http://localhost:5178 with live reload
npm run typecheck  # all packages
npm test           # core unit tests
npm run build      # production build in apps/web/dist (BASE_PATH sets the sub-path, e.g. /signalforge/)
npm run preview    # serve that build
```

Building with `VITE_GEMINI_BASE` points the AI at another Gemini-compatible address, for example a local stand-in server, to test the AI features without a key.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how it fits together and where Phase 2 plugs in.

## Licence

MIT - see [LICENSE](LICENSE).
