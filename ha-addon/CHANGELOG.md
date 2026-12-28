# Changelog

## 0.41.0
- **Laser** (new area, can be switched off under Settings → General → Features)
- **Rib lamp**: drag the profile, choose height, ribs and rings, see it lit, in daylight or exploded. Cutting sheets as LightBurn project, SVG or DXF
- **Material test**: 25-field test grid for cutting and engraving, finer second pass, and a fit test that sets the kerf
- Laser materials and shipping box materials are one list; birch 3 mm and poplar 4 mm added
- New and not yet proven on many machines: the wood values are only starting points. Run the test grid and the fit test before cutting a lamp, and use LED bulbs only

## 0.40.1
- **Set up station** now describes the current PrintDock Station with touch display ES3C40P: parts, connectors, which firmware file to use, Wi-Fi by scanning a code. Warns about the UART connector, which carries 5 V. The older build with OLED keeps working and is linked
- README: station, printable case and loading brought up to date

## 0.40.0
- **The real model in Home Assistant**: each printer gets an image entity *Model* showing the part being printed, drawn from the tool paths in the G-code (outer walls, thinned out). Dashboards such as Hauslicht use it to let the part grow layer by layer
- Works for files stored in PrintDock, including prints started elsewhere under the same file name. If the paths cannot be read, the slicer preview is used instead

## 0.39.0
- **PrintDock as a phone app**: bottom bar (Today, Printers, Orders, Business, More), a printer page with preview or camera, and large touch targets. Works on iPhone and Android, also inside Home Assistant. Nothing changes on the computer
- **Start print** on the phone: pick a file, check printer and filament, confirm the plate, go. If the printer is busy, the print joins the queue
- **Install on the Home Screen** (needs your own https address, see docs/remote-access.md)
- **Notifications straight to the phone** without an extra app: fault, finished, new order, spool running low, maintenance – chosen per device under *More*. End-to-end encrypted, no Firebase
- **Scan spool labels** with the camera (QR code), on iPhone too; without https by taking a photo
- Login stays valid as long as the app is used at least every 30 days

## 0.38.0
- **PrintDock Station with touch display** (ES3C40P, firmware 0.4.0): place a spool and see what is left, load it, write tags, create a new spool or copy an existing one – all on the display. It follows the accent colour set in PrintDock
- Blank tags are written right after creating or choosing a spool; tags that already carry data are only linked, never overwritten
- Existing stations with the small display work as before

## 0.37.0
- **New look, shared with PrintDock Screen**: grey background, white boxes without borders, a coloured sidebar, larger headings, one typeface (Archivo, bundled), light and dark
- **Any accent colour**: Settings → General → Accent colour offers nine colours plus your own; sidebar, buttons and the dark theme are derived from it and stay readable. The default is now green – installations still on the old default (cobalt) switch once, pick any other colour afterwards
- **Status by shape and colour**: triangle = printing, two bars = waiting, ring = idle, warning triangle = fault. Status colours never follow the accent colour; printing is now green, idle is neutral
- **Today** starts with all printers side by side: state, preview of the part, progress and finish time. Tap one to open its details
- **Filament**: spools are drawn in their real colour and as full as they are

## 0.36.0
- **PrintDock Screen updates via PrintDock**: upload the printdock-screen-u1.tar.gz once (edit printer → Upload package); every paired display offers the new version under Settings and installs it itself – no SSH
- PrintDock Screen can report "plate is clear" from its print-finished card

## 0.35.0
- **New look**: calmer, more professional interface – Inter typeface (bundled, no more Google Fonts), quieter colours with clear status colours (idle green, printing blue, waiting yellow, fault red), sentence-case labels, compact buttons, light and dark
- **Sidebar** with sections (Production, Stock, Operations), counters as text and a **search over everything** (Ctrl/⌘ + K): pages, printers, orders, files, spools
- **Today**: status bar per state and a new **schedule timeline** – what each printer is printing and what the queue will put on it over the next hours, with a "now" line
- **Printers**: uniform tiles (camera or preview, state, progress, three key values); click a tile for all details in the side panel (bottom sheet on phones)
- **Orders**: key figures, tabs and a proper table with parts progress, due date, source, status and amount

## 0.34.0
- **WLED status light** (new module, off by default – Settings → Features): a WLED LED strip per printer shows its state – idle green, printing blue with a progress bar, waiting yellow (paused or plate to clear), fault red, off when the printer is unreachable. Blinks green briefly when a print finishes. Set it up per printer (address, segment, brightness) with a **Test light** button; several printers can share one strip via segments

## 0.33.1
- Fixed: **Pair PrintDock Screen** did nothing when clicked (the button was wired to the wrong dialog)

## 0.33.0
- **PrintDock Screen** (own touchscreen UI for the Snapmaker U1, separate project): edit a Klipper printer → **Pair PrintDock Screen**. PrintDock puts its address and key into the printer's Klipper config; the display then shows the next jobs for this printer (with start), assigns spools from stock to T0–T3 and ticks off maintenance
- New compact API for the display: `GET /api/screen/<printer>` plus `start`, `assign`, `maint`

## 0.32.0
- **One sales system for every channel.** Etsy, the portal shop and print-on-demand orders from the print portal now all run through *Sales*: job or stock, shipping with tracking number, invoice, delivery note, customer card, DHL label
- **New: Business → Items** – one item list for every channel. An item has variants (e.g. colours); each variant says what gets printed (part, file, personalised model or a set) and keeps its own stock of finished pieces. *Reprint* prints all parts of a variant for stock. Pictures, texts, price, weight and shipping box live on the item
- **Portal shop as a sales channel** (needs print portal 1.8): items are maintained in PrintDock and published to the shop with pictures, texts and stock. On first connect PrintDock takes over the existing shop items once. Paid shop orders ship straight from stock (booked out, stock reported back to the portal) or become a job; pick-ups are reported as "picked up"
- **Print-on-demand as a sales channel:** portal jobs become orders once the customer accepts the quote (amount = quote + shipping). *Create job* takes over the uploaded files; shipping reports status and tracking number to the portal. For a DHL label without an address in the order, the label uses the address from the customer card
- **One stock:** the shop's stock now comes from PrintDock's stock – no second stock in the portal any more
- **Etsy listings are linked to an item variant** (replaces *Listing mapping*); existing mappings were converted into items automatically, the stock of a part that belonged to just one listing moves to the variant
- Settings → Sales → Channels shows the portal shop and print portal next to Etsy (no credentials needed)
- *Today* shows orders to ship and items running low across all channels
- Print portal **1.8** (separate upload): items with PrintDock ID, bulk stock update, order lines carry the item ID


## 0.31.1
- **Only one menu:** the sub-pages of the open area now unfold right in the left sidebar (indented, with their counts) instead of a second side menu inside the page – pages get their full width back. Settings work the same way

## 0.31.0
- **Streamlined menu – eight fixed areas, no more tabs at the top:** *Today · Printers · Jobs · Library · Filament · Business · Websites · Settings*. Areas with several pages have a side menu inside the page (like Settings); work areas use a slim one so the content keeps its width. On phones the side menu becomes a swipe row. All page addresses stay the same; a saved menu order keeps working
  - **Printers:** overview, queue, maintenance, archive and statistics together
  - **Library:** parts, files, models and reslicing
  - **Business** (with Sales): customers, invoices, stock, shipping boxes
  - **Websites** (with a print portal): maintenance mode for all sites and the portal, connection, shop items, shipping & payment, materials, prices, generator, mail texts, legal, portal settings
  - **Settings → Sales:** channels, listing mapping, rules, company & documents (previously "Setup" under Jobs)
- **Jobs is one list:** every order, request and your own production jobs are one row each with one status, from arrival to shipping. Production progress (e.g. 3/8) sits on the order; your own jobs open in the usual job dialog. *Print planning* shows the detailed production view, *New job* creates one
- Side-menu items show their counts (e.g. new orders)


## 0.30.0
- **New area "Jobs" (Aufträge):** sales, print portal, models, files and jobs are now one menu item with tabs – *Inbox · Jobs · Library (Parts, Files, Models) · Sales (Customers, Invoices, Stock, Shipping boxes) · Setup*. Usable without selling: Inbox and the sales tabs only appear once Sales or a print portal is switched on. All pages keep their addresses; a saved menu order keeps working
- **Inbox:** every order and request in one list – Etsy orders, print-portal requests and quotes, portal-shop orders. One status for all (*Needs you · Waiting for customer · In production · Ready to ship · Done*), the next step per entry ("Write quote", "Map listing", "Ship" …), filter by status and source, search. A click opens the order where it's handled
- **One customer base:** customers from the print portal and the portal shop join the sales customers (from "confirmed" / "paid" on, plain requests are not stored). The customer card lists orders from every source
- **Setup** with its own side menu: channels, listing mapping, rules, company & documents, and everything for the print portal (connection, maintenance, shop items, shipping & payment, materials, prices, mail texts, generator, legal, portal settings)
- Sidebar shows one summed number per menu item instead of several

## 0.29.3
- **Fix – flickering previews in Files and Parts:** both pages were rebuilt completely on every live update (printer status, queue …), so all thumbnails reloaded every second. They now update in place like every other page
- **Fix – sections closing by themselves:** expandable sections (e.g. *Settings* under Models) no longer snap shut on live updates – everywhere in PrintDock
- **Models can be deleted** (list and editor); print files and parts already created are kept. Editor also offers the .scad download
- Mobile: pages no longer scroll sideways in Shipping boxes, Reslicing, Remote access and the printer settings
- Clear message instead of "Invalid URL" when registering the dashboard card without a Home Assistant connection

## 0.29.2
- **Fix – Models could take PrintDock down:** rendering on the server kept OpenSCAD's memory (several hundred MB for large models) and could get the whole PrintDock process killed on small machines (e.g. a Home Assistant VM). Each server render now runs in its own short-lived thread that frees everything afterwards
- **No silent server fallback any more:** if a browser can't run OpenSCAD itself, the editor says why and offers *Render on the PrintDock server* instead of quietly loading the server
- Browser rendering is sturdier: engine is handed to the render thread only if the browser supports it (otherwise the thread loads it itself), fresh thread after large models, time limit, clear error if the engine doesn't start
- Personalised parts for orders: at most two automatic attempts, so a failing render can't loop on every start

## 0.29.1
- **Models: rendering moves to your computer.** The editor now runs OpenSCAD in the browser of the device you're using (background worker, engine compiled once and cached) instead of on the PrintDock server – on a Mac much faster than in a Home Assistant VM. Falls back to the server if the browser can't
- **3D preview via the graphics card (WebGL):** models with hundreds of thousands of triangles rotate smoothly
- **Preview: fast** – renders with `$preview = true` and capped `$fn`/`$fa`/`$fs`; STL and print files always full quality
- STL download and *Create print file* use the result computed in the browser (uploaded to PrintDock), no second render on the server
- Server rendering is faster too: the engine is compiled once instead of on every render
- Status shows where and how long a model was computed

## 0.29.0
- **Models (OpenSCAD, new menu item):** parametric models right inside PrintDock. OpenSCAD 2025 runs on the PrintDock server as WebAssembly (Manifold engine, CGAL as fallback) in its own thread with a time limit – so editing and previewing also works on a phone
- **Customizer as a form:** parameters are read by OpenSCAD itself – sections, labels from comments, sliders, drop-downs, checkboxes, vectors – with reset per field and **presets**. Code tab with line numbers, Ctrl+Enter / Ctrl+S, errors with jump to line
- **3D preview** to rotate and zoom (touch too), size, volume and weight estimate, results are cached
- **Print file in one click:** STL into Files, assigned to a new or existing part, optionally sliced straight away via reslicing
- **Libraries & fonts** for all models: .scad files, ZIPs such as BOSL2, own fonts (DejaVu Sans included)
- **Sales:** map a listing to a model – personalisation, variation, first name, name or order number fill parameters; PrintDock renders a part per order (identical values are reused), then creates the job and, with reslicing on, slices it for printers with a learned profile
- New dependency: openscad-wasm-prebuilt (OpenSCAD 2025.01, GPL-2.0-or-later, runs as separate program)

## 0.28.0
- **Shipping boxes (Sales → Shipping boxes):** cut corrugated boxes with the laser – mailer box with lid (FEFCO 0427, no glue) and folding carton (FEFCO 0201). Enter the inside size, PrintDock calculates the blank with creases, kerf compensation, outside size and box weight, with a live preview
- **LightBurn project (.lbrn2)** with ready layers (C00 engrave, C01 crease, C02 cut) and laser settings per material; SVG and DXF too. Material profiles with thickness, grammage, kerf, perforation or scored creases. Work area preset for the Snapmaker Ray (600 × 400 mm)
- **Sheets:** as many identical boxes as fit on a sheet, or boxes for several orders mixed on sheets – each with its own engraving – and a "lasered" mark per order
- **Shipping format check:** outside size and weight against your formats (DHL Kleinpaket, DHL Paket, editable), with the inside height that still fits a Kleinpaket
- **Linked to sales:** box and weight per listing, box and shipping weight (goods + box + padding) in the order, personal engraving per order (e.g. "Danke, {vorname}!"), DHL label takes over weight and Kleinpaket
- New dependency: clipper-lib (outline union and kerf offset)

## 0.27.0
- **Sales (new, switch on under *Settings → General → Features*):** orders from your sales channels in one inbox – starting with **Etsy**, more channels (eBay, Shopify, WooCommerce) will follow. Each channel can be switched on and off on its own
- **Etsy:** connect your shop with your own Etsy app (keystring + shared secret, login via Etsy with PKCE – no password in PrintDock). PrintDock fetches paid, unshipped orders on a schedule (default every 10 minutes) and keeps the login alive by itself. If the browser can't return to PrintDock after approval, paste the address instead
- **Listing mapping** (*Sales → Listing mapping*): link each Etsy listing (by SKU or listing/variation) once to a part or file – also **sets** with several parts and quantities, plus pieces per plate. Then PrintDock **creates the job automatically** for new orders (optionally straight into the queue). Personalisation, buyer message and gift note end up in the job notes; *ship by* becomes the due date
- **Orders** (*Sales → Orders*): new, to map, in production, ready to ship, shipped. *Ship* with carrier and tracking number reports it to Etsy (buyer gets Etsy's shipping email); afterwards the finished job is archived. *From stock* skips printing. Packing slips for everything ready to ship. Orders shipped or cancelled directly on Etsy are synced back
- Notification event "New order (Sales: Etsy …)" (switched on once for existing channels)
- **Invoices (GoBD):** drafts, finalise with sequential numbers, immutable documents in an append-only journal secured by a SHA-256 hash chain (incl. PDF/XML checksums), corrections only via cancellation invoice, *Check* for changed documents/files and number gaps. PDFs are PDF/A-3 with embedded Factur-X/ZUGFeRD e-invoice (EN 16931); XRechnung file for business customers. Small business (§ 19 UStG) supported. Invoices manually, as draft on order import or finalised automatically on shipping
- **Export for your tax advisor:** document package (ZIP), DATEV posting batch (EXTF 700, SKR 03/04), sales ledger CSV, process documentation template
- **Delivery notes** with own number range, **customers** created from orders (customer number, orders, revenue, invoices, company/VAT ID)
- **Stock:** finished parts with minimum stock, *from stock* deducts, *reprint* credits finished pieces, movements log. **Report stock to Etsy** per listing (stock-based or fixed quantity for print on demand) – needs a reconnect for the new Etsy permission
- **Rules** for new orders: conditions (channel, item/SKU, country, amount, message/personalisation, gift) → tag, hold, from stock, priority, queue
- **DHL labels** (Parcel DE Shipping API v2): sandbox and live, domestic and EU, label PDF, tracking number taken over when shipping, cancel labels
- New dependencies: pdf-lib, @pdf-lib/fontkit (PDF creation); DejaVu Sans font and sRGB profile bundled

## 0.26.0
- **PrintDock Desktop:** PrintDock as a regular app for Windows, macOS and Linux – installer, own window, icon in the tray / menu bar, start at login. On first start you choose: run PrintDock **on this computer** (no Node.js needed) or **connect to an existing PrintDock** (Home Assistant add-on, NAS, Pi). Download under *Releases* on GitHub
- **Reslice helper built in:** PrintDock Desktop can run the reslice helper in the background – no separate helper program needed. If PrintDock runs inside the app, it pairs automatically
- PrintDock Desktop announces new versions itself; *Settings → System* links to the new installer instead of updating in place
- Releases now include the installers and the standalone helper programs for Windows, macOS and Linux (the download buttons under *Settings → Reslicing* work again)

## 0.25.0
- **Shop in the print portal** (needs print portal 1.7): sell finished parts with variants (e.g. colours), stock, pictures and specs. Customers pay automatically with **PayPal** (also card or direct debit through PayPal) or by bank transfer; items are reserved while paying and go back into stock if the payment doesn't arrive. Shipping cost comes from your **shipping rates by weight** (plus packaging, free shipping from an order value, pickup)
- **Shop orders** (*Print portal → Shop orders*): to ship, awaiting payment, shipped; detail with address and history, *Shipped + tracking number* (customer gets an email), *Picked up*, *Mark as paid*, cancel (stock goes back), packing slips for everything to ship. New paid orders: count on the menu, pop-up, hint on *Today* and the notification event "New order in the shop"
- **Shop items** (*Print portal → Shop items*): overview with stock per variant, sales in 30 days and a visibility switch; edit page with texts, price, weight (shows the shipping class), pictures (upload or **photo of the last print**), matching generator part, cost and margin from the linked print file, stock correction with − / +. Open or close the whole shop with one switch
- **Reprint:** creates a stock order with the variant's print file (part or file from the library) and puts it in the queue; every finished piece raises the stock in the portal automatically. Items below their reorder level show up on *Today*
- **Shipping & payment** (*Print portal → Shipping & payment*): shipping rates with sample calculation, packaging, free shipping, pickup, PayPal (client ID, secret, sandbox/live, connection test), bank transfer with bank details and reservation time

## 0.24.2
- **Generator with libraries** (*Print portal → Generator*, needs print portal 1.6.1): parts may include their own library with `use <x.scad>` / `include <x.scad>` (same folder, also nested). Upload a library as a single .scad file without parameters, or a **whole zip** – PrintDock lists all parts with name, short text and material from the file headers, you tick which ones to import; libraries come along automatically. New parts start hidden, "Test" opens them anyway. A part whose library is missing is flagged and stays hidden for customers
- Rejections from the print portal now show their actual reason instead of "502"
- Fix: in *Settings → Home Assistant* (and other pages without a plain box at the top) the left settings menu ended up far down the page
- Add-on: if `launcher.js` is missing (update from PrintDock before 0.24.1 on a local add-on), the add-on starts `server.js` directly instead of restarting endlessly

## 0.24.1
- **Print portal – nothing gets missed:** new requests, accepted or declined quotes and customer messages are highlighted until opened – in PrintDock (count on the menu item, coloured rows with a label, filter *Unseen*, *Mark all as seen*, a pop-up as soon as something comes in, a hint on *Today*) and the same way in the portal admin. Opening a request in one place marks it as seen in both. Notification event "Customer responds in print portal" (switched on once for existing channels). Needs print portal 1.6
- **Generator** (menu *Print portal → Generator*): upload your own OpenSCAD parts, show or hide parts, change order, name, short text and recommended material, see the detected parameters and test a part in the portal – also hidden ones
- **Legal** (menu *Print portal → Legal*): built-in terms and withdrawal notice in the portal, generated from your details (provider, small business, customers, payment, delivery) or as your own version. Customers tick a box before accepting a quote and get both with the order confirmation by email
- **Update from file** (*Settings → System → Updates*): install a PrintDock zip without GitHub – data and settings are kept. Also for the Home Assistant add-on and Docker: the version lives in the data folder; a newer version from Home Assistant or the image takes over again. The add-on needs this release once via Home Assistant before it can do this
- Fix: the switch *Clear plate automatically* for demo printers couldn't be clicked

## 0.24.0
- **Simulated printers** (*Settings → System*, once there are demo printers): choose the simulation speed – real time, 10×, 60× (as before) or 300×. Applies right away, also to running prints
- **Clear plate automatically** for demo printers, with a waiting time (immediately, 30 s, 2 min, 10 min) – with auto start the queue keeps running endlessly
- **Demo stays demo:** demo printers only take demo spools and never book real stock (real spools already in demo printers go back to storage on update). Demo prints don't reserve filament, don't appear on the shopping list and send no low-filament or humidity alerts. As soon as there are real printers, demo prints are left out of statistics and usage – they stay visible in the history

## 0.23.0
- **Run the print portal from PrintDock** (menu *Print portal*, once a portal is connected): requests with 3D preview of STL and 3MF files, quotes with status, price, shipping and a message to the customer, paid, tracking number, internal note, delete, take over into PrintDock with one click. Plus maintenance switches (as provided by the portal), materials, prices and quantity discounts, email texts and the portal's general settings. Needs a portal with the full interface – see *docs/portal-api.md*
- **Price suggestion** per request: weight and print time from the portal with your own cost rates, plus the portal's base fee, colour surcharge and minimum order value
- **Notification on new requests** (new event "New request in the print portal", switched on once for existing channels)
- *Take over confirmed orders automatically* can now be switched off – then requests are taken over by button
- **Themes** (*Settings → General → Appearance → Style*): upload your own look as a zip package – name, logo, colours for light and dark, fonts and a little CSS. Stored in the data folder, kept across updates and in backups. Structure and example: *docs/themes.md*
- *Workshop live*: printers without a nickname now show their own name; default colours neutral

## 0.22.0
- **Print portal** (new, optional – *Settings → Remote access → Print portal*): PrintDock takes over confirmed orders from a print portal on regular web hosting. Model files go into the library, the order is created with items, material and colours as notes, and gets a status link. Progress goes back to the portal: *printing* as soon as a part runs, *shipped* when the post-processing step "Versendet" is done, *closed* when the order is closed. All connections go out from PrintDock; the home network stays closed
  - Choose whether orders come in as soon as the customer confirms or only once marked as paid
  - *Customer links via the portal*: the portal also acts as status server (same interface as `relay/`), so customers see progress and photos of finished parts on the portal's order page
- **Workshop live**: every minute a snapshot of the printers goes to the portal for a public "What's printing?" page – nickname and colour per printer, status, progress, material and expected end. Choose which printers appear. Customer orders only show up as "Customer order", never with file names
- Removed an accidental copy of the whole project in `state/` from the repository

## 0.21.2
- **Public beta:** README, guides and add-on documentation rewritten for users – in English and German as separate pages (installation, getting started, remote access, status server). A small *Beta* badge in the sidebar leads to the bug report
- New section on **reslicing** in the README; developer topics (project layout, printer drivers, API, translations) moved to *docs/development*
- Add-on documentation: login protection is under *Settings → System*, port 3080 is also needed by the station and the reslicing helper

## 0.21.1
- Fix: after switching on *Reslicing*, *Settings → Reslicing* stayed on "Loading …" (and *slice* was missing under *Parts*) until the page was reloaded. If the data can't be loaded, the page now says why and offers *Try again*

## 0.21.0
- **Reslicing with OrcaSlicer** (new, optional – *Settings → General → Features* or *Discover more*): if a part lacks the variant for a printer, PrintDock has it sliced by a small helper on your PC. Under *Parts* every missing printer gets *slice*; the result becomes a new variant for exactly that printer, so queue and orders use it right away
  - **Learns your profiles:** when you upload a 3MF that belongs to a printer, PrintDock remembers its settings – printer, process and the filament per material (from Bambu Studio, Snapmaker Orca, Anycubic Slicer Next or OrcaSlicer). Taken from the source part: layer height, walls, infill, supports, brim, seam; everything else comes from the target printer's profile. Without a learned profile Orca's own default profiles are used
  - **Three attempts:** learned profile → learned profile with Orca's printer profile → Orca default profiles; clear messages when a part is too big for the bed, has too many colors or OrcaSlicer is too old, with the OrcaSlicer output for details
  - **Colors:** for multi-color parts a short dialog asks for the material per color; the slot is chosen at start as usual
  - **Helper:** program for Windows, macOS and Linux (or the script with Node.js) – finds OrcaSlicer and its profiles itself, paired once with a code like the station. Jobs wait while the PC is off
  - *Today*: if a printer is free and a scheduled part has no variant for it, PrintDock suggests slicing one
- *Settings → Reslicing*: helper status, download and pairing, learned profiles per printer (forget), recent jobs with retry

## 0.20.1
- Fix: printers can now be assigned to areas – an *Area* column right in the printer list under *Settings → Printers & filament*, and the area field moved to the top of the printer dialog. The area switch above the printers has *⚙ Areas …* to create and rename areas
- The side menu in *Settings* stays in place instead of scrolling along
- Sidebar footer: version and GitHub link only

## 0.20.0
- **Parts with variants:** under *Files → Parts* a part is one model (e.g. "cable clip") with one sliced file per printer or printer type. Queue and orders schedule the part – it starts on the free printer that has a variant, so an order "20 × cable clip" spreads over X2D, U1 and Kobra at the same time. Each part shows which printers are covered and which are missing; per variant you can pin fixed printers instead of the model from the file. Existing files become one part each on update – nothing is lost
- **Asked on upload:** after uploading, PrintDock asks which part the file belongs to (suggested from the name, e.g. "Kabelclip_X2D" → "Kabelclip") and for which printers (preselected by the printer model in the 3MF/G-code), optionally scheduling it right away. Files from the slicer and the inbox are assigned automatically: same name and printer = new version, same name and other printer = another variant
- **Setup levels:** Hobby, Maker or Workshop in the setup wizard and under *Settings → General* – PrintDock shows only what you need, every feature can still be switched individually. **Discover more** lists what is off with one sentence on what it brings and *Switch on*; a small hint in the sidebar points there
- **Arrange views:** *Arrange* on *Today* and *Printers* – drag boxes and printer cards or move them with arrows (also on phones), hide boxes on *Today*. For all devices or only this one; *Default* resets
- Queue and *Today* show the part name; the queue column is now "Part / file"

## 0.19.1
- **Station: decide yourself where a spool goes.** After assigning or creating a spool at a storage/workbench station there are two equal ways: **Store** (with storage place, suggestions from existing places – also takes it out of a slot) or **Load into …** (free slots as buttons, or *Next slot*: the next slot that reports a fresh spool gets it)
- Fix: after assigning a tag the spool no longer jumps to "waiting to be loaded" on its own. Only stations at a printer (or the button on the station / *Next slot*) arm a spool for loading
- **New spool from the station:** *New spool* offers *Apply* for every connected station – takes the tag (and its data from OpenSpool/ACE tags) and the gross weight; with an empty spool weight PrintDock calculates the remaining amount. The tag is assigned to the new spool right away – also for filament you don't have in stock yet
- *Today*: a blank or unknown tag on a station (or read with the phone) appears at the top of *To do* with *Assign …*

## 0.19.0
- **Station page as a workbench:** each station shows its scale as a plate – empty, an unknown tag, or the spool with a remaining-amount ring. Header with module chips (NFC, scale, display, humidity), place, firmware and a gear to its settings
  - **Known spool on it:** remaining amount, last weighed, place and reservations; *Weight applied* with **undo** (10 minutes); **Load right away into …** with the free slots as buttons (or just load it – the next slot that reports a fresh spool still gets it); open spool, write tag, label, to storage
  - **Blank or unknown tag:** three clear ways – create a new spool, assign an existing one, or ignore it (e.g. the card that came with the reader) – plus suggestions of untagged spools that match by weight
  - **Recently at the station:** the last weighings, assignments, loads and written tags (kept across restarts; repeated weighings of the same spool are merged)
  - **Notice from anywhere** in PrintDock when something is placed on a station (*S-014 PETG Blue · 812 g → View*), can be switched off per station; small station card on *Today* and on *Spools*
  - Fix: opening the station page directly (reload, bookmark) jumped to the start page
- **New *Today*:** structured cards with equal heights per row – *To do* and *Printers* (all printers with status light, progress and finish time) on top, then *Up next*, *Filament* (low spools and the station), *Due this week* and *Last 7 days* (prints, success rate, print time, filament, costs and a small chart). Long lists end with “+ N more”
- **One look throughout:** cards in a row have the same height and their buttons sit at the bottom (spools and other card grids); the settings menu starts level with the first box on the right
- Printer card: the settings button is a gear again (was a sun-like icon)
- Bottom left in the menu: version with update hint, *by Codegulasch* and a GitHub link

## 0.18.0
- **SMB share directly:** new storage mode *SMB share* under *Settings → System → Storage location* – enter server, share, optional subfolder, user and password; no mounting, no Home Assistant network storage needed (NAS, TrueNAS, Synology, Windows share). New files are staged locally and pushed to the share, fetched back when needed (print start, download, photo); thumbnails stay local. Print files and photos are no longer part of the PrintDock/HA backup in SMB mode. Switching back pulls everything back, the copies on the NAS stay. Clear error messages (wrong password, share not found, no write access, VM without network bridge …). `smbclient` is included in the add-on and Docker images and installed by the Pi installer
- **Areas:** group printers by room or print farm (*Settings → Printers & filament → Areas …*). The overview is grouped by area (collapsible) and can be filtered via the area chips; counts and *Today* follow the filter. Queue entries and orders can target an area – automatic printer choice then only uses printers there, and the queue says "no matching printer in area X". The HA overview card gets an `area` option
- **Equal card heights:** printer cards in one row are the same height, controls and filament sit at the bottom; more space between rows
- **Fix: absurd print time (e.g. 15 h for a one-minute print)** on Anycubic – an implausible elapsed time from the printer at print start is now ignored
- Fix: the *Station* page disappeared as soon as a station without modules connected
- Fix: green accent colour swatch
- New *Getting started* guide (`docs/getting-started.md`), GitHub issue templates, new screenshots

## 0.17.1
- **Storage location on a NAS or server:** print files, photos and backups can be moved under *Settings → System → Storage location* – so Home Assistant does not fill up and HA backups stay small. One path, own subfolders (`dateien`, `fotos`, `sicherungen`, each optional); PrintDock copies the existing files over with progress and only then deletes them locally. Works on every installation: add-on via HA network storage (`/share/<name>`, now also `/media/<name>`), Docker via a volume, Pi/Linux via fstab, Windows via UNC path (`\\nas\share\printdock`), macOS via `/Volumes`. *Check* tests write access and free space and warns when the folder is on the same disk as the data folder (NAS not mounted?)
- **NAS unreachable:** PrintDock keeps working, stores into the data folder meanwhile and moves the files over once the NAS is back (every 10 minutes or *Move now*). *Today* and the platform check show it. A marker file prevents writing into an empty mount point on the local disk
- Backups (download and automatic) include the files on the NAS

## 0.17.0
- **Archive instead of a hidden history:** new menu item *Archive* (under Production) – every finished print with **start and end** (from–to), grouped by day with totals (prints, success rate, print time, filament, costs). **Search** across file, order, customer and printer; **filters** for period (today, 7/30 days, month, year, custom), printer, result, source and order; **CSV export**; *Print again*. Up to 20,000 prints are kept (was 1,000, of which only 300 were shown under *Statistics → History*)
- **Prints sent straight from the slicer or started on the printer are archived properly:** PrintDock fetches the file from the printer into the library (Klipper/Snapmaker U1 via Moonraker, Bambu via FTPS incl. the printed plate, OctoPrint; Anycubic with Rinkhals) – with preview, grams, filament deduction (now also for Bambu), costs and *Print again*. Identical files are stored once. Multi-colour prints book the grams per tool or – on Bambu – by material and colour of the used slots
- **Assign to an order:** a print that clearly matches one open order item counts there automatically; otherwise *Today* and the archive offer *Assign order …* (suggestions, any order, or *no order*). Assigned prints count as finished parts with costs, photo, label and status link
- **Printer busy with an outside print:** the queue and *Today* say so instead of only "waiting"
- **Resumed after a power cut** counts as one print – no double filament deduction, no failed-print question
- **Re-sliced version of a file:** uploading a file with the same name but new content offers on *Today* to switch open orders to the new version
- Fix: an entry on "sending" is only taken over when the printer prints that same file – a different print started on the printer is no longer mixed up with it
- New settings under *Printers & filament → Archive*: take over files, maximum size, delete taken-over files without an order after X days, assign automatically

## 0.16.3
- **Fix: automatic transfer stuck on "sending".** Some printers (e.g. Snapmaker U1) start the print but answer the upload late or never – PrintDock waited up to 15 minutes, the entry stayed on "sending" although the print had long finished, and nothing started after "plate clear". Now the start counts as done as soon as the printer reports the print; the entry follows the print, is closed at the end (history, order, filament) and the next print starts normally. If PrintDock restarts during a transfer, it matches the entry against the history instead of retrying – no file is printed twice. The printer card offers *Stuck?* when the printer has not reported the print after 3 minutes
- **Print mode per order and queue entry:** *Series print (automatic)* – all prints queued, after "plate clear" the next one starts by itself. *Series print (manual)* – all prints queued, each start by button. *Single print* – only one print queued at a time and started by hand; *Print* on an order prints the next single part. Set it in the order (applies to its waiting entries), on every queue entry and when scheduling a file; default for new entries under *Settings → Printers & filament → Print start*. The printer settings *Auto start* and *Keep printing orders* are replaced by this; existing entries and orders take over the previous setting
- **Clearer queue:** "Running now" and "Waiting" sections, a print-mode column, and the status says what happens next – "starts automatically", "waiting until X is done", "waiting for plate clear on X", "start by hand" or the reason why it waits

## 0.16.2
- **Status server for regular web hosting:** PHP version (`relay/php`) – upload via FTP, enter a key, done. Same interface as the Node version; PrintDock now sends changes as POST with an override header so it also works with hosts that only allow GET/POST

## 0.16.1
- **Fix: nothing started after "plate clear".** PrintDock now tries to start immediately and says what happens – on the printer card, on *Today* and in a message: "Starting: X" or "Does not start because …" (auto-start off, entry still stuck on "printing", last start failed, humidity, start window, profile/filament) with a button to fix it. A stuck entry on that printer is asked about right away instead of after 3 minutes. Failed starts are retried automatically after 2 minutes (up to 3 times) instead of being blocked for good. *Keep printing orders* now also works after prints that were started on the printer itself
- **Fix: dryer missing while the printer is offline.** The built-in dryer last reported (AMS 2 Pro/HT) stays visible – "printer offline", drying works again once it is reachable
- **Customer links via your own server:** new **status server** (folder `relay/`, Docker or Node, no dependencies). PrintDock pushes the status page of shared orders (no costs) and the photos of finished parts there; customer links, QR codes and labels then point to `https://status.example.com/s/<code>` – reachable from anywhere without opening the home network. Several PrintDock installations with their own keys, company name and link in the footer, pages expire after the order is done (default 30 days), turning a link off deletes it on the server too. Two variants with the same interface: **PHP for regular web hosting** (`relay/php`, upload via FTP – works without URL rewriting and with hosts that block PUT/DELETE) and Node.js/Docker for your own server. Setup: *Settings → Remote access → Customer links*, guide in `relay/README.md`

## 0.16.0
- **Stuck queue entries are cleaned up:** running prints now survive a restart of PrintDock (e.g. during an update), so the end of the print is no longer missed. If an entry still shows "printing" while the printer has been ready for 3 minutes, PrintDock closes it as finished at 95 % or more, otherwise it asks on *Today* and in the queue: *Was finished* / *Cancelled* – order, history and filament are updated. Every running entry has *Stuck?* for the same
- **Arrange the menu:** order, hide items and choose the start page under *Settings → General → Menu* – for all devices or only this one (e.g. the phone)
- **Keep printing orders (option per printer):** when a print is finished, the next open part of an order is queued on this printer and started as soon as the plate is confirmed clear – even without auto-start. *Same order first* or *by priority and due date*; only files with a matching profile, filament and humidity
- **Start windows per printer:** automatic starts only between e.g. 07:00 and 22:00 (outside only short prints), long prints wait for cheap power – any Home Assistant entity: price below a value, export above a value or a PV-surplus switch. Manual starts always work
- **Several parts per plate:** per order item "parts per print" – 20 parts with 4 per print plans 5 prints; progress, costs, remaining time and filament reservation count accordingly
- **Post-processing (option):** steps such as remove supports → check → packed → shipped with counters per order, a summary on *Today* and the progress in the customer status link
- **Photo after the first layer (option):** camera image as soon as the first layer is down – on *Today* and as notification
- **Shopping list with orders:** remember shop and link per material/colour, *Ordered …* (counts against the shortage), *Arrived* creates the spools
- **PrintDock Station page** (*Filament → Station*): live gross/net weight, tag data (UID, format, material, colour, brand, link), the recognised spool with remaining amount – take over the weight, write the tag, tare. **Stocktake:** put spool after spool on the scale. **Weigh** on a spool now reads the weight straight from the station (manual entry still possible)
- **Emergency stop via Home Assistant:** smoke detector or temperature sensor raises an alarm → PrintDock switches off the printers' plugs and sends "Emergency stop". Test alarm without switching off
- **Several users:** admin and operator (start prints, confirm plate clear, requeue, weigh and assign spools – no settings). **Log** of who changed what under *System*
- **Same features on every platform:** new *System → Platform check* (installation, data folder, ffmpeg, restart, update, remote access, Home Assistant, inbox, backup, time zone). **Updates from PrintDock now also in Docker** (the new version is kept in the data folder, a newer image wins again). **Remote access on Windows and macOS:** Cloudflare Tunnel downloads the right program, Tailscale uses the installed Tailscale app (also an existing Tailscale on a Pi/server). `scripts/start-windows.cmd` restarts PrintDock after an update

## 0.15.0
- **Requeue failed prints with one click:** cancelled or failed prints show up on *Today* with *Requeue* (same file, same colour mapping, top of the queue) – or *Fine as is*. A print that finished but is unusable (spaghetti, came loose …) can be marked as *failed* in the history: it no longer counts as a done part of the order and its material is booked as scrap. Optional reason; *Statistics* shows failed prints per printer with their most common reasons and the scrap in grams, orders show the scrap costs
- **Filament reservation for the queue:** every open print reserves the grams from its file on the spool it will print from. Spool cards show *reserved / free*, queue entries warn *not enough filament* with a suggestion for another spool, the start dialog warns when a spool will then be short for the following prints. New **shopping list** (spools page and *Today*, printable): what is missing in stock for all open prints and orders, by material and colour
- **Humidity check before printing:** limits per material (e.g. PLA 60 %, PETG 50 %, PA 30 % and dry every 7 days). If the filament is too wet, the start dialog offers *dry first, then start automatically* (AMS 2 Pro/HT, ACE macro, dryer via Home Assistant), another printer or *print anyway*. Auto-start waits while the filament is too wet (switchable). Settings under *Printers & filament → Humidity & drying*
- **Read RFID/NFC tags with the phone** (Chrome on Android, over HTTPS): *Read tag* on the spools page – known spools open, OpenSpool tags become a new spool, unknown tags can be assigned. Writing tags with the phone was already possible. On the iPhone Apple does not allow NFC in web pages (QR labels work); original Bambu tags are encrypted, only their ID can be read
- **Remote access built in:** new page *Settings → Remote access*. Tailscale (private VPN, sign-in via link or auth key, optional HTTPS address `https://printdock.<tailnet>.ts.net`) and Cloudflare Tunnel (quick test without an account or your own address with a tunnel token) are switched on right in PrintDock – it downloads the program itself and keeps it running. Works the same as Home Assistant add-on, Docker and on a Pi. Cloudflare only with login protection
- **Login protection "only from outside":** no password at home and in the Home Assistant sidebar, password through tunnel and Tailscale. The Home Assistant sidebar (ingress) never asks for the PrintDock password any more – Home Assistant has already signed you in
- The clock at the bottom left of the sidebar is gone

## 0.14.0
- **New start page "Today"**: what needs doing (clear plates, faults, labels to print, humid filament, low spools, unassigned spools, maintenance due, overdue orders, failed starts, updates), what is printing right now with finish time, what comes next in the queue and the orders due this week
- **Automatic backup**: once a day into `/share/printdock/sicherungen` (add-on, reachable via Samba) or the data folder, keeps the last 7 (adjustable), with or without print files. List, download and "Back up now" under *System*. Restoring a backup without print files keeps the existing ones
- **Customer status link (optional per order)**: a page without login showing progress, due date, expected finish and photos of the finished parts – no costs. Create, renew or turn off the link in the order
- **Label after printing (optional)**: every finished part of an order gets a label (order, part x of y, customer, date, QR code to the status link) – printed together from "Today" or from the order
- **Home Assistant blueprints**: "Print finished" notification with a *Plate is clear* button in the notification, light on when finished, exhaust fan while printing, alert on fault/pause. As add-on one click copies them into Home Assistant, otherwise download
- Settings pages Home Assistant and Slicer now follow the same layout as the other settings

## 0.13.0
- **Electricity per print:** with a plug that measures in Home Assistant (energy meter in kWh or power in W) PrintDock records the consumption of every print – the meter of the plug's device is found automatically, or choose one under *Settings → Home Assistant*. Without metering it estimates from a power value and learns the average per printer once measurements exist
- **Costs and quotes:** every print in the history shows its costs (filament by spool price, electricity, optional machine hour rate and markup). Orders show an estimate per item from the sliced files plus the actual costs so far, and *Print estimate / quote* opens a printable page. Prices under *Settings → Printers & filament → Costs*
- **Automatic printer choice that respects the profile:** queue entries without a fixed printer go to the free printer (with auto-start) whose profile the file was sliced for **and** that has the needed filament loaded (material, similar colour, enough left) – the closest colours win. Files sliced for another profile are no longer started on the wrong printer: the start dialog greys such printers out and the start is refused with a clear message. The queue shows why an entry is still waiting
- **Photos of finished parts:** at the end of a successful print PrintDock saves a camera image – shown in the history and on the order (switchable under *Costs*)
- **Archive orders:** finished or closed orders can be archived and restored; new filter *Archive*

## 0.12.9
- Fix: **print end was missed on printers that jump straight back to "ready"** (e.g. Anycubic in LAN mode) – no "print finished" notification, no history entry, the order was not completed and no filament was booked. PrintDock now also detects the end from that jump: at 95 % progress or more (or less than 3 minutes left) as finished, otherwise as cancelled

## 0.12.8
- **Inbox folder for Bambu Studio** (and any other slicer): files saved into it are picked up within seconds – into the library, or from the subfolder `warteschlange` straight into the queue. As add-on the folder is `/share/printdock`, reachable over the network as `\\homeassistant\share\printdock` with the Samba add-on. In Bambu Studio: slice, *Export plate sliced file* (Ctrl+G), save into the folder. Paths are shown under *Settings → Slicer*
- **Bambu: "553 Could not create file" when starting a print.** If the printer does not allow writing to the root folder, PrintDock now tries its storage folders (e.g. `sdcard`, `usb`, `cache`). If that fails too, the message says what to check (SD card/USB stick inserted, free space) and lists the folders the printer offers

## 0.12.7
- **Anycubic: start prints from PrintDock (two-track).** With Rinkhals on the printer, enter the Moonraker port (usually 7125) in the *Anycubic (LAN mode)* connection: status, ACE and drying keep running over LAN mode, prints are sent and started through Moonraker – including the colour assignment at start (ACE slots, tools renumbered in the G-code)

## 0.12.6
- **Choose colours when starting from the queue – now also on Klipper and OctoPrint printers** (e.g. Snapmaker U1, Voron with several toolheads, ACE/MMU via Klipper). The start dialog suggests which tool or slot prints which filament of the slice by material and colour, and every row can be changed. If the assignment differs from the slice, PrintDock renumbers the tools in the G-code before sending it (T0 → T2, swapping works too) – including tool temperatures and Klipper `EXTRUDER=` / `TOOL=` parameters. Bambu keeps using the AMS mapping as before

## 0.12.5
- **Smart plugs via Home Assistant are reliable again:** if Home Assistant closes a connection or answers late, PrintDock now retries once and then looks at the plug state – instead of "Home Assistant not reachable" while the plug had switched anyway. Longer timeout for slow plugs (cloud, Zigbee)
- **Hide measuring points** under *Settings → Printers & filament → Humidity & drying* (✕), e.g. a printer without AMS and without dryer like the Snapmaker U1. Hidden points can be shown again with one click
- **Updates are checked every 6 hours** (was once a day). A new version is announced once – with the new notification event "PrintDock update available" (switch it on per channel under *Notifications*). If the check fails (e.g. private repository without token), *System → Updates* now says why

## 0.12.4
- **Bambu: unloading before drying is now opt-in and heats the nozzle first.** Cold filament sticks in the nozzle and can snap when it is pulled back. If filament from the unit is loaded, the drying dialog offers "Unload filament first": PrintDock heats the nozzle to the filament's upper print temperature, waits until it is hot, unloads, switches the heater off again and then starts drying ("Nozzle heating up …" → "Unloading filament …"). Without the option PrintDock asks you to unload on the printer

## 0.12.3
- PrintDock Station: a board without modules (no NFC reader, scale or humidity sensor yet) now shows up under *Settings → PrintDock Station* with its pairing code instead of in the humidity-sensor list, with a hint that modules can be connected later
- A new device asking to pair now shows a notice on every page, with its code

## 0.12.2
- **Bambu: filament is really retracted before drying now.** The unload command now matches Bambu Studio (AMS number of the unit, and on two-nozzle printers like the X2D/H2D the nozzle that holds the filament). The printer heats the nozzle itself; each nozzle with filament from that AMS is unloaded in turn. If the printer refuses to unload, PrintDock shows its reason
- PrintDock Station: the setup guide explains the Wi-Fi step in detail (http://192.168.4.1, *Configure WiFi*, address field)
- PrintDock Station: the D1 Mini with ESP8266 is supported from station firmware 0.3.0 (PN532 in I²C mode)

## 0.12.1
- **Bambu: drying with loaded filament.** Bambu refuses to dry while filament from that AMS is loaded (it sits in the AMS outlet). PrintDock now retracts it into the AMS first – the nozzle heats up briefly for this – and starts drying as soon as the slot is free ("Unloading filament …"). During a print this is not possible; PrintDock then says so straight away. Clearer reasons when the printer still refuses

## 0.12.0
- **New connection Anycubic (LAN mode)** for Kobra S1 / S1 Max, Kobra 3 and Kobra 2 Pro with the stock firmware – no Rinkhals needed. Enable LAN mode on the printer, then pick *Anycubic (LAN mode)*: status, temperatures, fans, pause/resume/cancel, light, camera, ACE Pro slots with material and colour, and **ACE drying at the push of a button**. Starting prints from PrintDock is not supported with this connection yet
- **Drying now reports back:** after *Start*, PrintDock waits for the device to confirm ("Starting …"). If the printer refuses or does not react, the reason is shown at the measuring point instead of a timer that runs without anything happening. Bambu: the drying command now matches the format of the Bambu app; LAN mode with developer mode is required for commands from PrintDock
- **Updates install by themselves again:** after downloading, PrintDock waits until Home Assistant has picked up the new version and then starts the update – no more detour through the add-on page. The update dialog shows each step and, if Home Assistant refuses, the reason
- **Settings with their own navigation** (left on large screens, a row at the top on phones), each entry with a short description. *Printers & filament* brings together printers, print start (plate check, auto-start), filament (warnings, labels, Spoolman) and humidity & drying on one page with jump links. The PrintDock Station has its own entry
- Fix: the printer view no longer jumps to the top while scrolling – live updates keep the scroll position and the page height while images reload

## 0.11.0
- **Drying at the push of a button** under *Filament → Humidity & drying*, for as many devices as possible: Bambu AMS 2 Pro and AMS HT directly (model detected from the printer), Klipper/Moonraker printers via a G-code macro (template for the ACE Pro with the Klipper ACE driver), and anything Home Assistant can control – a dry box on a smart plug or a dryer with its own integration (start/stop buttons, number entities for temperature and duration, e.g. Anycubic ACE via the Anycubic integration). PrintDock suggests temperature and time from the loaded spools, caps them at the device limit, shows the remaining time on the printer card, sends "Drying finished" and records the drying date on the spools
- **New page Filament → Humidity & drying** with every measuring point, its 48 h history and the dryer controls. *Slots* only shows a hint when something is too humid
- **Clearer menus:** the sidebar is grouped into Production, Material and Workshop; settings are grouped into PrintDock (General, System), Workshop (Printers, Filament, Humidity & drying, PrintDock Station) and Connections (Home Assistant, Slicer, Notifications)
- **PrintDock Sensor:** devices with only a humidity sensor are listed and paired under *Settings → Humidity & drying* instead of with the stations
- Appearance: new accent colour green; the status preview was removed
- Fix: the printer view no longer jumps back to the top while scrolling – live updates now only replace what changed (images and camera stay in place)

## 0.10.0
- **Humidity for every unit and dry box:** *Settings → Filament → Humidity* lists every measuring point – AMS/ACE units that measure themselves, units and printers without a measurement, plus dry boxes and storage places. Assign any Home Assistant humidity sensor (e.g. a Zigbee or Bluetooth thermometer in the box) or a PrintDock Station with a humidity sensor. A dry box covers all spools with that storage place. The humidity sensor in the printer settings has moved there automatically
- **Warnings on the printers:** a humidity badge on the printer card (e.g. "AMS lite 52 %"), coloured unit headers including external sensors, a "too humid" chip in the header and a hint on the Home Assistant card
- **PrintDock Station** is now called that in the settings, with a short description, links to the project, firmware download and wiring. Station firmware 0.2.0 supports SHT4x, SHT3x, AHT20 and HTU21D humidity sensors and also works as a sensor-only humidity meter
- The ESPHome RFID reader entry was removed from the settings – the PrintDock Station replaces it; `POST /api/rfid` keeps working for existing readers

## 0.9.1
- Writing a tag that is too small for the chosen format could hang PrintDock while it looked for a format that fits (Node 18 crashed). Fixed
- Checks run on Node 18 again (station test without the built-in WebSocket)

## 0.9.0
- **PrintDock Station:** own NFC reader + scale + display on an ESP32 (WROOM devkit or D1 Mini ESP32), firmware in the new project [printdock-station](https://github.com/Codegulasch/printdock-station). Pair it under *Settings → Filament → Stations* with the code from its display
- **One workflow for spools, RFID and QR:** put a spool on the station → PrintDock recognises it, shows it on the display and in the spool colour, books the remaining amount by weight (learns the empty spool weight from new, full spools) and assigns it to the next printer slot it is loaded into. Stations at a printer can place spools into a fixed slot right away
- **Bambu AMS:** material and colour of a spool without a Bambu chip are set on the AMS slot automatically when it is assigned (switchable)
- **Write tags** from the spool sheet: "PrintDock + OpenSpool" (link + material data, NTAG215/216), "OpenSpool" (e.g. Snapmaker U1 with community firmware), "Link only" (NTAG213) or "Anycubic ACE" (ACE Pro / Kobra S1 recognises material and colour) – at a station or with the phone (Chrome on Android)
- **Read tags:** Anycubic and OpenSpool tags of new spools are recognised and offered as a new spool with material, colour and weight filled in
- `scripts/station-sim.js` simulates a station for trying it without hardware

## 0.8.0
- **Spoolman (optional):** *Settings → Filament → Spoolman* takes over the spool inventory from Spoolman and reports usage, weighed remaining amounts and the current printer/slot back. New spools created in PrintDock can be added to Spoolman automatically. Bookings are kept and sent later if Spoolman is unreachable
- **Filament humidity:** AMS, ACE and optional Home Assistant humidity sensors (e.g. in a dry box) are monitored with warning and alarm thresholds – colour on the printer cards, tiles with a 48 h history under *Filament → Assignment*, notification "Filament too humid" with the affected spools, and a "dried" date per spool
- **Spool labels with QR code:** 62 × 29 mm (Brother QL), 50 × 30, 40 × 30, 57 × 25 mm or an A4 sheet; scanning opens the spool in PrintDock with quick actions (load, weigh, dried, label)
- **RFID/NFC:** write a spool's link to an NFC sticker from the phone (Chrome on Android), or use an ESPHome reader (PN532/RC522) at the printer: tag on the reader → PrintDock puts the spool into the slot; unknown tags are assigned once. API: `POST /api/rfid`

## 0.7.8
- **Camera image in notifications** can be switched per channel right in the list. Home Assistant notifications now carry the snapshot from the moment of the event (as an add-on stored under a random name in `/local`, deleted after 2 days), also in the Home Assistant sidebar notifications
- **Settings → General** rebuilt: appearance with segmented controls, colour swatches and a live preview of the status lights; features as a grouped list with switches
- **Settings → Notifications** as a compact list with status, image and on/off switches

## 0.7.7
- **Updates from within PrintDock:** *Settings → System → Updates* checks GitHub for a newer version (also automatically once a day) and installs it with one click – as a Home Assistant add-on Home Assistant rebuilds the add-on, on a PC/Raspberry Pi PrintDock replaces its files and restarts. For a private repository enter a read-only GitHub token. The add-on now asks for supervisor "manager" rights and access to the add-on folder for this
- **Leaner interface:** everything is sized relative to one base size; new setting *Size* (compact / standard / large), standard is noticeably smaller than before. Printer settings as a compact list, smaller feature tiles and printer cards
- **Dashboard cards:** new option `height` (px) for equal card heights – longer content scrolls inside the card. In the sections view the cards can be resized freely and fill their cell. Wide cards show two columns, narrow cards get more compact

## 0.7.6
- **Notifications via Home Assistant:** new channel "Home Assistant (Companion app)" – to the phone app (with camera image via Home Assistant, also on the go; tapping opens PrintDock) or as a notification in the Home Assistant sidebar. No setup needed as an add-on
- **Filament assignment when starting a print:** the start dialog shows each filament of the slice with its colour and preselects the best matching slot (material and colour). On Bambu printers it can be changed and is sent to the printer as AMS mapping; spool booking follows the choice

## 0.7.5
- After an update the browser or the Home Assistant app could keep using the old interface (old settings layout, no camera fallback). PrintDock now loads its scripts with the version number, lets the browser revalidate every file and reloads the page by itself when the server is newer
- Slicer: the "Device" tab in OrcaSlicer/Snapmaker Orca showed `{"error":"Nicht gefunden"}` – it now opens PrintDock
- Slicer uploads appear in Files and Queue immediately (live update)

## 0.7.4
- Cameras in PrintDock: if the live stream does not get through (e.g. via the Home Assistant sidebar/ingress), PrintDock switches to still images automatically (about one per second)
- Dashboard card: camera button to show/hide the camera, hidden by default; remembered per card and browser (`camera_open: true` to start with the camera shown)
- Add-on: PrintDock now shows the real address of the Home Assistant machine (e.g. `http://192.168.x.x:3080`) instead of the internal container address – for slicers, downloads and the phone
- Slicer upload: besides OctoPrint, PrintDock now also answers like Klipper/Moonraker (`/server/files/upload`), clearer setup page with address selection
- Settings reorganised: *General* (language, look, build plate, features) and new *System* (backup, access, API key, version, setup wizard, demo data); shorter Home Assistant page with advanced MQTT options folded away
- Files: the "Open in …" menu is no longer cut off

## 0.7.3
- **Important fix for the add-on:** the Home Assistant base image (s6-overlay) started PrintDock with an empty environment. PrintDock then stored its data inside the container instead of `/data` – so printers and settings were lost on every update – and did not recognise that it was running as an add-on (no automatic connection, no automatic card setup). From this version on, data lives in `/data`, survives updates and is part of Home Assistant backups. Data entered with an older add-on version cannot be recovered
- **Backup and restore:** *Settings → General → Backup* downloads one file with everything (settings, printers, queue, orders, spools, maintenance, history, print files). Restore it there or right in the setup wizard of a new installation – PrintDock restarts by itself (add-on, Docker, systemd)
- Home Assistant settings in the add-on: no connection or broker fields any more (automatic), installation hints hidden
- Docker image and systemd service restart PrintDock automatically after a restore

## 0.7.2
- Fix: the "new spool detected" prompt came back after adding the spool (Snapmaker U1). The U1's article number (SKU) and empty chip IDs were treated as RFID, so spools without a chip were moved between slots. Only real chip IDs count now, IDs reported by several slots at once are ignored – for all printer types. Existing data is repaired automatically
- Smart plugs: choose the Home Assistant entity from a list (grouped by area, with current state) under *Settings → Home Assistant* and in the printer dialog; "Enter another entity" for anything not listed

## 0.7.1
- Dashboard cards: if the `www` folder did not exist yet, Home Assistant only serves it after a restart. PrintDock now detects this, offers a "Restart Home Assistant" button and confirms once the cards are available
- Card setup status visible under *Settings → Home Assistant* (set up, restart needed, YAML mode with ready-to-paste lines, error)
- Works with both `/homeassistant` and `/config` mounts

## 0.7.0
- **PrintDock cards for Home Assistant dashboards** (`custom:printdock-card`, `custom:printdock-overview-card`)
  - Printer card: status light, job with progress and layers, camera, temperatures, fans, filament slots, light, speed, pause/resume/stop, "plate is clear", power on/off
  - Overview card: status counts, all printers, queue, orders, low spools and due maintenance – sections selectable, list length adjustable
  - Visual editor, German and English, follows the Home Assistant theme
- Installed automatically with the add-on; otherwise one click under *Settings → Home Assistant* or via HACS (Dashboard repository)
- New MQTT sensor "PrintDock overview" with all data for the overview card

## 0.6.2
- Light on Klipper printers detected automatically (LED/output_pin, Moonraker power device or LIGHT_ON/OFF macros)
- ffmpeg found automatically on Windows (winget, Chocolatey) and macOS (Homebrew); hint at startup if missing
- Diagnostics include platform, ffmpeg and detected light/filament/fans

## 0.6.1
- Snapmaker U1: filament per toolhead (material, colour, vendor, RFID) from `print_task_config`
- Anycubic ACE (Rinkhals `filament_hub`, Happy Hare `mmu`, ACE Klipper fork): slots with material and colour
- All fans (part, generic, heater, controller, temperature fans)
- Printer-reported filament is shown even without filament management; unassigned slots show the printer's data
- Spools from storage are assigned automatically by material and colour; swaps on the printer are detected
- New spools: prompt to add them from the printer's data (or ignore)
- Clickable badges: Bambu HMS messages with description, wiki link and "add as maintenance"
- Diagnostics download per printer

## 0.6.0
- Renamed to **PrintDock**
- German and English interface, notifications and Home Assistant entities
- Setup wizard: language, appearance, features, access
- Every feature can be switched on/off (filament, queue, orders, maintenance, …)
- Clear printer status lights: green idle, blue running, yellow waiting (flashing), red fault (flashing)
- Selectable accent colour
- Mandatory "build plate is clear" confirmation before starting from queue or orders
- Statistics: prints, success rate, print hours, material, cost, printer comparison
- Optional login protection for remote access (Cloudflare Tunnel, Tailscale)
- Multi-arch images: amd64, aarch64, armv7

## 0.5.0
- Home Assistant: power switching via smart plugs, MQTT discovery, add-on with ingress
- Demo data, redesigned printer cards
