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

The customer-facing shop of Hair Innovate, the Human Hair Centre Kenya. It lets a visitor browse the live catalogue by texture and category, search by name or SKU, pick an exact option, build a bag and check out for pickup or delivery. They can then follow the order with private tracking, request a service and check its progress. Success means a shopper reaches the exact option they wanted, with a correct price and availability, and finishes without having to message the showroom to work out what to buy.

## Positioning

One storefront backed by the same stock and order records the branches use, so price, availability and the selected option stay consistent from shelf to bag to checkout to tracking. It is paired with real showrooms where customers can see the hair in person.

## Operating Context

- Pilot phase. Every product, price and stock count is synthetic. Checkout uses an isolated test payment adapter only, and no real money, dispatch or message is involved.
- Prices are in Kenyan shillings, shown as `KSh`.
- Real showrooms: Nairobi (Jubilee Building, first floor, Moktar Daddah Street, opposite Family Bank Towers) and Mombasa (SBS Mall, basement, Marikiti). The contact page links to the real phone number, WhatsApp and social profiles, with a warning never to send test orders or personal data there.
- The catalogue, textures (currently Wave, Straight, Curly, Yaki) and media come from the API. Staff edit them in the ERP. Pages must cope with products that have no image.

## Capabilities and Constraints

- Capabilities: texture filter and search, product option selection with shareable option links, bag with quantity limits, pickup or delivery checkout, test payment, private order tracking, service requests and status, a test customer account, and a trade checkout.
- Do not invent sales, discounts, promotions, ratings, reviews, testimonials, delivery promises, payment providers or stock claims. Delivery zones and fees, returns and payment terms are not yet approved.
- Pilot notices and disclosures stay visible wherever details are entered or test actions are taken.
- Images are never tagged individually: the user asked to remove the visible “Illustrative image” tag. There is no per-image badge, caption or placeholder. Instead, each image that is not a photograph of the actual product says so in its alt text, and one short footer sentence states that photos show illustrative models and styles, not stock items, staff or showrooms. A genuine product photo, when staff supply one, always takes precedence.
- A product with no media of its own shows a generated illustrative photo rather than a “No photo yet” placeholder; the user asked for this directly in the delivery session (“you can generate a nice photo, dont say no phot yet”). Choosing a neutral subject, four bundles in different textures side by side, was a delivery decision so the photo never implies one particular texture.
- Stored sample media paths `/illustrations/{wave,straight,curly,yaki}.svg` are part of the synthetic data. The storefront may substitute illustrative images for them, but must not require changes to the database or the shared validation.
- The release smoke checks and the monitoring baseline depend on the markers `studio-home`, `product-grid` and `catalogue-warning`, the shop heading “The catalogue” and the icon path `/illustrations/atelier-mark.svg`.

## Brand Commitments

- Name: Hair Innovate, the Human Hair Centre. Social profile links differ by network; the contact page holds the exact ones. The client's own logo, a gold script with a woman's silhouette on charcoal, has not been supplied as an asset. The storefront uses an original Hair Innovate mark, never another retailer's.
- The user asked for an original, non-replica look on the reference shopping structure, and delegated the colour choice. The palette is crisp white, deep ink navy for navigation, wordmark and footer, and a raspberry accent (`#AA174E` with white type) for key actions and selected states; the blue-led photography carries the large colour fields. There is no yellow or gold, no beige, peach, cream or brown blocks, and no rainbow of accents. The site must remain an original identity; optica.africa is a structural reference only. Its logo, code, assets, palette, offers and promotions must never be copied.
- Voice: plain, warm and practical English. Describe the hair and the next step; avoid hype.

## Evidence on Hand

- Catalogue: 4 synthetic sample products (one per texture) and 8 “Synthetic commerce item” test products with no media.
- Imagery: original, AI-generated, photo-style campaign, texture, section and catalogue images supplied by the coordinator, plus one generated bundle photo for unpictured products. They are illustrative, which the alt text and the footer state without tagging each image. There are no real product photographs, customer photos, testimonials, press or sales figures, and none may be fabricated.

## Product Principles

1. The exact option is sacred: texture, length, SKU and price must survive every step from discovery to tracking.
2. Be honest about the pilot: synthetic data and test payments are always labelled, and image alt text never passes an illustration off as a product photo.
3. Phone first: build for a thumb in an in-app browser before a desktop window.
4. The real showroom is the trust anchor: link to it, never impersonate it.

## Accessibility & Inclusion

WCAG 2.2 AA. The full flow must work by keyboard with a visible focus indicator, with no horizontal page scroll down to 320 px, respecting reduced-motion preferences, and with zero axe violations on tested journeys, which are run on both desktop and mobile Chromium. Layouts are reviewed at 320, 390, 570, 768, 1024, 1366 and 1440 px; 570 px is an extra review width for narrow in-app previews, not a measured visitor width.
