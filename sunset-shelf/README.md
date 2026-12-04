# Sunset Shelf

A local website for recipes, book reviews, and journal posts. It needs Python 3.10 or later and uses the Python standard library.

## Run locally

From the app folder, run:

```powershell
python server.py set-password
python server.py
```

Open [Sunset Shelf](http://127.0.0.1:8000). Sign in at [the Studio address](http://127.0.0.1:8000/owner-studio) using the password you just set. The Studio button appears after sign-in. The password command also replaces an existing password and signs out current sessions.

For a separate preview database with two sample recipes and a fictional book review:

```powershell
python server.py set-password --db data/demo.sqlite3 --demo
python server.py --db data/demo.sqlite3 --port 8001
```

Open [the demo](http://127.0.0.1:8001). Use [the demo Studio address](http://127.0.0.1:8001/owner-studio) to edit it. Demo entries are added only when initializing a new database.

## Manage content

- **Save privately** keeps a new recipe, review, or blog post in Studio. Use **Preview** to check the saved entry, then **Publish** to make it visible to readers.
- **Make private** takes a published entry and its photos off the public pages. Saving edits to an already published entry updates the public page.
- Each entry supports JPEG, PNG, and WebP uploads of up to 5 MB per file. A book review can include one cover. Recipes and posts can include up to six photos.
- Enter a recipe's base serving count and list each ingredient with its category, amount, unit, and any preparation note. Leave amounts blank for ingredients added to taste. Readers can change the serving count to scale amounts.
- The ingredient category suggestions come from the app's starter list and categories already used in Studio. The **Recipe planner** starts with all recipes. Time and equipment narrow the matches when entered. Selecting ingredients shows what you can make and which recipes are one or two ingredients away. Entering a serving count scales ingredient amounts. Leave it blank to use each recipe's original servings.
- In **Search & filters**, choose **Add filter** to add criteria one at a time. Book review filters include category, series, author, and rating.

Entries, photos, and the owner password hash are stored in the SQLite database under `data/`. Shut down the local server before copying that file for a backup. The app binds to loopback. Before hosting it for readers, choose the recipient’s sign-in method and use an HTTPS deployment with durable storage.

The browser components are bundled locally in `web/vendor/`. To rebuild them after changing `ui/components.js` or upgrading Web Awesome, run `npm ci` and `npm run build:ui`.

## Demo photography

The built-in image generator produced the source for `web/assets/hero.jpg`, `tomato-pasta.jpg`, `lemon-pancakes.jpg`, and `book.jpg` in the same folder. The source prompt was:

> Editorial photography contact sheet, 4 quadrants of exactly equal size, edge-to-edge without gaps or separators, four DISTINCT independent landscape compositions, no text. Top left: cozy golden-hour overhead dining still life of a bowl of blistered cherry tomato and basil rigatoni and an open book on cream linen, afternoon light and peaches, inviting hero photography. Top right: close-up overhead blistered cherry tomato rigatoni with green basil on a blush ceramic plate and pale table. Bottom left: lemon ricotta pancakes and blueberries, dappled sun, warm peach backdrop. Bottom right: hardback novel with a muted rose cover and simple abstract hills, leaning on a stack of books on warm pink linen beside a little vase, no text. Real food and decor editorial photography, warm cream, orange and warm rose palette, realistic textures.
