# Product

<!-- impeccable:product-schema 1 -->

Confirmed for the storefront redesign on 2026-12-16 by the delivery coordinator on the user's behalf.

## Platform

web

## Users

- Kenyan shoppers of human hair products (wigs, bundles and weaves, frontals and closures, hair accessories). The client is present on Instagram, TikTok, Facebook, X and WhatsApp, so visitors may arrive on a phone, sometimes inside an in-app browser, as well as on a desktop. No traffic analytics are available. Shoppers want to find a texture they like, check the price and what is available, choose an exact option and either pick it up or have it delivered.
- Customers of the service desk (fittings, wig maintenance, custom units), who submit a request and later check its status with a private reference.
- Approved trade (wholesale) buyers, who check out with agreed terms.

## Product Purpose

The customer-facing shop of Hair Innovate, the Human Hair Centre Kenya. It lets a visitor browse the live catalogue by texture and category, search by name or SKU, pick an exact option, build a cart and check out for pickup or delivery. They can then follow the order with private tracking, request a service and check its progress. Success means a shopper reaches the exact option they wanted, with a correct price and availability, and finishes without having to message the showroom to work out what to buy.

## Positioning

One storefront backed by the same stock and order records the branches use, so price, availability and the selected option stay consistent from shelf to cart to checkout to tracking. It is paired with real showrooms where customers can see the hair in person.

## Operating Context

- Pilot phase, in one of two local modes. **Training** (`hair_local`): every product, price and stock count is synthetic. **Dated catalogue preview** (`hair_merchant`, review only): the merchant's reviewed catalogue, prices, photos and counts as of one stock-count date, never live stock. In both, checkout uses an isolated test payment adapter only, and no real money, dispatch or message is involved.
- Prices are in Kenyan shillings, shown as `KSh`.
- Real showrooms: Nairobi (Jubilee Building, first floor, Moktar Daddah Street, opposite Family Bank Towers) and Mombasa (SBS Mall, basement, Marikiti). The contact page links to the real phone number, WhatsApp and social profiles, with a warning never to send test orders or personal data there.
- The catalogue, textures (currently Wave, Straight, Curly, Yaki) and media come from the API. Staff edit them in the ERP. Pages must cope with products that have no image.
- In the dated preview, a notice dates every page, product counts read "counted <date>", and nothing claims live stock, current availability or a texture the catalogue does not carry. Its product photos are the merchant's own; the footer instead says product pictures include photographs and style illustrations. A non-hair item without a photo shows a neutral frame, never a hair image.

## Capabilities and Constraints

- Capabilities: texture filter and search, product option selection with shareable option links, a cart with quantity limits, pickup or delivery checkout, test payment, private order tracking, service requests and status, a test customer account, and a trade checkout.
- Do not invent sales, discounts, promotions, ratings, reviews, testimonials, delivery promises, payment providers or stock claims. Delivery zones and fees, returns and payment terms are not yet approved.
- Pilot notices and disclosures stay visible wherever details are entered or test actions are taken.
- Customer wording is “Cart” and “Add to cart”, the user’s choice over “bag”. Internal routes, cookies and identifiers keep their `bag` names.
- Checkout is one page with clearly grouped steps, the user’s choice: contact details, pickup or delivery, then review and confirm. One running summary sits beside them on desktop and before the confirmation on a phone. It shows the server’s items subtotal, the fee for the selected method and the order total, and links back to edit the cart.
- After the opening and the four-product shelf, the home page guides a choice rather than repeating products: wig or bundles (what to check for each, linking only to categories that exist), a length guide built from in-stock options with the typical straight-hair fall, the hair services, and a showroom visit. The unfiltered shelf takes in-stock leads from different ranges; a texture shelf keeps the catalogue order.
- Options display shortest length first, and a product opened without an explicit choice starts on the lowest-priced available option, matching the card’s “From” price. Exact SKU and shared option links always win. The API and ERP order is unchanged.
- Services is a guide first. Checking a handed-over job comes first, then three needs: fit or adjust, refresh, and custom wig. Each need opens only an offered service named for it, or a general assessment; an unmatched need is not shown. The need, the selected service and the guidance stay in step. A request is never a booking, and its REQ reference is not a JOB number.
- Images are never tagged individually: the user asked to remove the visible “Illustrative image” tag. There is no per-image badge, caption or placeholder. Instead, each image that is not a photograph of the actual product says so in its alt text, and one short footer sentence states that photos show illustrative models and styles, not stock items, staff or showrooms. A genuine product photo, when staff supply one, always takes precedence.
- A product with no media of its own shows a generated illustrative photo rather than a “No photo yet” placeholder; the user asked for this directly in the delivery session (“you can generate a nice photo, dont say no phot yet”). Choosing a neutral subject, four bundles in different textures side by side, was a delivery decision so the photo never implies one particular texture.
- Stored sample media paths `/illustrations/{wave,straight,curly,yaki}.svg` are part of the synthetic data. The storefront may substitute illustrative images for them, but must not require changes to the database or the shared validation.
- The release smoke checks and the monitoring baseline depend on the markers `studio-home`, `product-grid` and `catalogue-warning` and the shop heading “The catalogue”. The release smoke probe also fetches the brand mark, the favicon and two photos, so the release image must include `public/brand` and `public/photos`.

## Brand Commitments

- Name: Hair Innovate, the Human Hair Centre. Social profile links differ by network; the contact page holds the exact ones.
- Logo: the client supplied their mark as vector artwork, kept out of the repository. It is a black profile silhouette with long hair over periwinkle “Hair Innovate” lettering outlined in black. The site uses website derivatives traced exactly from that vector (`public/brand`), never a redrawing. The header pairs the mark with the text name, which keeps the name legible and accessible. The footer shows the mark larger on a white tile, so the black silhouette stays visible on navy. The favicon uses the silhouette alone on a white tile, because the lettering cannot be read at tab size. Never recolour, stretch, crop into the lettering or add marks. The periwinkle belongs to the mark only, not to the site palette. The “Human Hair Centre” line, phone number and social links printed below the mark on the source sheet are separate content, not part of the mark.
- The user asked for an original, non-replica look on the reference shopping structure, and delegated the colour choice. The palette is crisp white, deep ink navy for navigation, wordmark and footer, and a raspberry accent (`#AA174E` with white type) for key actions and selected states; the blue-led photography carries the large colour fields. There is no yellow or gold, no beige, peach, cream or brown blocks, and no rainbow of accents. The site must remain an original identity; optica.africa is a structural reference only. Its logo, code, assets, palette, offers and promotions must never be copied.
- Voice: plain, warm and practical English. Describe the hair and the next step; avoid hype.

## Evidence on Hand

- Catalogue: 4 synthetic sample products (one per texture) and 8 “Synthetic commerce item” test products with no media.
- Imagery: original, AI-generated, photo-style campaign, texture, section and catalogue images supplied by the coordinator, plus one generated bundle photo for unpictured products and two style examples for the wig-or-bundles guide (a complete lace-front wig and two separate wefts; not a specific product or pack size). They are illustrative, which the alt text and the footer state without tagging each image. There are no real product photographs, customer photos, testimonials, press or sales figures, and none may be fabricated.

## Product Principles

1. The exact option is sacred: texture, length, SKU and price must survive every step from discovery to tracking.
2. Be honest about the pilot: synthetic data and test payments are always labelled, and image alt text never passes an illustration off as a product photo.
3. Phone first: build for a thumb in an in-app browser before a desktop window.
4. The real showroom is the trust anchor: link to it, never impersonate it.

## Accessibility & Inclusion

WCAG 2.2 AA. The full flow must work by keyboard with a visible focus indicator, with no horizontal page scroll down to 320 px, respecting reduced-motion preferences, and with zero axe violations on tested journeys, which are run on both desktop and mobile Chromium. Layouts are reviewed at 320, 390, 570, 768, 1024, 1366 and 1440 px; 570 px is an extra review width for narrow in-app previews, not a measured visitor width.
