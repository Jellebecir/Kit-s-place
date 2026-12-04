"use strict";

const main = document.querySelector("main");
const themeButton = document.querySelector("#theme");
const studioLink = document.querySelector(".studio-link");
const studioPath = "/owner-studio";
const collections = {
  recipe: { route: "/recipes", label: "Recipes", singular: "Recipe" },
  book: { route: "/reviews", label: "Book reviews", singular: "Book review" },
  blog: { route: "/journal", label: "Journal", singular: "Blog post" },
};
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

function currentTheme() {
  try {
    return localStorage.getItem("shelf-theme");
  } catch {
    return null;
  }
}

function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.classList.toggle("wa-dark", dark);
  themeButton.textContent = dark ? "☀" : "☾";
  themeButton.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
}

setTheme((currentTheme() || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark");
themeButton.addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  setTheme(dark);
  try {
    localStorage.setItem("shelf-theme", dark ? "dark" : "light");
  } catch {
    // The theme still works when storage is disabled.
  }
});

async function api(path, method = "GET", data) {
  const response = await fetch(path, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

const entryURL = (entry) => collections[entry.kind].route + "/" + encodeURIComponent(entry.id);
const ownerURL = (entry) => "/api/owner/entries/" + encodeURIComponent(entry.id);
const starText = (stars) => stars ? "★".repeat(stars) + "☆".repeat(5 - stars) : "";

function heading(title, description = "") {
  return `<div class="page-heading"><h1>${escapeHTML(title)}</h1>${description ? `<p>${escapeHTML(description)}</p>` : ""}</div>`;
}

function entryMeta(entry) {
  const values = [entry.category, entry.minutes ? entry.minutes + " min" : null, entry.author].filter(Boolean);
  return values.length ? `<p class="meta">${values.map((value, index) =>
    `<span${index === 0 && entry.category ? ' class="tag"' : ""}>${escapeHTML(value)}</span>`).join("<span aria-hidden='true'>·</span>")}</p>` : "";
}

function starsMarkup(stars) {
  return stars ? `<p class="stars" role="img" aria-label="${stars} out of 5 stars">${starText(stars)}</p>` : "";
}

function card(entry) {
  const photo = entry.photos[0];
  return `<a class="card" href="${entryURL(entry)}" data-nav>
    ${photo ? `<img class="card-media" loading="lazy" src="${escapeHTML(photo.url)}" alt="${escapeHTML(photo.alt)}">` :
      '<span class="card-media placeholder" aria-hidden="true"></span>'}
    <div class="card-body">
      ${entryMeta(entry)}
      <h3>${escapeHTML(entry.title)}</h3>
      ${starsMarkup(entry.stars)}
      ${entry.content ? `<p class="card-summary">${escapeHTML(entry.content.slice(0, 170))}${entry.content.length > 170 ? "…" : ""}</p>` : ""}
    </div>
  </a>`;
}

function grid(entries, empty) {
  return entries.length ? `<div class="grid">${entries.map(card).join("")}</div>` : `<p class="empty">${escapeHTML(empty)}</p>`;
}

function home(entries) {
  main.innerHTML = `<section class="hero">
    <div class="hero-copy">
      <h1>From the kitchen<br> <em>&amp; the bookshelf.</em></h1>
      <p>Recipes worth making again, books worth talking about, and a journal for everything in between.</p>
      <a class="button" href="/recipes" data-nav>Explore recipes</a>
    </div>
    <img class="hero-image" src="/assets/hero.jpg" alt="Pasta and an open book on a sunlit table" fetchpriority="high">
  </section>
  <section aria-labelledby="latest"><div class="section-heading"><h2 id="latest">Latest additions</h2></div>
    ${grid(entries.slice(0, 6), "Published recipes, book reviews, and journal posts will appear here.")}
  </section>`;
}

function collection(kind, entries) {
  if (kind === "recipe") return recipesPage(entries);
  const { label } = collections[kind];
  main.innerHTML = heading(label) + '<div class="collection-results"></div>';
  const series = filterChoices(entries.map((entry) => entry.series));
  if (entries.some((entry) => !entry.series)) series.unshift({ value: "", label: "No series" });
  const ratings = [5, 4, 3, 2, 1].map((stars) => ({
    value: String(stars), label: `${stars} ${stars === 1 ? "star" : "stars"}`,
  }));
  textFilters(main.querySelector(".collection-results"), entries, {
    placeholder: kind === "book" ? "Book title, author, series…" : "Post title or content…",
    fields: (entry) => [entry.title, entry.author, entry.series, entry.category, entry.content],
    filters: kind === "book" ? {
      category: filterBy("Category", filterChoices(entries.map((entry) => entry.category)), (entry) => [entry.category]),
      series: filterBy("Series", series, (entry) => [entry.series]),
      author: filterBy("Author", filterChoices(entries.map((entry) => entry.author)), (entry) => [entry.author]),
      rating: filterBy("Rating", ratings, (entry) => [entry.stars]),
    } : {},
    emptyText: entries.length ? "No entries match your search and filters." : "Nothing has been published here yet.",
  });
}

function article(entry, preview = false, servings = entry.servings) {
  const { label, route } = collections[entry.kind];
  return `<article class="article">
    ${preview ? "" : `<a class="back" href="${route}" data-nav>${label}</a>`}
    ${entryMeta(entry)}
    <h1>${escapeHTML(entry.title)}</h1>
    ${entry.series ? `<p class="muted">Series · ${escapeHTML(entry.series)}</p>` : ""}
    ${starsMarkup(entry.stars)}
    ${entry.photos.length ? `<div class="photo-gallery">${entry.photos.map((photo) =>
      `<img src="${escapeHTML(photo.url)}" alt="${escapeHTML(photo.alt)}">`).join("")}</div>` : ""}
    ${entry.content ? `<p class="prose">${escapeHTML(entry.content)}</p>` : ""}
    ${entry.kind === "recipe" ? recipeDetails(entry, servings) : ""}
  </article>`;
}

function showLogin(session) {
  main.innerHTML = `${heading("Studio")}
    <section class="panel signin">
      ${session.configured ? `<form id="login" class="stack">
        <h2>Owner sign-in</h2>
        <label class="field">Password <input type="password" name="password" required autocomplete="current-password"></label>
        <button class="button">Sign in</button><p class="message error" role="alert"></p>
      </form>` : `<h2>Set up the studio</h2><p>Run <code>python server.py set-password</code> from the app folder to create the owner password.</p>`}
    </section>`;
  main.querySelector("#login")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      await api("/api/session", "POST", { password: new FormData(form).get("password") });
      if (form.isConnected) await render();
    } catch (error) {
      form.querySelector(".message").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

function field(name, label, value, attributes = "") {
  return `<label class="field">${label}<input name="${name}" value="${escapeHTML(value)}" ${attributes}></label>`;
}

function textArea(name, label, value, rows, limit) {
  return `<label class="field">${label}<textarea name="${name}" rows="${rows}" maxlength="${limit}">${escapeHTML(value)}</textarea></label>`;
}

function fileData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("A photo could not be read."));
    reader.readAsDataURL(file);
  });
}

function studio(entries, series) {
  let active;
  let dirty = false;
  let busy = false;
  main.innerHTML = `<div class="studio-header">
    ${heading("Studio", "Write, review, and publish your entries.")}
    <button class="button secondary" id="logout">Sign out</button>
  </div>
  <div class="studio-grid">
    <aside class="stack" aria-label="Your entries">
      <div class="toolbar" id="new-entry">
        ${Object.entries(collections).map(([kind, { singular }]) =>
          `<button class="button secondary" data-kind="${kind}">New ${singular.toLowerCase()}</button>`).join("")}
      </div>
      <div class="studio-list" id="entry-list"></div>
    </aside>
    <section id="editor" class="panel"></section>
  </div>`;
  const list = main.querySelector("#entry-list");
  const editor = main.querySelector("#editor");
  const maySwitch = () => !busy && (!dirty || confirm("Discard unsaved changes?"));

  function drawList() {
    list.innerHTML = entries.length ? entries.map((entry) =>
      `<button class="entry-button" data-entry="${escapeHTML(entry.id)}" aria-current="${entry.id === active?.id}">
        <strong>${escapeHTML(entry.title)}</strong>
        <small>${collections[entry.kind].singular} · ${entry.published_at ? "Published" : "Private"}</small>
      </button>`).join("") : '<p class="subtle">Your entries will appear here.</p>';
  }

  function open(entry, notice = "") {
    active = entry;
    dirty = false;
    canLeavePage = () => !editor.isConnected || maySwitch();
    drawList();
    if (!entry) {
      editor.innerHTML = `<h2>Choose an entry</h2><p class="muted">${escapeHTML(notice || "Select an existing entry or create one to start writing.")}</p>`;
      return;
    }
    const { kind } = entry;
    const recipe = kind === "recipe";
    const book = kind === "book";
    const photoLimit = book ? 1 : 6;
    const photos = (entry.photos || []).map((photo) => ({ ...photo }));
    const categories = sortedValues([...ingredientCategories, ...entries.flatMap((item) =>
      (item.ingredient_items || []).map((ingredient) => ingredient.category))]);
    editor.innerHTML = `<form class="stack">
      <div><h2>${entry.id ? "Edit" : "New"} ${collections[kind].singular.toLowerCase()}</h2>
        <p class="subtle">${entry.published_at ? "Published · saved changes are visible to readers" : "Private · visible only in Studio"}</p></div>
      ${field("title", "Title", entry.title, "maxlength=160 required")}
      ${kind !== "blog" ? `<div class="form-grid">
        ${field("category", "Category", entry.category, "maxlength=80")}
        ${recipe ? field("minutes", "Time to make (minutes)", entry.minutes, 'type="number" min="1" max="14400"') :
          field("author", "Author", entry.author, "maxlength=160")}
        ${book ? `<div class="series-editor">
          <label class="field">Series <span>Optional</span><select name="series"><option value="">No series</option>
            ${options(series, entry.series)}</select></label>
          <button type="button" class="button secondary" data-series="open" aria-expanded="false" aria-controls="new-series">Add a series</button>
          <div class="series-editor" id="new-series" hidden>
            <label class="field">New series name <input id="series-name" maxlength="160"></label>
            <button type="button" class="button secondary" data-series="add">Add to series list</button>
          </div>
        </div>
        <fieldset class="rating-editor">
          <legend>Rating</legend>
          <div class="rating-options">
            ${[1, 2, 3, 4, 5].map((stars) => `<label class="rating-choice">
              <input class="sr-only" type="radio" name="stars" value="${stars}" aria-label="${stars} ${stars === 1 ? "star" : "stars"}"${entry.stars === stars ? " checked" : ""}>
              <span class="rating-glyph" aria-hidden="true"></span>
            </label>`).join("")}
          </div>
        </fieldset>` : ""}
      </div>` : ""}
      ${textArea("content", recipe ? "Introduction <span>(optional)</span>" : book ? "Review" : "Post content", entry.content, 6, 30000)}
      ${recipe ? recipeEditor(entry, categories) : ""}
      <div class="field">${book ? "Cover photo" : "Photos"}
        <input id="upload" type="file" accept="image/jpeg,image/png,image/webp"${book ? "" : " multiple"} hidden>
        <button id="choose-photo" class="button secondary" type="button"></button>
        <span>JPEG, PNG, or WebP. Up to 5 MB per photo.</span>
      </div>
      <div class="edit-photos"></div>
      <div class="toolbar">
        <button class="button" type="submit">${entry.published_at ? "Save changes" : "Save privately"}</button>
        ${entry.id ? `<button class="button secondary" type="button" data-action="preview">Preview</button>
          <button class="button secondary" type="button" data-action="${entry.published_at ? "private" : "publish"}">${entry.published_at ? "Make private" : "Publish"}</button>
          <button class="button danger" type="button" data-action="delete">Delete</button>` : ""}
      </div>
      <p class="message" role="status">${escapeHTML(notice)}</p>
    </form>`;
    const form = editor.querySelector("form");
    const upload = form.querySelector("#upload");
    const choosePhoto = form.querySelector("#choose-photo");
    const photoList = form.querySelector(".edit-photos");
    const status = (message, error = false) => {
      const element = form.querySelector(".message");
      element.textContent = message;
      element.classList.toggle("error", error);
    };

    function drawPhotos() {
      choosePhoto.textContent = book ? (photos.length ? "Replace cover photo" : "Choose cover photo") : "Choose photos";
      photoList.innerHTML = photos.map((photo, index) => `<div class="edit-photo">
        <img src="${escapeHTML(photo.url)}" alt="">
        <label class="field">Photo description <input value="${escapeHTML(photo.alt)}" maxlength="300" data-alt="${index}"></label>
        <button type="button" class="button secondary" data-remove="${index}">Remove</button>
      </div>`).join("");
    }
    drawPhotos();
    choosePhoto.addEventListener("click", () => upload.click());
    form.addEventListener("input", (event) => {
      if (event.target !== upload && event.target.id !== "series-name") dirty = true;
      const index = event.target.dataset.alt;
      if (index !== undefined) photos[index].alt = event.target.value;
    });
    upload.addEventListener("change", async () => {
      const files = Array.from(upload.files);
      upload.value = "";
      if (!files.length) return;
      if (!book && photos.length + files.length > photoLimit) {
        status(`Choose up to ${photoLimit} ${book ? "cover photo" : "photos"}.`, true);
        return;
      }
      if (files.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
        status("Choose JPEG, PNG, or WebP photos up to 5 MB each.", true);
        return;
      }
      await perform(async () => {
        const selected = await Promise.all(files.map(async (file) => ({
          data: await fileData(file), url: "", alt: "", file,
        })));
        for (const photo of selected) photo.url = "data:" + photo.file.type + ";base64," + photo.data;
        if (book) photos.length = 0;
        photos.push(...selected);
        dirty = true;
        drawPhotos();
      });
    });

    async function perform(task) {
      if (busy) return;
      busy = true;
      const controls = [...form.elements];
      controls.forEach((control) => { control.disabled = true; });
      try {
        status("");
        await task();
      } catch (error) {
        status(error.message, true);
      } finally {
        busy = false;
        controls.forEach((control) => { control.disabled = false; });
      }
    }

    function adopt(saved, notice) {
      entries = [saved, ...entries.filter((item) => item.id !== saved.id)];
      open(saved, notice);
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      for (const key of ["stars", "minutes", "servings"]) data[key] = data[key] ? Number(data[key]) : null;
      if (recipe) {
        data.ingredient_items = readIngredients(form);
        for (const key of ["name", "category", "amount", "unit", "note"]) delete data["ingredient-" + key];
      }
      data.kind = kind;
      data.photos = photos.map(({ id, alt, data: image }) => id ? { id, alt } : { alt, data: image });
      perform(async () => {
        const saved = await api(entry.id ? ownerURL(entry) : "/api/owner/entries", entry.id ? "PUT" : "POST", data);
        adopt(saved, saved.published_at ? "Published changes saved." : "Saved privately.");
      });
    });
    form.addEventListener("click", (event) => {
      const { action, remove, ingredientAction, series: seriesAction } = event.target.dataset;
      if (ingredientAction) {
        if (ingredientAction === "add") {
          const list = form.querySelector(".ingredient-editor-list");
          if (list.children.length >= 100) return status("A recipe can have up to 100 ingredients.", true);
          list.insertAdjacentHTML("beforeend", ingredientRow());
          list.lastElementChild.querySelector("input").focus();
        } else {
          event.target.closest("fieldset").remove();
          form.querySelector('[data-ingredient-action="add"]').focus();
        }
        dirty = true;
      }
      if (seriesAction) {
        const panel = form.querySelector("#new-series");
        const toggle = form.querySelector('[data-series="open"]');
        const name = panel.querySelector("input");
        if (seriesAction === "open") {
          panel.hidden = !panel.hidden;
          toggle.setAttribute("aria-expanded", String(!panel.hidden));
          if (!panel.hidden) name.focus();
        } else {
          if (!name.value.trim()) return status("Enter a new series name.", true);
          perform(async () => {
            const result = await api("/api/owner/series", "POST", { name: name.value });
            series = sortedValues([...series, result.name]);
            const select = form.elements.series;
            select.innerHTML = '<option value="">No series</option>' + options(series, result.name);
            panel.hidden = true;
            toggle.setAttribute("aria-expanded", "false");
            name.value = "";
            dirty = true;
            status("Series added. Save the review to use it.");
          });
        }
      }
      if (remove !== undefined) {
        photos.splice(Number(remove), 1);
        dirty = true;
        drawPhotos();
      }
      if (!action) return;
      if (action === "delete") {
        if (confirm(`Permanently delete “${entry.title}” and its photos?`)) perform(async () => {
          await api(ownerURL(entry), "DELETE");
          entries = entries.filter((item) => item.id !== entry.id);
          open(undefined, "Entry deleted.");
        });
        return;
      }
      if (action === "private") {
        perform(async () => {
          const saved = await api(ownerURL(entry) + "/private", "POST");
          if (dirty) {
            entry.published_at = null;
            entries = [saved, ...entries.filter((item) => item.id !== saved.id)];
            drawList();
            form.querySelector(".subtle").textContent = "Private · visible only in Studio";
            form.querySelector('button[type="submit"]').textContent = "Save privately";
            event.target.dataset.action = "publish";
            event.target.textContent = "Publish";
            status("Made private. Unsaved changes are still in the editor.");
          } else {
            adopt(saved, "Made private.");
          }
        });
        return;
      }
      if (dirty) {
        status("Save your changes first.", true);
        return;
      }
      if (action === "preview") {
        const dialog = document.createElement("dialog");
        dialog.className = "panel preview";
        dialog.setAttribute("aria-label", "Entry preview");
        dialog.innerHTML = `<form method="dialog" class="preview-toolbar"><button class="button secondary preview-close" aria-label="Close preview" autofocus>×</button></form>${article(entry, true)}`;
        dialog.addEventListener("close", () => dialog.remove(), { once: true });
        editor.append(dialog);
        if (entry.kind === "recipe") wireServings(dialog, entry);
        dialog.showModal();
      } else {
        perform(async () => adopt(await api(ownerURL(entry) + "/publish", "POST"), "Published."));
      }
    });
  }

  main.querySelector("#new-entry").addEventListener("click", (event) => {
    if (event.target.dataset.kind && maySwitch()) {
      open({ kind: event.target.dataset.kind });
      editor.querySelector('[name="title"]').focus();
    }
  });
  list.addEventListener("click", (event) => {
    const selected = event.target.closest("[data-entry]");
    if (selected && maySwitch()) open(entries.find((entry) => entry.id === selected.dataset.entry));
  });
  main.querySelector("#logout").addEventListener("click", async (event) => {
    if (!maySwitch()) return;
    const button = event.target;
    button.disabled = true;
    try {
      await api("/api/session", "DELETE");
      await render();
    } catch (error) {
      alert(error.message);
    } finally {
      button.disabled = false;
    }
  });
  open();
}

let renderCount = 0;
let canLeavePage = () => true;
async function render(focus = false) {
  const count = ++renderCount;
  const [section, id] = location.pathname.slice(1).split("/");
  const isStudio = location.pathname === studioPath;
  const kind = Object.keys(collections).find((key) => collections[key].route === "/" + section);
  for (const link of document.querySelectorAll("nav a, .studio-link")) {
    if (link.getAttribute("href") === (section ? "/" + section : "/")) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  canLeavePage = () => true;
  const sessionRequest = api("/api/session").then((session) => {
    if (count === renderCount) {
      studioLink.hidden = !session.signedIn;
      if (session.signedIn) studioLink.href = studioPath;
      else studioLink.removeAttribute("href");
      if (isStudio) studioLink.setAttribute("aria-current", "page");
    }
    return session;
  }).catch((error) => ({ error }));
  main.innerHTML = '<p role="status">Loading…</p>';
  document.title = isStudio ? "Studio · Sunset Shelf" : kind ? collections[kind].label + " · Sunset Shelf" : "Sunset Shelf";
  try {
    if (isStudio) {
      const session = await sessionRequest;
      if (session.error) throw session.error;
      const [entries, series] = session.signedIn ?
        await Promise.all([api("/api/owner/entries"), api("/api/owner/series")]) : [];
      if (count === renderCount) {
        if (session.signedIn) studio(entries, series);
        else showLogin(session);
      }
    } else if (kind && id) {
      const entry = await api("/api/public/entries/" + encodeURIComponent(id));
      if (entry.kind !== kind) throw new Error("This entry is unavailable.");
      if (count === renderCount) {
        document.title = entry.title + " · Sunset Shelf";
        const servings = positiveInteger(new URLSearchParams(location.search).get("servings"), 1000) || entry.servings;
        main.innerHTML = article(entry, false, servings);
        if (entry.kind === "recipe") wireServings(main, entry, servings);
      }
    } else {
      const entries = await api("/api/public/entries");
      if (count === renderCount) {
        if (kind) collection(kind, entries.filter((entry) => entry.kind === kind));
        else home(entries);
      }
    }
  } catch (error) {
    if (count === renderCount) main.innerHTML = `${heading("Couldn’t open this page")}<p class="empty">${escapeHTML(error.message)}</p>`;
  }
  if (focus && count === renderCount) {
    window.scrollTo(0, 0);
    main.focus();
  }
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-nav]");
  if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if ((location.pathname === link.pathname && location.search === link.search) || !canLeavePage()) return;
  history.pushState({}, "", link.pathname + link.search);
  render(true);
});
window.addEventListener("popstate", () => render(true));
render();
