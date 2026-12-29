"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const core = require("../src/contador-core.js");

const NOVEMBER = { year: 2026, month: 11 };
const zeros = { blocked: 0, available: 0, used: 0, holiday: 0, total: 0 };
const badge = (text, color, date = "2026-11-17", extra = {}) => ({ date, text, color, ...extra });

test("confirmed screenshot totals: available 163, used 125, total 288; holidays separate", () => {
  const days = [
    [3,10,8], [4,8,10], [5,10,8], [9,8,10], [10,8,10], [11,9,9], [12,8,10],
    [16,10,8], [17,18,0], [18,9,9], [19,9,9], [23,10,8], [24,9,9], [25,10,8], [26,9,9], [30,18,0]
  ];
  const entries = days.flatMap(([day, available, used]) => {
    const date = `2026-11-${String(day).padStart(2,"0")}`;
    return [badge(String(available),"#5cb85c",date), badge(String(used),"#f0ad4e",date)];
  });
  for (const day of [2,15,20]) entries.push(badge("1","#d9534f",`2026-11-${String(day).padStart(2,"0")}`));
  const result = core.summarize(entries, NOVEMBER);
  assert.equal(result.ok, true);
  assert.deepEqual(result.totals, { blocked: 0, available: 163, used: 125, holiday: 3, total: 288 });
  assert.deepEqual(result.counts, { days: 19, badges: 35, excluded: 0 });
});

test("black and red never enter total; tooltip quantity is not counted twice", () => {
  const result = core.summarize([
    badge("8", "#5cb85c"), badge("10", "#f0ad4e"),
    badge("1", "#555454", "2026-11-06", { title:"Bloqueados", dataContent:"Qde: 1" }),
    badge("1", "#d9534f", "2026-11-20", { title:"Feriados" })
  ], NOVEMBER);
  assert.equal(result.ok, true);
  assert.deepEqual(result.totals, { blocked:1, available:8, used:10, holiday:1, total:18 });
});

test("separate labels of the same color on one day are added; zero labels count", () => {
  const result = core.summarize([
    badge("1", "#555454"), badge("2", "#555454"), badge("0", "#f0ad4e"), badge("18", "#5cb85c")
  ], NOVEMBER);
  assert.equal(result.ok, true);
  assert.deepEqual(result.totals, { blocked:3, available:18, used:0, holiday:0, total:18 });
  assert.deepEqual(result.counts, { days:1, badges:4, excluded:0 });
});

test("labels from adjacent months or years are excluded before color and text validation", () => {
  const result = core.summarize([
    badge("8", "#5cb85c"), badge("not a number", "unknown", "2026-12-01"),
    badge("999", "#5cb85c", "2026-10-31"), badge("999", "#f0ad4e", "2025-11-17")
  ], NOVEMBER);
  assert.equal(result.ok, true);
  assert.equal(result.totals.total, 8);
  assert.deepEqual(result.counts, { days:1, badges:1, excluded:3 });
});

test("opaque hex and RGB colors normalize exactly", () => {
  assert.equal(core.normalizeColor(" #5CB85C "), "#5cb85c");
  assert.equal(core.normalizeColor("#abc"), "#aabbcc");
  assert.equal(core.normalizeColor("rgb(92, 184, 92)"), "#5cb85c");
  assert.equal(core.normalizeColor("rgba(240, 173, 78, 1)"), "#f0ad4e");
  assert.equal(core.normalizeColor("rgb(92 184 92 / 100%)"), "#5cb85c");
  assert.equal(core.normalizeColor("rgba(85, 84, 84, 1.0)"), "#555454");
  const result = core.summarize([badge("2","rgb(92, 184, 92)"),badge("3","rgba(240, 173, 78, 1)")], NOVEMBER);
  assert.equal(result.totals.total, 5);
});

test("transparent, malformed or out-of-range colors are rejected without guesses", () => {
  for (const color of ["red","transparent","#gggggg","#abcd","rgb(256,0,0)","rgb(-1,0,0)","rgba(92,184,92,0.9)","rgb(92.5,184,92)","rgb(1,2)","rgb(1 2 3 / 1 / 1)",null]) {
    assert.equal(core.normalizeColor(color), null, String(color));
  }
  const result = core.summarize([badge("10","#5cb85c"),badge("2","#777777",undefined,{title:"Bloqueados"})], NOVEMBER);
  assert.equal(result.ok, false);
  assert.deepEqual(result.totals, zeros);
  assert.match(result.errors.join(" "), /cor não reconhecida/);
});

test("quantities accept integers, outer whitespace/NBSP and Portuguese thousands", () => {
  for (const [input, expected] of [["0",0],["08",8],[" 18\n",18],["\u00a01.234\u00a0",1234],["1.234.567",1234567],["9007199254740991",Number.MAX_SAFE_INTEGER],[0,0],[18,18]]) {
    assert.equal(core.parseQuantity(input), expected, String(input));
  }
});

test("quantities reject negatives, fractions, mixed text, blanks and unsafe integers", () => {
  for (const input of ["", " ", "-1", "-0", "+1", "1,5", "1.5", "12.34", "1,000", "1 234", "1\u00a0234", "1e3", "8 vagas", "8/10", "0.123", "9007199254740992", undefined, null, NaN, Infinity, -1, -0, 1.5]) {
    assert.equal(core.parseQuantity(input), null, String(input));
  }
});

test("all failed summaries reset totals and do not disclose the offending input", () => {
  const privateText = "PRIVATE_REFERENCE_123";
  const result = core.summarize([badge("18","#5cb85c"),badge(privateText,"#f0ad4e")], NOVEMBER);
  assert.equal(result.ok, false);
  assert.deepEqual(result.totals, zeros);
  assert.equal(result.errors.some(error => error.includes(privateText)), false);
});

test("cell date parser accepts consistent date parts and text", () => {
  const expected = { year:2026, month:11, day:17, key:"2026-11-17" };
  assert.deepEqual(core.parseCellDate({ day:"17", month:"11", year:"2026", date:"17/11/2026" }), expected);
  assert.deepEqual(core.parseCellDate({ day:17, month:11, year:2026 }), expected);
  assert.deepEqual(core.parseCellDate({ date:"17/11/2026" }), expected);
  assert.deepEqual(core.parseCellDate({ date:"2026-11-17", month:"11" }), expected);
  assert.deepEqual(core.parseCellDate({ date:" 17/11/2026 ", day:" 17 " }), expected);
  assert.equal(core.parseCellDate({ date:"29/02/2024" }).key, "2024-02-29");
  assert.equal(core.parseCellDate({ date:"29/02/2000" }).key, "2000-02-29");
});

test("cell date parser rejects impossible, contradictory or incomplete dates", () => {
  for (const attrs of [
    { day:17, month:11, year:2026, date:"18/11/2026" }, { day:17, month:10, year:2026, date:"17/11/2026" },
    { month:12, date:"17/11/2026" }, { day:"seventeen", date:"17/11/2026" },
    { date:"29/02/2025" }, { date:"29/02/1900" }, { date:"31/11/2026" },
    { day:0, month:11, year:2026 }, { day:1, month:0, year:2026 }, { day:1, month:13, year:2026 },
    { day:17, month:11 }, { day:17, month:11, year:2026, date:"invalid" }, {}, null
  ]) assert.equal(core.parseCellDate(attrs), null, JSON.stringify(attrs));
});

test("invalid dates and periods block a result, while valid empty input returns zeros", () => {
  assert.equal(core.summarize([badge("1","#5cb85c","2026-11-31")], NOVEMBER).ok, false);
  assert.equal(core.summarize([badge("1","#5cb85c","17/11/2026")], NOVEMBER).ok, false);
  assert.equal(core.summarize([], {year:2026,month:13}).ok, false);
  assert.equal(core.summarize([], null).ok, false);
  assert.equal(core.summarize(null, NOVEMBER).ok, false);
  assert.equal(core.summarize([null], NOVEMBER).ok, false);
  assert.deepEqual(core.summarize([], NOVEMBER), {ok:true,totals:zeros,counts:{days:0,badges:0,excluded:0},errors:[]});
});

test("overflow in an individual counter or in the two-color total blocks publication", () => {
  for (const entries of [
    [badge(String(Number.MAX_SAFE_INTEGER),"#5cb85c"), badge("1","#5cb85c")],
    [badge(String(Number.MAX_SAFE_INTEGER),"#5cb85c"), badge("1","#f0ad4e")],
    [badge(String(Number.MAX_SAFE_INTEGER),"#555454"), badge("1","#555454")]
  ]) {
    const result = core.summarize(entries, NOVEMBER);
    assert.equal(result.ok, false);
    assert.deepEqual(result.totals, zeros);
    assert.match(result.errors.join(" "), /limite numérico seguro/);
  }
});

test("large separate blocked/holiday counters do not affect total", () => {
  const max = String(Number.MAX_SAFE_INTEGER);
  const result = core.summarize([badge(max,"#555454"),badge(max,"#d9534f"),badge("8","#5cb85c")], NOVEMBER);
  assert.equal(result.ok, true);
  assert.equal(result.totals.total, 8);
  assert.equal(result.totals.blocked, Number.MAX_SAFE_INTEGER);
  assert.equal(result.totals.holiday, Number.MAX_SAFE_INTEGER);
});

test("the browser bundle exposes the frozen global API without Node globals", () => {
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../src/contador-core.js"),"utf8"), sandbox);
  assert.equal(typeof sandbox.VivverCounterCore.summarize, "function");
  assert.equal(Object.isFrozen(sandbox.VivverCounterCore), true);
  assert.equal(Object.isFrozen(sandbox.VivverCounterCore.COLORS), true);
  assert.equal(sandbox.VivverCounterCore.summarize([badge("8","#5cb85c")], NOVEMBER).totals.total,8);
});
