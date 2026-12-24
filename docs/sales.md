# Sales (Etsy and more channels)

**Sales** collects orders from your sales channels in one inbox and turns them into PrintDock jobs:

**Order comes in → listing is mapped → job is created (optionally queued right away) → printed → ship with tracking number → reported back to the channel**

Switch it on under *Settings → General → Features → Sales*. It includes invoices, customers, stock, rules and DHL labels. Each channel can then be switched on and off under *Settings → Sales → Channels*. Etsy comes first; eBay, Shopify and WooCommerce will follow.

## Connect Etsy

You need your own free Etsy app – just for your shop.

1. Sign in at [etsy.com/developers](https://www.etsy.com/developers/your-apps) with your shop account → *Create a New App*. Name e.g. "PrintDock", purpose "only for my own shop".
2. Under *Your Apps*, copy the **keystring** and the **shared secret** into PrintDock under *Settings → Sales → Channels → Etsy*.
3. Add the **redirect address** (shown in PrintDock below the field) as *Callback URL* in Etsy – character for character.
4. *Save*, then *Connect with Etsy* and click *Allow Access* on Etsy.

PrintDock signs in with OAuth 2.0 + PKCE; it never sees your Etsy password. The access token lasts one hour, the refresh token 90 days – PrintDock renews both with every fetch. If PrintDock is off for more than 90 days, just reconnect.

**If the browser doesn't return to PrintDock after approval** (e.g. Etsy doesn't accept the address or PrintDock is only reachable at home): the address bar still contains a long link with `code=…&state=…`. Copy it in full and use *Paste address …* in PrintDock. You can then enter any fixed address as redirect address, e.g. your Cloudflare address.

> Home Assistant add-on: through the Home Assistant UI (ingress) the address keeps changing. Enter a fixed redirect address (direct port or remote access) or use *Paste address …*.

## Items

*Business → Items* lists everything you sell – **one list for every channel**. An item has name, price, weight, shipping box, pictures and texts and one or more **variants** (e.g. colours). For each variant you set **what gets printed**:

- a **part**, a **file** or a **personalised model**
- **Pieces per item**: e.g. a set of 4 coasters = 4 pieces
- **Per plate**: how many pieces fit into one print
- **Sets** with different parts: *Another part (set)*

**Stock** counts finished pieces per variant. *Reprint* creates a stock job with all parts of the variant; every finished piece raises the stock.

**Offer in the portal shop** (print portal 1.8+): a switch on the item. PrintDock pushes texts, pictures, variants and stock to the portal and keeps them current. When first connected to a 1.8 portal, PrintDock takes over the existing shop items once – from then on you only maintain them here.

**Link Etsy listings:** listings show up with their first order under *Not linked yet*. *Link* connects them to an item variant, *New item from this* creates the item right away. Etsy listings are matched by **SKU**, without SKU by listing + variation. Tip: give every variation a SKU on Etsy. PrintDock can report your stock to Etsy.

Older mappings (Etsy listing → part) became items automatically with the update to 0.32; the stock of a part that belonged to just one listing now belongs to the variant.

As soon as all listings of an open order are linked, PrintDock creates the job by itself (can be switched off per channel). Personalisation, buyer message and gift note go into the job notes; *ship by* becomes the due date.

## Print portal channels

With a print portal attached (*Websites → Connection*), two more channels run without credentials of their own:

- **Portal shop** (portal 1.8+): paid shop orders. If the variant is in stock it ships from there and is booked out – otherwise a job is created. Pick-ups are reported to the portal as "picked up".
- **Print portal** (print on demand): jobs as soon as the customer has accepted the quote. *Create job* takes over the uploaded files. Amount = quote + shipping.

Like Etsy orders, both get invoice, delivery note, customer card and shipping with tracking number (the tracking number goes to the portal, which mails the customer). Print-on-demand requests have no delivery address – for a DHL label, enter it once on the customer card and the label takes it from there.

## Orders

| Status | Meaning |
|---|---|
| New | Everything mapped, but no job yet (automatic jobs are off) |
| Map | At least one listing isn't linked to an item yet (or the variant doesn't say what gets printed) |
| In production | Job is running |
| Ready to ship | Job printed – or *From stock* chosen |
| Shipped | Shipped (in PrintDock or directly on Etsy) |
| Cancelled | Cancelled on Etsy |

*Ship* asks for carrier and tracking number and reports both to Etsy – the buyer then gets Etsy's shipping email. Without *Report to Etsy* the order is only marked in PrintDock. After shipping, the finished job is archived.

Orders you ship directly on Etsy, or that get cancelled there, are synced on the next fetch.

## Invoices (GoBD)

Under *Business → Invoices*. Fill in *Settings → Sales → Company & documents* once first (name, address, tax number or VAT ID, bank if you like). Tick small business under § 19 UStG if that applies.

- **Draft → finalise:** a draft has no number and can be changed or deleted freely. *Finalise* assigns the next sequential number (format configurable, e.g. `RE-{JJJJ}-{NNNN}`), creates the PDF and adds the document to the journal.
- **Immutable:** finalised invoices can't be changed or deleted in PrintDock. Corrections only via **cancel** (cancellation invoice with its own number and reference) and, if needed, a new invoice.
- **Hash chain:** each document is one line in `belege/journal.jsonl`, with SHA-256 over its content, the previous document and the PDF/XML file. *Check* reports changed documents, changed or missing files and gaps in numbering.
- **E-invoice:** every PDF is a PDF/A-3 with an embedded e-invoice (Factur-X/ZUGFeRD, profile EN 16931). For business customers (company or VAT ID set), or for everyone if you like, there's also an XRechnung file – this needs email addresses for you and the customer.
- **Automation:** invoices manually, as a draft when the order comes in, or **finalised automatically when shipping**. If the order total differs from the items (e.g. tax collected by the marketplace), it stays a draft with a note.
- **Export for your tax advisor:** document package (ZIP with all PDFs, XML, sales ledger, journal, check report, DATEV), DATEV posting batch (EXTF 700, SKR 03/04, configurable accounts), sales ledger as CSV and a template for the **process documentation** (Verfahrensdokumentation).

> PrintDock provides the technical basis (immutability, traceability, retention); responsibility for GoBD compliance stays with the business owner. Have settings, accounts and the process documentation checked by your tax advisor once. Special cases such as OSS, reverse charge or VAT collected by the marketplace are not handled automatically.

## Delivery notes and customers

- *Delivery note* in every order: PDF with its own number (`LS-{JJJJ}-{NNNN}`), items, personalisation and tick boxes.
- *Business → Customers*: created automatically from orders (same email or name + postcode) with customer number, orders, revenue and invoices. Add company and VAT ID – they appear on the next invoice.

## Stock and Etsy quantities

- *Business → Stock*: finished parts with minimum stock. *From stock* on an order deducts the parts (*Print after all* puts them back), *Reprint* creates a stock job and credits every finished piece.
- **Report stock to Etsy** (per listing in the mapping): *report stock* (as many sets as can be built from stock) or *print on demand* (always a fixed quantity). PrintDock reads the listing's inventory, changes only the quantity of the matching variation and writes it back. Needs Etsy's listings permission – reconnect once if you connected before 0.27.

## Rules

*Settings → Sales → Rules* run for every new order from top to bottom. Conditions: channel, item/SKU contains, country (e.g. `DE` or `!DE`), amount from/to, message or personalisation, gift. Actions: tag, hold (no job until *Continue*), take from stock if available, job priority, queue right away yes/no.

## DHL shipping labels

Under *Settings → Sales → Company & documents → DHL*. You need an API key from the [DHL Developer Portal](https://developer.dhl.com) (app with the "Parcel DE Shipping" API) and, for real labels, your DHL business customer portal login (user, password, 10-digit EKP, participation usually `01`).

- **Sandbox** to try it out: only the API key is needed; PrintDock uses DHL's test credentials. Sandbox labels are not valid.
- In an order, *DHL label*: choose the weight, PrintDock creates the label (domestic DHL Paket or Kleinpaket, EU countries DHL Paket International) and opens the PDF. The tracking number is filled in when shipping. Labels not yet handed over can be cancelled.
- Countries outside the EU need customs data – use the DHL portal for those.

## Shipping boxes (laser)

Under *Business → Shipping boxes*. Cut corrugated boxes with your laser – made for the Snapmaker Ray (600 × 400 mm) with LightBurn, but any laser that reads SVG or DXF works.

- **Create a box:** pick the style – *mailer box with lid (FEFCO 0427)*, no glue, or *folding carton (FEFCO 0201)* with glue tab –, enter the inside size and material. The preview shows the blank right away, plus outside size, blank size, whether it fits the laser, box weight and the matching shipping format.
- **LightBurn project (.lbrn2):** layers are ready: C00 black = engrave (fill), C01 blue = crease, C02 red = cut – with the laser settings from the material and in the right order (engrave, crease, cut last). SVG and DXF with the same colours are available too.
- **Material:** thickness, grammage (for the weight), kerf (compensated) and creases – *perforation* (cut, bridge, cut) for thick corrugated or *scored* (continuous line at low power). The bundled values are starting points for a 20 W diode laser – tune them once with a material test.
- **Sheet:** *Sheet (n)* puts as many identical boxes as fit on one cardboard sheet (size under *Laser and shipping*).
- **Shipping format:** PrintDock checks outside size and weight against your formats (preset DHL Kleinpaket 35.3 × 25 × 8 cm up to 1 kg and DHL Paket) and, if a box is slightly too tall, suggests the inside height that still fits a Kleinpaket. Limits are editable.
- **Linked to sales:** on the item (*Business → Items*) each item gets its box and optionally a weight (otherwise PrintDock uses the filament weight from the print file). The order then shows the box (changeable), the shipping weight (goods + box + padding) and the engraving. The DHL label takes over the weight and – if it fits – Kleinpaket.
- **Personal engraving:** template e.g. `Danke, {vorname}!` (more placeholders: `{name}`, `{nummer}`, `{shop}`, `{datum}`, `|` for a new line). The text goes on the lid or the front and can be changed per order.
- **Laser boxes for orders:** select orders, PrintDock lays out their boxes on sheets – each with its own engraving – and remembers which ones are done.

Note: the blanks are calculated parametrically and not yet tried on every kind of cardboard. Laser a test box before the first batch. When opening the .lbrn2 file, check that the engraving is not mirrored; if it is, use the SVG file.

## Not in yet

- More channels (eBay, Shopify, WooCommerce) – coming as separate modules
- Sending invoices by email
- Labels for other carriers (DPD, GLS, Hermes)
