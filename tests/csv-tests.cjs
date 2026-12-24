const assert = require("node:assert/strict");
const { Blob, resolveObjectURL } = require("node:buffer");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

class Element {
  constructor() {
    this.children = [];
    this.events = {};
    this.style = {};
    this.value = "";
  }

  set innerHTML(html) {
    assert.equal(html, "");
    this.children = [];
  }

  setAttribute(name, value) { this[name] = value; }
  appendChild(child) { this.children.push(child); }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
  addEventListener(name, listener) { this.events[name] = listener; }
  // The table's sort code looks up header buttons to keep keyboard focus.
  querySelectorAll(selector) {
    assert.equal(selector, ".sort-button");
    return this.children.flatMap((cell) => cell.children);
  }
  focus() {}
}

async function openTable(parishes) {
  const document = new Element();
  const ids = new Map();
  const downloads = [];
  document.documentElement = new Element();
  document.body = new Element();
  document.createElement = (tag) => {
    const element = new Element();
    if (tag === "a") {
      element.click = () => downloads.push(resolveObjectURL(element.href).text());
    }
    return element;
  };
  document.createTextNode = (text) => ({ textContent: text });
  document.getElementById = (id) => {
    if (!ids.has(id)) ids.set(id, new Element());
    return ids.get(id);
  };
  const source = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
  const data = { parishes, meta: { planning_areas: [], parish_count: parishes.length } };
  vm.runInNewContext(source, {
    document, window: { addEventListener() {}, location: { href: "https://example.test/", hash: "" },
      history: { replaceState() {} } }, Blob, URL,
    fetch: async () => ({ ok: true, json: async () => data }),
  }, { filename: "app.js" });
  document.events.DOMContentLoaded();
  await new Promise(setImmediate);
  const loading = ids.get("loading");
  assert.equal(loading.hidden, true, loading.textContent);
  return { ids, downloads };
}

const header = [
  "parish_name", "planning_area", "mass_count", "utilization_pct",
  "total_revenue", "net_fy2425", "operating_margin", "months_of_runway",
  "net_debt", "deferred_maintenance", "funerals", "baptisms",
  "funeral_baptism_ratio", "at_risk_flags", "at_risk_score",
].join(",");

test("CSV follows the filtered table's rows and columns and keeps the raw values", async () => {
  const small = {
    parish_name: 'Saint "Anne", East',
    planning_area: "PA2",
    mass_count: 120,
    utilization_pct: 22.42,
    total_revenue: 725032,
    net_fy2425: -12345.67,
    operating_margin: -0.01703,
    months_of_runway: null,
    net_debt: 0,
    funerals: 3,
    baptisms: 0,
    funeral_baptism_ratio: null,
    at_risk_flags: 2,
    at_risk_score: 0.1234,
    deficit_flag: true,
  };
  const large = {
    ...small, parish_name: "West Parish", mass_count: 825, months_of_runway: 24,
    deferred_maintenance: 1251, funerals: 7, baptisms: 4, funeral_baptism_ratio: 1.75,
    at_risk_score: 0.75,
  };
  const { ids, downloads } = await openTable([
    large, { ...small, parish_name: "Other Area", planning_area: "PA3" },
    small, { ...large, parish_name: "Surplus Parish", deficit_flag: false },
  ]);

  const area = ids.get("filterArea");
  area.value = "PA2";
  area.events.change();
  const finances = ids.get("filterFinance");
  finances.value = "deficit";
  finances.events.change();

  const tableHead = ids.get("rankHead");
  const sortByAttendance = () => {
    const button = tableHead.children.map((cell) => cell.children[0]).find(
      (button) => button.children[0].textContent === "At Mass "
    );
    button.events.click();
  };
  sortByAttendance();
  sortByAttendance();

  assert.deepEqual(tableHead.children.map((cell) => cell.children[0].children[0].textContent.trim()), [
    "Parish", "Area", "At Mass", "Seats filled", "Revenue", "Net", "Margin", "Runway",
    "Debt", "Deferred maint.", "Funerals", "Baptisms", "Fun./bapt.", "Flags", "Score",
  ]);
  const tableBody = ids.get("rankBody");
  assert.deepEqual(tableBody.children.map((row) => row.children.map((cell) => cell.textContent)), [
    ['Saint "Anne", East', "PA2", "120", "22.4%", "$725K", "−$12K", "-1.7%", "—", "$0", "—",
      "3", "0", "—", "2", "0.12"],
    ["West Parish", "PA2", "825", "22.4%", "$725K", "−$12K", "-1.7%", "2.0 years", "$0", "$1K",
      "7", "4", "1.75", "2", "0.75"],
  ]);

  const download = ids.get("downloadCsv");
  download.events.click();
  assert.equal(await downloads[0], [
    header,
    '"Saint ""Anne"", East",PA2,120,22.42,725032,-12345.67,-0.01703,,0,,3,0,,2,0.1234',
    "West Parish,PA2,825,22.42,725032,-12345.67,-0.01703,24,0,1251,7,4,1.75,2,0.75",
  ].join("\r\n"));

  area.value = "PA4";
  area.events.change();
  assert.deepEqual(tableBody.children, []);
  download.events.click();
  assert.equal(await downloads[1], header);
});

test("sorting by area puts PA2 before PA10 in the table and the CSV", async () => {
  const { ids, downloads } = await openTable(["PA10", "PA2", "PA15", "PA1"].map((area) => ({
    parish_name: `Parish in ${area}`, planning_area: area, at_risk_flags: 0, at_risk_score: 0,
  })));
  const sortByArea = () => {
    const button = ids.get("rankHead").children.map((cell) => cell.children[0]).find(
      (button) => button.children[0].textContent === "Area "
    );
    button.events.click();
  };
  const tableAreas = () => ids.get("rankBody").children.map((row) => row.children[1].textContent);
  const csvAreas = async () => {
    ids.get("downloadCsv").events.click();
    const csv = await downloads.at(-1);
    return csv.split("\r\n").slice(1).map((line) => line.split(",")[1]);
  };

  sortByArea();
  assert.deepEqual(tableAreas(), ["PA1", "PA2", "PA10", "PA15"]);
  assert.deepEqual(await csvAreas(), ["PA1", "PA2", "PA10", "PA15"]);

  sortByArea();
  assert.deepEqual(tableAreas(), ["PA15", "PA10", "PA2", "PA1"]);
  assert.deepEqual(await csvAreas(), ["PA15", "PA10", "PA2", "PA1"]);
});
