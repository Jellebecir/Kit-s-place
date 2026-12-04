"use strict";

const ingredientCategories = [
  "Baking", "Beans & legumes", "Dairy & eggs", "Fruit", "Grains & pasta",
  "Herbs & spices", "Meat & poultry", "Nuts & seeds", "Oils & fats",
  "Other", "Sauces & condiments", "Seafood", "Vegetables",
];
const keyFor = (value) => String(value ?? "").normalize("NFKC").trim().toLowerCase();
const sortedValues = (values) => [...new Map(values.filter(Boolean).map((value) =>
  [keyFor(value), value])).values()].sort((a, b) => a.localeCompare(b));
const amountFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 });

function options(values, selected = "") {
  return values.map((value) =>
    `<option value="${escapeHTML(value)}"${value === selected ? " selected" : ""}>${escapeHTML(value)}</option>`).join("");
}

function fullSearch(values, terms) {
  const text = keyFor(values.flat(Infinity).filter((value) => value != null).join(" "));
  return terms.every((term) => text.includes(term));
}

function pantryMatches(entries, ingredients, equipment, maxTime) {
  const matches = { available: [], now: [], almost: [] };
  for (const entry of entries) {
    if ((maxTime && (!entry.minutes || entry.minutes > maxTime)) ||
        (equipment.size && !entry.requirements.every((item) => equipment.has(keyFor(item))))) continue;
    if (!ingredients.size) {
      matches.available.push({ entry, missing: [] });
      continue;
    }
    if (!entry.ingredient_items.length) continue;
    const missing = entry.ingredient_items.filter((item) => !ingredients.has(keyFor(item.name)));
    const missingCount = new Set(missing.map((item) => keyFor(item.name))).size;
    if (!missingCount) matches.now.push({ entry, missing, missingCount });
    else if (missingCount <= 2) matches.almost.push({ entry, missing, missingCount });
  }
  matches.almost.sort((a, b) => a.missingCount - b.missingCount || a.entry.minutes - b.entry.minutes);
  return matches;
}

const recipeBrowse = {
  tab: "search",
  servings: null,
  maxTime: "",
  ingredients: [],
  equipment: [],
};

function recipesPage(entries) {
  const items = entries.flatMap((entry) => entry.ingredient_items);
  const ingredients = filterChoices(items.map((item) => item.name));
  const categories = filterChoices(items.map((item) => item.category));
  const equipment = filterChoices(entries.flatMap((entry) => entry.requirements));
  main.innerHTML = heading("Recipes") + `
    <wa-tab-group class="recipe-tabs" active="${recipeBrowse.tab}">
      <wa-tab panel="search"${recipeBrowse.tab === "search" ? " active" : ""}>Search &amp; filters</wa-tab>
      <wa-tab panel="planner"${recipeBrowse.tab === "planner" ? " active" : ""}>Recipe planner</wa-tab>
      <wa-tab-panel name="search"${recipeBrowse.tab === "search" ? " active" : ""}></wa-tab-panel>
      <wa-tab-panel name="planner"${recipeBrowse.tab === "planner" ? " active" : ""}></wa-tab-panel>
    </wa-tab-group>`;
  const tabs = main.querySelector(".recipe-tabs");
  tabs.addEventListener("wa-tab-show", (event) => {
    if (event.target === tabs) recipeBrowse.tab = tabs.active;
  });

  textFilters(tabs.querySelector('[name="search"]'), entries, {
    placeholder: "Title, ingredients, steps…",
    fields: (entry) => [
      entry.title, entry.content, entry.category, entry.minutes, entry.steps, entry.requirements,
      entry.ingredient_items.flatMap(({ name, category, amount, unit, note }) => [amount, unit, name, category, note]),
      entry.photos.map((photo) => photo.alt),
    ],
    filters: {
      category: filterBy("Recipe category", filterChoices(entries.map((entry) => entry.category)), (entry) => [entry.category]),
      maxTime: { label: "Max time (minutes)", max: 14400, match: (entry, time) => entry.minutes && entry.minutes <= time },
      ingredient: filterBy("Ingredient", ingredients, (entry) => entry.ingredient_items.map((item) => item.name), true),
      ingredientCategory: filterBy("Ingredient category", categories, (entry) => entry.ingredient_items.map((item) => item.category)),
      equipment: filterBy("Equipment or requirement", equipment, (entry) => entry.requirements, true),
      photos: filterBy("Photos", [{ value: "yes", label: "With photos" }, { value: "no", label: "Without photos" }],
        (entry) => [entry.photos.length ? "yes" : "no"]),
    },
    emptyText: entries.length ? "No recipes match your search and filters." : "Nothing has been published here yet.",
  });

  recipePlanner(tabs.querySelector('[name="planner"]'), entries, ingredients, equipment);
}

function recipePlanner(container, entries, ingredients, equipment) {
  container.innerHTML = `<section class="panel planner-controls" aria-label="Recipe planner settings">
    <div class="planner-parameters">
      <label class="field">Servings<input class="planner-servings" type="number" min="1" max="1000" step="1" placeholder="As written" value="${recipeBrowse.servings ?? ""}"></label>
      <label class="field">Max time (minutes)<input class="planner-time" type="number" min="1" max="14400" step="1" placeholder="Any time" value="${escapeHTML(recipeBrowse.maxTime)}"></label>
    </div>
    <div class="planner-pantry">
      ${ingredients.length ? multiSelect("Ingredients you have", ingredients, recipeBrowse.ingredients) : ""}
      ${equipment.length ? multiSelect("Equipment you have", equipment, recipeBrowse.equipment) : ""}
    </div>
    <p class="subtle">All fields are optional. A serving count scales the ingredient amounts.</p>
  </section>
  <div class="planner-matches" data-planner-pantry hidden>
    <div class="match-tabs" role="tablist" aria-label="Recipe matches">
      <button type="button" class="button secondary" role="tab" id="matches-now-tab" aria-controls="matches-now" aria-selected="true">Can make now</button>
      <button type="button" class="button secondary" role="tab" id="matches-almost-tab" aria-controls="matches-almost" aria-selected="false" tabindex="-1">Need 1–2 ingredients</button>
    </div>
    <div class="match-panel" id="matches-now" role="tabpanel" aria-labelledby="matches-now-tab" tabindex="0"></div>
    <div class="match-panel" id="matches-almost" role="tabpanel" aria-labelledby="matches-almost-tab" tabindex="0" hidden></div>
  </div>
  <div class="planner-matches" data-planner-available>
    <p class="result-count subtle" role="status"></p>
    <div></div>
  </div>`;

  const servingsInput = container.querySelector(".planner-servings");
  const timeInput = container.querySelector(".planner-time");
  const tabs = [...container.querySelectorAll(".match-tabs button")];
  const panels = [...container.querySelectorAll(".match-panel")];
  const pantry = container.querySelector("[data-planner-pantry]");
  const available = container.querySelector("[data-planner-available]");
  const [ingredientsInput, equipmentInput] = [
    ingredients.length ? container.querySelector('.planner-pantry wa-select[label="Ingredients you have"]') : null,
    equipment.length ? container.querySelector('.planner-pantry wa-select[label="Equipment you have"]') : null,
  ];

  function draw() {
    const matches = pantryMatches(entries, new Set(recipeBrowse.ingredients), new Set(recipeBrowse.equipment),
      positiveInteger(recipeBrowse.maxTime, 14400));
    const hasIngredients = recipeBrowse.ingredients.length > 0;
    pantry.hidden = !hasIngredients;
    available.hidden = hasIngredients;
    if (!hasIngredients) {
      const count = matches.available.length;
      available.firstElementChild.textContent = count === 1 ? "1 matching recipe" : `${count} matching recipes`;
      available.lastElementChild.innerHTML = plannerResults(matches.available, "No recipes match those settings.");
      return;
    }
    tabs[0].textContent = `Can make now (${matches.now.length})`;
    tabs[1].textContent = `Need 1–2 ingredients (${matches.almost.length})`;
    panels[0].innerHTML = plannerResults(matches.now, "No recipes match what you have and the time available.");
    panels[1].innerHTML = plannerResults(matches.almost, "No recipes are one or two ingredients away with those settings.");
  }

  function chooseTab(selected) {
    tabs.forEach((tab, index) => {
      const active = selected === index;
      tab.tabIndex = active ? 0 : -1;
      tab.setAttribute("aria-selected", String(active));
      panels[index].hidden = !active;
    });
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => chooseTab(index));
    tab.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : 1 - index;
      chooseTab(next);
      tabs[next].focus();
    });
  });

  function onChange(control, update) {
    function apply() {
      update();
      draw();
    }
    control?.addEventListener("input", apply);
    control?.addEventListener("change", apply);
  }
  onChange(servingsInput, () => { recipeBrowse.servings = positiveInteger(servingsInput.value, 1000); });
  servingsInput.addEventListener("blur", () => { servingsInput.value = recipeBrowse.servings ?? ""; });
  onChange(timeInput, () => { recipeBrowse.maxTime = timeInput.value; });
  onChange(ingredientsInput, () => { recipeBrowse.ingredients = selectedOptions(ingredientsInput, ingredients); });
  onChange(equipmentInput, () => { recipeBrowse.equipment = selectedOptions(equipmentInput, equipment); });
  draw();
}

function plannerResults(matches, emptyText) {
  if (!matches.length) return `<p class="empty">${escapeHTML(emptyText)}</p>`;
  return `<ul class="match-list">${matches.map(({ entry, missing }) => {
    const customServings = entry.servings ? recipeBrowse.servings : null;
    const servings = customServings ?? entry.servings;
    const ratio = entry.servings ? servings / entry.servings : 1;
    const facts = [
      entry.minutes ? `${entry.minutes} min` : "",
      servings ? `${servings} ${servings === 1 ? "serving" : "servings"}` : "",
    ].filter(Boolean);
    return `<li>
      <div><a href="${entryURL(entry)}${customServings ? `?servings=${customServings}` : ""}" data-nav>${escapeHTML(entry.title)}</a>
        ${facts.length ? `<p class="meta">${facts.join(" · ")}</p>` : ""}
      </div>
      ${missing.length ? `<span><strong>Still needed</strong> ${missing.map((item) =>
        escapeHTML(ingredientText(item, ratio))).join(", ")}</span>` : ""}
    </li>`;
  }).join("")}</ul>`;
}

function ingredientText({ amount, unit, name }, ratio) {
  const quantity = amount == null ? "" : amountFormat.format(amount * ratio);
  return [quantity, unit, name].filter(Boolean).join(" ");
}

function ingredientList(entry, servings = entry.servings) {
  const ratio = entry.servings ? servings / entry.servings : 1;
  const groups = sortedValues(entry.ingredient_items.map((item) => item.category));
  return groups.map((group) => `<section class="ingredient-group">
    <h3>${escapeHTML(group)}</h3><ul>${entry.ingredient_items
      .filter((item) => keyFor(item.category) === keyFor(group))
      .map((item) => `<li>${escapeHTML(ingredientText(item, ratio))}${item.note ? ` <span class="muted">(${escapeHTML(item.note)})</span>` : ""}</li>`)
      .join("")}</ul></section>`).join("");
}

function recipeDetails(entry, servings = entry.servings) {
  return `<div class="recipe-details">
    <section><h2>Ingredients</h2>
      ${entry.servings ? `<label class="field servings">Servings<input class="serving-count" type="number" value="${servings}" min="1" max="1000" step="1"></label>` : ""}
      <div class="ingredient-list" aria-live="polite">${ingredientList(entry, servings)}</div>
      ${entry.requirements.length ? `<section class="recipe-equipment"><h3>Equipment &amp; requirements</h3>
        <ul>${entry.requirements.map((item) => `<li>${escapeHTML(item)}</li>`).join("")}</ul></section>` : ""}
    </section>
    <section><h2>Steps</h2><ol>${entry.steps.map((line) => `<li>${escapeHTML(line)}</li>`).join("")}</ol></section>
  </div>`;
}

function wireServings(container, entry, initial = entry.servings) {
  const servings = container.querySelector(".serving-count");
  servings?.addEventListener("input", () => {
    if (servings.value && servings.validity.valid) {
      container.querySelector(".ingredient-list").innerHTML = ingredientList(entry, servings.valueAsNumber);
    }
  });
  servings?.addEventListener("blur", () => {
    if (!servings.value || !servings.validity.valid) {
      servings.value = initial;
      container.querySelector(".ingredient-list").innerHTML = ingredientList(entry, initial);
    }
  });
}

function ingredientRow(item = {}) {
  return `<fieldset class="ingredient-editor">
    <legend>Ingredient</legend>
    <div class="form-grid">
      ${field("ingredient-name", "Name", item.name, "maxlength=160")}
      ${field("ingredient-category", "Ingredient category", item.category, 'maxlength="80" list="ingredient-categories"')}
      ${field("ingredient-amount", "Amount", item.amount, 'type="number" min="0" max="1000000" step="any"')}
      ${field("ingredient-unit", "Unit", item.unit, 'maxlength="40" placeholder="g, ml, tsp…"')}
    </div>
    ${field("ingredient-note", "Preparation or note", item.note, 'maxlength="160" placeholder="Sliced, to taste…"')}
    <button class="button secondary" type="button" data-ingredient-action="remove">Remove ingredient</button>
  </fieldset>`;
}

function recipeEditor(entry, categories) {
  return `${field("servings", "Servings", entry.servings, 'type="number" min="1" max="1000" step="1"')}
    <section class="stack"><div><h3>Ingredients</h3><p class="subtle">Leave the amount blank for ingredients added to taste.</p></div>
      <datalist id="ingredient-categories">${options(categories)}</datalist>
      <div class="stack ingredient-editor-list">${(entry.ingredient_items?.length ? entry.ingredient_items : [{}]).map(ingredientRow).join("")}</div>
      <button class="button secondary" type="button" data-ingredient-action="add">Add ingredient</button>
    </section>
    ${textArea("requirements", "Equipment and other requirements <span>Optional · one per line</span>", entry.requirements?.join("\n"), 3, 4000)}
    ${textArea("steps", "Steps <span>One per line</span>", entry.steps?.join("\n"), 5, 16000)}`;
}

function readIngredients(form) {
  return [...form.querySelectorAll(".ingredient-editor")].flatMap((row) => {
    const value = (key) => row.querySelector(`[name="ingredient-${key}"]`).value.trim();
    const item = Object.fromEntries(["name", "category", "amount", "unit", "note"].map((key) => [key, value(key)]));
    if (!Object.values(item).some(Boolean)) return [];
    item.amount = item.amount === "" ? null : Number(item.amount);
    return [item];
  });
}
