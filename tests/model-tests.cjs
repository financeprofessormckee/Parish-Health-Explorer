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
  *descendants() {
    for (const child of this.children) {
      yield child;
      yield* child.descendants();
    }
  }
}

async function openExplorer(parishes) {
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
  vm.runInNewContext(source, {
    document, window: {},
    fetch: async () => ({ ok: true, json: async () => ({ meta: data.meta, parishes }) }),
  }, { filename: "app.js" });
  document.listeners.DOMContentLoaded();
  await new Promise(setImmediate);
  assert.equal(elements.get("loading").hidden, true, elements.get("loading").textContent);

  return function readCard(parish) {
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
  };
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
    assert.equal(card.summary, raised + " of 5", name + " displayed count");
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
  const readCard = await openExplorer([tied, unknownRunway]);
  const first = readCard(tied);
  assert.equal(first.flags["More funerals than baptisms"], "no");
  assert.equal(first.flags["Under five years of cash"], "no");
  assert.equal(first.summary, "0 of 5");
  const second = readCard(unknownRunway);
  assert.equal(second.flags["More funerals than baptisms"], "yes");
  assert.equal(second.flags["Under five years of cash"], "not known");
  assert.equal(second.summary, "1 of 5");
});
