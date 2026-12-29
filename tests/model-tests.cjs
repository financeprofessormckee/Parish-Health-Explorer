const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const data = require("../data/parishes.json");

// Only the DOM operations used to start the app, select a parish and read its card.
class Element {
  constructor() {
    this.children = [];
    this.listeners = {};
    this.style = {};
    this.value = "";
  }
  appendChild(child) { this.children.push(child); }
  set innerHTML(value) {
    assert.equal(value, "");
    this.children = [];
  }
  setAttribute(name, value) { this[name] = value; }
  removeAttribute(name) { delete this[name]; }
  addEventListener(event, listener) { this.listeners[event] = listener; }
  focus() {}
  // The search keys look up the listbox's options.
  querySelectorAll(selector) {
    assert.equal(selector, ".search__option");
    return this.children;
  }
  *descendants() {
    for (const child of this.children) {
      yield child;
      yield* child.descendants();
    }
  }
}

async function openExplorer(parishes, hash = "") {
  const elements = new Map();
  const document = new Element();
  document.documentElement = new Element();
  document.createElement = () => new Element();
  document.createTextNode = (text) => Object.assign(new Element(), { textContent: text });
  document.getElementById = (id) => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const source = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
  const page = "https://example.test/parish/?ref=note";
  const window = {
    listeners: {},
    addEventListener(event, listener) { this.listeners[event] = listener; },
    location: { href: page + hash, hash },
    history: { replaceState(state, title, address) {
      window.location = { href: address, hash: address.slice(address.split("#")[0].length) };
    } },
  };
  const copied = [];
  const navigator = { clipboard: { writeText: async (text) => { copied.push(text); } } };
  vm.runInNewContext(source, {
    document, window, navigator,
    fetch: async () => ({ ok: true, json: async () => ({ meta: data.meta, parishes }) }),
  }, { filename: "app.js" });
  document.listeners.DOMContentLoaded();
  await new Promise(setImmediate);
  assert.equal(elements.get("loading").hidden, true, elements.get("loading").textContent);

  function readCard(parish) {
    const search = elements.get("parishSearch");
    search.value = parish.parish_name + " " + parish.planning_area;
    search.listeners.input();
    const option = elements.get("parishListbox").children.find(
      (item) => item.children[0].textContent === parish.parish_name
    );
    assert.ok(option, parish.parish_name + " missing from search");
    option.listeners.mousedown({ preventDefault() {} });

    const nodes = [...elements.get("scorecard").descendants()];
    const list = nodes.find((node) => node.className === "flag-list");
    const summary = nodes.find((node) =>
      node.className === "metric" && node.children[0].textContent === "Flags raised"
    );
    // Read the same yes/no/not known labels a reader sees, including the runway note.
    const flags = Object.fromEntries(list.children.map((item) => {
      const [label, status] = item.children[1].textContent.split(" — ");
      return [label, status];
    }));
    const raised = list.children.filter((item) => item.className.split(" ").includes("flag--yes")).length;
    return { flags, raised, summary: summary.children[1].textContent };
  }

  // Names offered in the search listbox for what a reader types.
  readCard.search = function (query) {
    const search = elements.get("parishSearch");
    search.value = query;
    search.listeners.input();
    return elements.get("parishListbox").children.map((item) => item.children[0].textContent);
  };
  readCard.window = window;
  readCard.elements = elements;
  readCard.copied = copied;
  readCard.shown = () => elements.get("scorecard").hidden === false
    ? [...elements.get("scorecard").descendants()].slice(1, 3).map((node) => node.textContent) : null;
  readCard.goTo = (nextHash) => {
    window.location = { href: page + nextHash, hash: nextHash };
    window.listeners.hashchange();
  };
  return readCard;
}

function below(value, threshold) {
  return value === null ? null : value < threshold;
}

function status(value) {
  if (value === null) return "not known";
  return value ? "yes" : "no";
}

test("stored flags and scorecard agree with the figures for every parish", async () => {
  assert.ok(data.parishes.length > 0);
  assert.equal(data.parishes.length, data.meta.parish_count);
  const readCard = await openExplorer(data.parishes);
  for (const p of data.parishes) {
    const name = p.planning_area + " " + p.parish_name;
    const deficit = below(p.net_fy2425, 0);
    const worsening = below(p.net_trend_slope, 0);
    const lowSeats = below(p.utilization_pct, 30);
    const lowRunway = below(p.months_of_runway, 60);
    assert.equal(p.deficit_flag, deficit, name + " deficit");
    assert.equal(p.net_worsening_flag, worsening, name + " trend");
    assert.equal(p.low_utilization_flag, lowSeats, name + " seating");
    assert.equal(p.low_runway_flag, lowRunway, name + " stored runway");

    const moreFunerals = p.funerals === null || p.baptisms === null
      ? null : p.funerals > p.baptisms;
    const noBurn = lowRunway === null && p.avg_net_3yr !== null && p.avg_net_3yr >= 0;
    const card = readCard(p);
    assert.deepEqual(card.flags, {
      "Ran a deficit in FY24/25": status(deficit),
      "Three-year net trend is worsening": status(worsening),
      "More funerals than baptisms": status(moreFunerals),
      "Fills fewer than 30% of its seats": status(lowSeats),
      "Under five years of cash": noBurn ? "no" : status(lowRunway),
    }, name + " checklist");
    const raised = Object.values(card.flags).filter((value) => value === "yes").length;
    assert.equal(card.raised, raised, name + " raised checklist rows");
    assert.equal(p.at_risk_flags, card.raised, name + " stored count");
    const unknown = Object.values(card.flags).filter((value) => value === "not known").length;
    const suffix = unknown ? " · " + unknown + " not known" : "";
    assert.equal(card.summary, raised + " of 5" + suffix, name + " displayed count");
  }
});

test("zero baptisms and unknown runway remain distinct from ties and no cash burn", async () => {
  const tied = {
    parish_name: "Boundary Parish", planning_area: "PA1",
    deficit_flag: false, net_worsening_flag: false, low_utilization_flag: false,
    funerals: 0, baptisms: 0, funeral_baptism_ratio: null,
    avg_net_3yr: 0, low_runway_flag: null, at_risk_flags: 0,
  };
  const unknownRunway = {
    ...tied, parish_name: "Unknown Runway Parish",
    funerals: 1, avg_net_3yr: -1, at_risk_flags: 1,
  };
  const twoUnknown = {
    ...tied, parish_name: "Two Unknown Parish", deficit_flag: true,
    funerals: null, low_utilization_flag: undefined, at_risk_flags: 1,
  };
  const readCard = await openExplorer([tied, unknownRunway, twoUnknown]);
  const first = readCard(tied);
  assert.equal(first.flags["More funerals than baptisms"], "no");
  assert.equal(first.flags["Under five years of cash"], "no");
  assert.equal(first.summary, "0 of 5");
  const second = readCard(unknownRunway);
  assert.equal(second.flags["More funerals than baptisms"], "yes");
  assert.equal(second.flags["Under five years of cash"], "not known");
  assert.equal(second.summary, "1 of 5 · 1 not known");
  const third = readCard(twoUnknown);
  assert.equal(third.flags["Under five years of cash"], "no");
  assert.equal(third.summary, "1 of 5 · 2 not known");
});

test("search finds accented parish names when typed without accents", async () => {
  const readCard = await openExplorer(data.parishes);
  const name = "St. Andr\u00e9 Bessette Parish";
  assert.ok(data.parishes.some((p) => p.parish_name === name), name + " not in data");
  for (const query of ["andre bessette", "St Andre Bessette", "saint andré", "  ANDRE  "]) {
    assert.ok(readCard.search(query).includes(name), JSON.stringify(query) + " should offer " + name);
  }
});

test("the search status gives the real number of matches and never a stale one", async () => {
  const readCard = await openExplorer(data.parishes);
  const said = () => readCard.elements.get("searchStatus").textContent;
  const named = data.parishes.filter((p) => /parish/i.test(p.parish_name + " " + p.city)).length;
  assert.ok(named > 40, "more names contain Parish than the list shows");
  assert.equal(readCard.search("parish").length, 40);
  assert.equal(said(), named + " matching parishes. The first 40 are listed.");
  readCard.search("andre bessette");
  assert.equal(said(), "1 matching parish.");
  readCard.search("zzz");
  assert.equal(said(), "No matching parishes.");
  readCard.search("");
  assert.equal(said(), "", "emptying the box is not a failed search");
  readCard.search("andre bessette");
  readCard.elements.get("searchClear").listeners.click();
  assert.equal(said(), "", "Clear removes the old count");
});

test("the arrow keys wrap around the search list", async () => {
  const readCard = await openExplorer(data.parishes);
  const search = readCard.elements.get("parishSearch");
  const press = (key) => {
    search.listeners.keydown({ key, preventDefault() {} });
    return search["aria-activedescendant"];
  };
  const last = "parish-opt-" + (readCard.search("divine").length - 1);
  assert.equal(press("ArrowUp"), last, "the first Up goes to the last option");
  assert.equal(press("ArrowDown"), "parish-opt-0");
  assert.equal(press("ArrowUp"), last);
});

test("editing a search clears the previous keyboard selection before Enter", async () => {
  const readCard = await openExplorer(data.parishes);
  const search = readCard.elements.get("parishSearch");
  const press = (key) => search.listeners.keydown({ key, preventDefault() {} });

  readCard.search("St Joseph");
  press("ArrowDown");
  press("ArrowDown");
  assert.equal(search["aria-activedescendant"], "parish-opt-1");
  assert.deepEqual(readCard.search("St Joseph Erie"), ["St. Joseph Parish"]);
  assert.equal(search["aria-activedescendant"], undefined);
  press("Enter");
  assert.deepEqual(readCard.shown(), ["St. Joseph Parish", "Erie · Workbook planning area 5"]);
  assert.equal(readCard.window.location.hash, "#parish=466");
});

test("search finds parishes by other common spellings of Saints, Sainte and Mount", async () => {
  const readCard = await openExplorer(data.parishes);
  for (const [query, published] of [
    ["Sts. Peter and Paul", "SS. Peter and Paul"],
    ["Sts. Cyril and Methodius", "SS. Cyril and Methodius"],
    ["Sainte Anne", "Ste. Anne"],
    ["Mt. Carmel", "Mount Carmel"],
    ["Mt. Clemens", "Mount Clemens"],
  ]) {
    const expected = data.parishes.filter((p) => (p.parish_name + " " + p.city).includes(published));
    assert.ok(expected.length, published + " not in data");
    const offered = readCard.search(query);
    for (const p of expected) {
      assert.ok(offered.includes(p.parish_name), JSON.stringify(query) + " should offer " + p.parish_name);
    }
  }
});

test("a parish link opens that parish's own scorecard, and other fragments do not", async () => {
  const where = (p) => (p.city ? p.city + " \u00b7 " : "") + "Workbook planning area " + p.planning_area.replace("PA", "");
  const novi = data.parishes.find((p) => p.parish_name === "Holy Family Parish" && p.city === "Novi");
  const linked = await openExplorer(data.parishes, "#parish=" + novi.parish_code);
  assert.deepEqual(linked.shown(), [novi.parish_name, where(novi)]);
  for (const p of data.parishes) {
    linked.goTo("#parish=" + p.parish_code);
    assert.deepEqual(linked.shown(), [p.parish_name, where(p)], p.parish_code);
  }
  const last = linked.shown();
  linked.goTo("#main");
  assert.deepEqual(linked.shown(), last, "the skip link keeps the scorecard");
  for (const bad of ["#parish=", "#parish=99999", "#parish=%E0%A4%A", "#parish=Holy%20Family", "#parish=" + novi.parish_code + "0"]) {
    linked.goTo("#parish=" + novi.parish_code);
    linked.goTo(bad);
    assert.equal(linked.shown(), null, bad + " shows the normal lookup");
    const fresh = await openExplorer(data.parishes, bad);
    assert.ok(!fresh.shown(), bad + " on first load");
  }
});

test("choosing, copying and clearing keep the address in step", async () => {
  const novi = data.parishes.find((p) => p.parish_name === "Holy Family Parish" && p.city === "Novi");
  const readCard = await openExplorer(data.parishes);
  const link = "https://example.test/parish/?ref=note#parish=" + novi.parish_code;
  readCard(novi);
  assert.equal(readCard.window.location.href, link);
  const button = [...readCard.elements.get("scorecard").descendants()].find((node) => node.textContent === "Copy link");
  button.listeners.click();
  await new Promise(setImmediate);
  assert.deepEqual(readCard.copied, [link]);
  readCard.elements.get("searchClear").listeners.click();
  assert.equal(readCard.window.location.href, "https://example.test/parish/?ref=note");
  assert.equal(readCard.shown(), null);
});

test("a net or trend of exactly zero is not shown as a gain", async () => {
  const readCard = await openExplorer(data.parishes);
  const finance = readCard.elements.get("filterFinance");
  finance.value = "surplus";
  finance.listeners.change();
  const names = readCard.elements.get("rankBody").children.map((row) => row.children[0].textContent);
  assert.deepEqual(names.sort(),
    data.parishes.filter((p) => p.net_fy2425 > 0).map((p) => p.parish_name).sort());

  const example = data.parishes.find((p) => p.net_fy2425 > 0);
  for (const [value, net, trend] of [
    [0, "$0", "no change"],
    [1200, "▲ surplus $1,200", "improving $1,200 a year"],
    [-1200, "▼ deficit −$1,200", "worsening $1,200 a year"],
  ]) {
    const parish = { ...example, net_fy2425: value, net_trend_slope: value };
    const readOne = await openExplorer([parish]);
    readOne(parish);
    const metrics = [...readOne.elements.get("scorecard").descendants()]
      .filter((node) => node.className === "metric");
    const shown = (label) => metrics.find((node) => node.children[0].textContent === label).children[1];
    assert.equal(shown("FY24/25 net").children[0].textContent, net);
    assert.equal(shown("Three-year net trend").textContent, trend);
  }
});

test("the sacrament card names the years its workbook compares", async () => {
  const readCard = await openExplorer(data.parishes);
  for (const [code, heading] of [
    ["100", "Change over the decade (2015–2024)"],
    ["465", "Change (2017–2024)"],
    ["532", "Change (2020–2024)"],
  ]) {
    readCard(data.parishes.find((p) => p.parish_code === code));
    const text = [...readCard.elements.get("scorecard").descendants()].map((node) => node.textContent);
    assert.ok(text.includes(heading), code + " " + heading);
  }
});
