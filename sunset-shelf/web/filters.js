"use strict";

function multiSelect(label, choices, selected = []) {
  const selectedValues = new Set(selected);
  return `<wa-select label="${escapeHTML(label)}" placeholder="Choose options" multiple with-clear pill max-options-visible="2">
    ${choices.map(({ value, label }, index) =>
      `<wa-option value="${index}"${selectedValues.has(value) ? " selected" : ""}>${escapeHTML(label)}</wa-option>`).join("")}
  </wa-select>`;
}

function selectedOptions(control, choices) {
  return Array.isArray(control.value) ? control.value.map((index) => choices[Number(index)]?.value)
    .filter((value) => value !== undefined) : [];
}

function filterChoices(values) {
  return sortedValues(values).map((value) => ({ value: keyFor(value), label: value }));
}

function filterBy(label, choices, values, matchEvery = false) {
  return {
    label,
    choices,
    match(entry, selected) {
      const actual = new Set(values(entry).map(keyFor));
      const includes = (value) => actual.has(value);
      return matchEvery ? selected.every(includes) : selected.some(includes);
    },
  };
}

function positiveInteger(value, max) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= max ? number : null;
}

function textFilters(container, entries, { placeholder, fields, filters, emptyText }) {
  const available = Object.entries(filters).filter(([, filter]) => !filter.choices || filter.choices.length);
  container.innerHTML = `<section class="panel browse-controls" aria-label="Search and filters">
    <label class="field browse-search">Search<input type="search" placeholder="${escapeHTML(placeholder)}"></label>
    ${available.length ? `<div class="active-filters" hidden></div>
    <div class="browse-actions">
      <wa-dropdown class="add-filter">
        <wa-button slot="trigger" variant="brand" with-caret><span aria-hidden="true">+</span> Add filter</wa-button>
        ${available.map(([key, filter]) => `<wa-dropdown-item value="${key}">${escapeHTML(filter.label)}</wa-dropdown-item>`).join("")}
      </wa-dropdown>
      <wa-button class="clear-filters" appearance="plain" size="s" hidden>Clear filters</wa-button>
    </div>` : ""}
  </section>
  <p class="result-count subtle" role="status"></p><div class="browse-results"></div>`;
  const search = container.querySelector(".browse-search input");
  const dropdown = container.querySelector(".add-filter");
  const toolbar = container.querySelector(".active-filters");
  const clear = container.querySelector(".clear-filters");
  const results = container.querySelector(".browse-results");
  const count = container.querySelector(".result-count");
  const active = new Map();

  function draw() {
    const terms = keyFor(search.value).split(/\s+/);
    const applied = [...active].map(([key, { control }]) => {
      const filter = filters[key];
      return [filter, filter.choices ? selectedOptions(control, filter.choices) : positiveInteger(control.value, filter.max)];
    });
    const matches = entries.filter((entry) => fullSearch(fields(entry), terms) && applied.every(([filter, value]) =>
      (filter.choices ? !value.length : value == null) || filter.match(entry, value)));
    count.textContent = matches.length === 1 ? "1 result" : `${matches.length} results`;
    results.innerHTML = grid(matches, emptyText);
  }

  function updateButtons() {
    toolbar.hidden = clear.hidden = !active.size;
    for (const item of dropdown.querySelectorAll("wa-dropdown-item")) item.disabled = active.has(item.value);
    dropdown.querySelector("wa-button").disabled = active.size === available.length;
  }

  dropdown?.addEventListener("wa-select", (event) => {
    const key = event.detail.item.value;
    const filter = filters[key];
    if (!filter || active.has(key)) return;
    const row = document.createElement("div");
    row.className = "filter-control";
    row.innerHTML = `${filter.choices ? multiSelect(filter.label, filter.choices) :
      `<label class="field">${escapeHTML(filter.label)}<input type="number" min="1" max="${filter.max}" step="1" placeholder="Any time"></label>`}
      <button type="button" class="remove-filter" aria-label="Remove ${escapeHTML(filter.label)} filter"><span aria-hidden="true">×</span></button>`;
    const control = row.querySelector("wa-select, input");
    active.set(key, { control });
    toolbar.append(row);
    control.addEventListener("input", draw);
    control.addEventListener("change", draw);
    row.lastElementChild.addEventListener("click", () => {
      active.delete(key);
      row.remove();
      updateButtons();
      const next = toolbar.querySelector("wa-select, input") ?? dropdown.querySelector("wa-button");
      next.focus();
      draw();
    });
    updateButtons();
    dropdown.addEventListener("wa-after-hide", () => control.focus(), { once: true });
    draw();
  });
  clear?.addEventListener("click", () => {
    active.clear();
    toolbar.replaceChildren();
    updateButtons();
    dropdown.querySelector("wa-button").focus();
    draw();
  });
  search.addEventListener("input", draw);
  search.addEventListener("change", draw);
  draw();
}
