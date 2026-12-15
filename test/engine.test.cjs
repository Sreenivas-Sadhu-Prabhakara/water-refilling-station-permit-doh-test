"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("../assets/engine.js");

/* Every parameter name and every number in these fixtures is invented for the test
   ("Param-A", a limit of 5). The tool ships no real PNSDW parameter and no real limit,
   and neither do its tests: a plausible-looking limit in a fixture is exactly the value
   that gets copied into a real station's set. */

function set(over) {
  const base = {
    format: W.STD_FORMAT,
    standard: "Testland Drinking Water Standard",
    edition: "2026 ed.",
    sourceTitle: "Testland Gazette",
    sourceUrl: "",
    retrieved: "2026-12-01",
    parameters: [{
      id: "pa", name: "Param-A", group: "bacteriological",
      limit: { direction: "max", value: "5", unit: "units/100mL", source: "Table 1 of the fixture" },
      frequency: { every: 1, unit: "months", source: "Table 2 of the fixture" }
    }]
  };
  return Object.assign(base, over || {});
}

function loadSet(over) {
  const r = W.parseStandardSet(JSON.stringify(set(over)));
  assert.deepEqual(r.errors, [], "fixture set should parse clean");
  return r.set;
}

function logWith(over) {
  return Object.assign(W.blankLog(), over || {});
}

/* ---------------- dates ---------------- */

test("dates are integer epoch days and reject impossible calendar dates", () => {
  assert.equal(W.toDay("1970-01-01"), 0);
  assert.equal(W.fromDay(W.toDay("2026-12-15")), "2026-12-15");
  assert.equal(W.toDay("2026-02-30"), null);
  assert.equal(W.toDay("2026-13-01"), null);
  assert.equal(W.toDay("15/12/2026"), null);
  assert.equal(W.toDay(""), null);
  assert.equal(W.toDay("2024-02-29"), W.toDay("2024-02-29")); // leap day is real
  assert.notEqual(W.toDay("2024-02-29"), null);
  assert.equal(W.toDay("2026-02-29"), null);                  // 2026 is not a leap year
});

test("weekday naming and weekend detection", () => {
  assert.equal(W.weekdayName(W.toDay("1970-01-01")), "Thursday");
  assert.equal(W.weekdayName(W.toDay("2026-12-19")), "Saturday");
  assert.equal(W.isWeekend(W.toDay("2026-12-19")), true);
  assert.equal(W.isWeekend(W.toDay("2026-12-20")), true);
  assert.equal(W.isWeekend(W.toDay("2026-12-21")), false);
});

test("month intervals are calendar-aware and clamp to the last day", () => {
  assert.equal(W.fromDay(W.addInterval(W.toDay("2026-01-31"), 1, "months")), "2026-02-28");
  assert.equal(W.fromDay(W.addInterval(W.toDay("2026-12-15"), 1, "months")), "2027-01-15");
  assert.equal(W.fromDay(W.addInterval(W.toDay("2026-12-15"), 1, "years")), "2027-12-15");
  assert.equal(W.fromDay(W.addInterval(W.toDay("2026-12-15"), 2, "weeks")), "2026-12-29");
  assert.equal(W.addInterval(W.toDay("2026-12-15"), 0, "months"), null);
  assert.equal(W.addInterval(W.toDay("2026-12-15"), 1, "fortnights"), null);
});

/* ---------------- exact decimals ---------------- */

test("results compare as exact decimals, so a boundary result is equal and not over", () => {
  assert.equal(W.cmpDec(W.parseDec("0.3"), W.parseDec("0.30")), 0);
  assert.equal(W.cmpDec(W.parseDec("1.1"), W.parseDec("1.10")), 0);
  assert.equal(W.cmpDec(W.parseDec("0.05"), W.parseDec("0.1")), -1);
  assert.equal(W.cmpDec(W.parseDec("10"), W.parseDec("9.9")), 1);
  assert.equal(W.parseDec("1.2345678"), null, "more precision than a lab report: refused, not rounded");
  assert.equal(W.parseDec("absent"), null);
  assert.equal(W.parseDec("<1.1"), null);
  assert.equal(W.parseDec(""), null);
});

/* ---------------- the file layout ---------------- */

test("the blank template carries no parameter and no number", () => {
  const t = W.blankStandardSet();
  assert.equal(t.format, W.STD_FORMAT);
  assert.deepEqual(t.parameters, []);
  assert.equal(t.standard, "");
  assert.equal(t.edition, "");
  const json = JSON.stringify({ standard: t.standard, edition: t.edition, parameters: t.parameters });
  assert.equal(/\d/.test(json), false, "a blank template must not ship an example value");
});

test("a parameter set must name its instrument and edition, or it does not load", () => {
  let r = W.parseStandardSet(JSON.stringify(set({ standard: "" })));
  assert.equal(r.set, null);
  assert.ok(r.errors.some((e) => /standard is empty/.test(e)));

  r = W.parseStandardSet(JSON.stringify(set({ edition: "" })));
  assert.equal(r.set, null);
  assert.ok(r.errors.some((e) => /edition is empty/.test(e)));
});

test("a broken set fails loudly and loads nothing", () => {
  assert.equal(W.parseStandardSet("{ not json").set, null);
  assert.ok(/not valid JSON/.test(W.parseStandardSet("{ not json").errors[0]));
  assert.equal(W.parseStandardSet(JSON.stringify({ format: "something-else" })).set, null);

  const dupe = set({ parameters: [set().parameters[0], set().parameters[0]] });
  const r = W.parseStandardSet(JSON.stringify(dupe));
  assert.equal(r.set, null);
  assert.ok(r.errors.some((e) => /used more than once/.test(e)));

  const bad = set();
  bad.parameters[0].limit = { direction: "below", value: "five", unit: "" };
  const r2 = W.parseStandardSet(JSON.stringify(bad));
  assert.equal(r2.set, null);
  assert.ok(r2.errors.some((e) => /expected max, min or range/.test(e)));
  assert.ok(r2.errors.some((e) => /not a plain decimal number/.test(e)));
});

test("a limit value with no unit is an error, not a silent pass", () => {
  const s = set();
  s.parameters[0].limit.unit = "";
  const r = W.parseStandardSet(JSON.stringify(s));
  assert.equal(r.set, null);
  assert.ok(r.errors.some((e) => /no unit/.test(e)));
});

test("a loaded set is always unconfirmed, whatever the file claims", () => {
  const s = set();
  s.parameters[0].limit.confirmed = true;
  s.parameters[0].frequency.confirmed = true;
  const p = W.parseStandardSet(JSON.stringify(s)).set.parameters[0];
  assert.equal(p.limit.confirmed, false);
  assert.equal(p.frequency.confirmed, false);
});

test("the operator's own log keeps the confirmations they made", () => {
  const s = set();
  s.parameters[0].limit.confirmed = true;
  const log = Object.assign(W.blankLog(), { standard: s });
  const r = W.parseLog(JSON.stringify(log));
  assert.deepEqual(r.errors, []);
  assert.equal(r.log.standard.parameters[0].limit.confirmed, true);
  assert.equal(r.log.standard.parameters[0].frequency.confirmed, false);
});

test("a log with an unreadable date fails loudly", () => {
  const log = Object.assign(W.blankLog(), {
    tests: [{ id: "t1", paramId: "pa", performed: "15-12-2026", kind: "value", value: "1" }]
  });
  const r = W.parseLog(JSON.stringify(log));
  assert.equal(r.log, null);
  assert.ok(/not a date in YYYY-MM-DD/.test(r.errors[0]));
});

/* ---------------- verdicts ---------------- */

function verdictMentionsEverything(v) {
  assert.match(v.line, /limit/i, "verdict names the limit");
  assert.match(v.line, /Table 1 of the fixture|no source note/, "verdict names the source");
  assert.match(v.line, /confirmed|UNCONFIRMED/, "verdict says whether the limit is confirmed");
  assert.match(v.line, /Testland Drinking Water Standard/, "verdict carries the standard stamp");
}

test("a result outside the limit FAILS even when the limit is not confirmed", () => {
  const s = loadSet();
  const p = s.parameters[0];
  assert.equal(p.limit.confirmed, false);
  const v = W.assessResult(p, { kind: "value", value: "6", unit: "units/100mL" }, s);
  assert.equal(v.state, "failed");
  assert.match(v.line, /^FAIL/);
  verdictMentionsEverything(v);
});

test("inside an unconfirmed limit is NOT a pass", () => {
  const s = loadSet();
  const v = W.assessResult(s.parameters[0], { kind: "value", value: "4", unit: "units/100mL" }, s);
  assert.equal(v.state, "unconfirmed");
  assert.match(v.line, /not a pass/i);
  verdictMentionsEverything(v);
});

test("a confirmed limit gives a pass, and the boundary value passes", () => {
  const s = loadSet();
  s.parameters[0].limit.confirmed = true;
  const v = W.assessResult(s.parameters[0], { kind: "value", value: "5.0", unit: "units/100mL" }, s);
  assert.equal(v.state, "passed");
  verdictMentionsEverything(v);
  const over = W.assessResult(s.parameters[0], { kind: "value", value: "5.01", unit: "units/100mL" }, s);
  assert.equal(over.state, "failed");
});

test("min and range directions", () => {
  const s = loadSet();
  s.parameters[0].limit = { direction: "min", value: "6.5", unit: "pH", source: "fixture", confirmed: true };
  assert.equal(W.assessResult(s.parameters[0], { kind: "value", value: "6.4", unit: "pH" }, s).state, "failed");
  assert.equal(W.assessResult(s.parameters[0], { kind: "value", value: "6.5", unit: "pH" }, s).state, "passed");

  s.parameters[0].limit = { direction: "range", low: "6.5", high: "8.5", unit: "pH", source: "fixture", confirmed: true };
  assert.equal(W.assessResult(s.parameters[0], { kind: "value", value: "9", unit: "pH" }, s).state, "failed");
  assert.equal(W.assessResult(s.parameters[0], { kind: "value", value: "6.0", unit: "pH" }, s).state, "failed");
  assert.equal(W.assessResult(s.parameters[0], { kind: "value", value: "7.2", unit: "pH" }, s).state, "passed");
  assert.match(W.limitText(s.parameters[0].limit), /between 6\.5 and 8\.5 pH/);
});

test("no limit loaded reports 'not in this tool's data', never a pass", () => {
  const s = loadSet();
  s.parameters[0].limit.value = "";
  s.parameters[0].limit.confirmed = true;
  const v = W.assessResult(s.parameters[0], { kind: "value", value: "1", unit: "units/100mL" }, s);
  assert.equal(v.state, "unassessable");
  assert.match(v.line, /not in this tool's data/i);
  assert.match(v.line, /not a pass/i);
});

test("a result in the wrong unit is not assessed", () => {
  const s = loadSet();
  s.parameters[0].limit.confirmed = true;
  const v = W.assessResult(s.parameters[0], { kind: "value", value: "1", unit: "mg/L" }, s);
  assert.equal(v.state, "unassessable");
  assert.match(v.line, /convert the result/);
});

test("a non-numeric result is not assessed, and the lab's own conclusion is attributed to the lab", () => {
  const s = loadSet();
  s.parameters[0].limit.confirmed = true;
  assert.equal(W.assessResult(s.parameters[0], { kind: "value", value: "absent" }, s).state, "unassessable");

  const within = W.assessResult(s.parameters[0], { kind: "lab-within", value: "" }, s);
  assert.equal(within.state, "lab-stated");
  assert.match(within.line, /Not assessed by this tool/);

  const exceeds = W.assessResult(s.parameters[0], { kind: "lab-exceeds", value: "" }, s);
  assert.equal(exceeds.state, "failed");
  assert.match(exceeds.line, /FAIL as stated by the laboratory/);
});

test("no test recorded reads as 'not a pass', never as potable", () => {
  const s = loadSet();
  s.parameters[0].limit.confirmed = true;
  const v = W.assessResult(s.parameters[0], null, s);
  assert.equal(v.state, "never-tested");
  assert.match(v.line, /No test recorded/);
  assert.match(v.line, /not a pass/i);
  assert.equal(/\bpotable\b|\bpass(ed)?\b(?! )/i.test(v.line.replace(/not a pass/i, "")), false);
});

/* ---------------- due dates ---------------- */

test("a parameter with no frequency reads 'no frequency set', never 'current'", () => {
  const s = loadSet();
  s.parameters[0].frequency.every = "";
  const d = W.dueState(s.parameters[0], [{ performed: "2026-12-01" }], W.toDay("2026-12-15"), 30);
  assert.equal(d.state, "no-frequency");
  assert.match(d.text, /No frequency set/);
  assert.equal(/current/i.test(d.text), false);
});

test("never tested, overdue, due today and due soon are distinct", () => {
  const s = loadSet();
  const p = s.parameters[0];
  const today = W.toDay("2026-12-15");

  assert.equal(W.dueState(p, [], today, 30).state, "never-tested");

  const overdue = W.dueState(p, [{ performed: "2026-10-01" }], today, 30);
  assert.equal(overdue.state, "overdue");
  assert.equal(overdue.days, 44);           // due 2026-11-01
  assert.match(overdue.text, /OVERDUE by 44 days/);

  assert.equal(W.dueState(p, [{ performed: "2026-11-15" }], today, 30).state, "due-today");
  assert.equal(W.dueState(p, [{ performed: "2026-12-10" }], today, 30).state, "due-soon");
  assert.equal(W.dueState(p, [{ performed: "2026-12-10" }], today, 2).state, "current");
});

test("a due date landing on a weekend says so", () => {
  const s = loadSet();
  const d = W.dueState(s.parameters[0], [{ performed: "2026-11-19" }], W.toDay("2026-12-15"), 30);
  assert.equal(d.dueDate, "2026-12-19");
  assert.equal(d.weekend, true);
  assert.match(d.text, /Saturday/);
  assert.match(d.text, /laboratories may be closed/);
});

test("a test performed early is reported as early and resets the clock from the date performed", () => {
  const s = loadSet();
  const hist = [{ performed: "2026-11-01" }, { performed: "2026-11-20" }];   // due 2026-12-01, done 11 days early
  const d = W.dueState(s.parameters[0], hist, W.toDay("2026-12-15"), 30);
  assert.equal(d.early, 11);
  assert.match(d.text, /performed 11 days before it was due/);
  assert.equal(d.dueDate, "2026-12-20");
});

/* ---------------- permits and health cards ---------------- */

test("an expired permit reads as elapsed days and never as '0 days left'", () => {
  const log = logWith({
    validities: [{ id: "v1", label: "Sanitary permit validity", every: 1, unit: "years", source: "LGU ordinance (operator entered)", confirmed: true }],
    permits: [{ id: "p1", kind: "sanitary", name: "LGU sanitary permit", reference: "SP-1", issued: "2025-01-02", expiry: "2026-01-02", validityId: "v1" }]
  });
  const s = W.validityStatus(log.permits[0], log, W.toDay("2026-12-15"), 30, "permit");
  assert.equal(s.state, "expired");
  assert.equal(s.days, 347);
  assert.match(s.text, /EXPIRED on 2026-01-02 — 347 days ago/);
  assert.equal(/0 days/.test(s.text), false);
  assert.ok(s.blockers.length >= 1);
});

test("expiry today is the last valid day, not zero days left", () => {
  const log = logWith({ permits: [{ id: "p1", name: "Business permit", reference: "BP-1", expiry: "2026-12-15", validityId: "" }] });
  const s = W.validityStatus(log.permits[0], log, W.toDay("2026-12-15"), 30, "permit");
  assert.equal(s.state, "last-day");
  assert.match(s.text, /Last valid day is today/);
  assert.equal(/0 days? left/.test(s.text), false);
});

test("no expiry and nothing to derive it from is not 'valid'", () => {
  const log = logWith({ permits: [{ id: "p1", name: "Business permit", reference: "", issued: "", expiry: "", validityId: "" }] });
  const s = W.validityStatus(log.permits[0], log, W.toDay("2026-12-15"), 30, "permit");
  assert.equal(s.state, "no-expiry");
  assert.match(s.text, /not "valid"/);
  assert.ok(s.blockers.some((b) => /no expiry recorded/.test(b)));
});

test("a derived expiry says it is derived and blocks while the validity period is unconfirmed", () => {
  const log = logWith({
    validities: [{ id: "v1", label: "Sanitary permit validity", every: 1, unit: "years", source: "", confirmed: false }],
    permits: [{ id: "p1", name: "LGU sanitary permit", reference: "SP-1", issued: "2026-06-01", expiry: "", validityId: "v1" }]
  });
  const s = W.validityStatus(log.permits[0], log, W.toDay("2026-12-15"), 30, "permit");
  assert.equal(s.derived, true);
  assert.equal(s.expiry, "2027-06-01");
  assert.match(s.text, /Derived/);
  assert.match(s.text, /UNCONFIRMED/);
  assert.match(s.text, /printed on the document governs/);
  assert.ok(s.blockers.some((b) => /unconfirmed validity period/.test(b)));
});

test("a health card expiring while tests are current is still flagged", () => {
  const s = loadSet();
  s.parameters[0].limit.confirmed = true;
  s.parameters[0].frequency.confirmed = true;
  const log = logWith({
    standard: s,
    tests: [{ id: "t1", paramId: "pa", performed: "2026-12-10", kind: "value", value: "1", unit: "units/100mL" }],
    cards: [{ id: "c1", holderLabel: "EMP-07", reference: "HC-2026-07", expiry: "2026-12-20", validityId: "" }]
  });
  const r = W.review(log, "2026-12-15");
  assert.equal(r.counts.current, 1, "the test itself is current");
  assert.equal(r.cardCounts.expiring, 1, "and the card is still flagged as expiring");
  assert.match(r.cards[0].status.text, /5 days left/);
});

test("a health card record holds a reference and an expiry, and no diagnosis", () => {
  const log = logWith({ cards: [{ id: "c1", holderLabel: "EMP-07", reference: "HC-1", expiry: "2027-01-01", diagnosis: "typhoid screening positive", validityId: "" }] });
  const r = W.parseLog(JSON.stringify(log));
  assert.deepEqual(r.errors, []);
  assert.equal("diagnosis" in r.log.cards[0], false, "a diagnosis is never stored, even if a file supplies one");
  assert.deepEqual(Object.keys(r.log.cards[0]).sort(), ["expiry", "holderLabel", "id", "issued", "note", "reference", "validityId"]);
});

/* ---------------- the board ---------------- */

test("with no standard loaded nothing is assessed", () => {
  const r = W.review(W.blankLog(), "2026-12-15");
  assert.equal(r.standardLoaded, false);
  assert.equal(r.headlineState, "no-standard");
  assert.equal(r.headline, "No standard loaded — nothing assessed.");
  assert.deepEqual(r.params, []);
  assert.equal(r.stamp, "no standard loaded");
});

test("an unreadable 'today' assesses nothing instead of guessing", () => {
  const r = W.review(W.blankLog(), "not-a-date");
  assert.equal(r.ok, false);
  assert.match(r.error, /nothing was assessed/);
});

test("never-tested and overdue are their own counted categories", () => {
  const s = loadSet({
    parameters: [
      Object.assign(set().parameters[0], {}),
      { id: "pb", name: "Param-B", group: "physico-chemical", limit: { direction: "max", value: "2", unit: "mg/L", source: "fixture" }, frequency: { every: 6, unit: "months", source: "fixture" } },
      { id: "pc", name: "Param-C", group: "other", limit: { direction: "max", value: "1", unit: "mg/L", source: "fixture" }, frequency: {} }
    ]
  });
  s.parameters.forEach((p) => { p.limit.confirmed = true; p.frequency.confirmed = true; });
  const log = logWith({
    standard: s,
    tests: [
      { id: "t1", paramId: "pa", performed: "2026-09-01", kind: "value", value: "1", unit: "units/100mL" },
      { id: "t3", paramId: "pc", performed: "2026-12-10", kind: "value", value: "0.5", unit: "mg/L" }
    ]
  });
  const r = W.review(log, "2026-12-15");
  assert.equal(r.counts.overdue, 1, "Param-A tested but overdue");
  assert.equal(r.counts["never-tested"], 1, "Param-B never tested");
  assert.equal(r.counts["no-frequency"], 1, "Param-C tested but has no frequency, so nothing can be scheduled");
  assert.equal(r.totals.noFrequency, 1, "the structural tally counts it whatever category it fell into");
  assert.match(r.params[2].due.text, /No frequency set/);
  assert.equal(/current/i.test(r.params[2].due.text), false);
  assert.equal(r.counts.current, 0);
  assert.equal(r.headlineState, "blocked");
  assert.ok(r.blockers.some((b) => /never tested/.test(b)));
  assert.ok(r.blockers.some((b) => /overdue by/.test(b)));
  assert.ok(r.blockers.some((b) => /no test frequency set/.test(b)));
});

test("a failed test is counted as failed, not as overdue or current", () => {
  const s = loadSet();
  s.parameters[0].limit.confirmed = true;
  s.parameters[0].frequency.confirmed = true;
  const log = logWith({ standard: s, tests: [{ id: "t1", paramId: "pa", performed: "2026-06-01", kind: "value", value: "9", unit: "units/100mL" }] });
  const r = W.review(log, "2026-12-15");
  assert.equal(r.counts.failed, 1);
  assert.equal(r.counts.overdue, 0);
  assert.equal(r.counts.current, 0);
});

test("an unconfirmed limit blocks the station verdict even when every test passed", () => {
  const s = loadSet();
  s.parameters[0].frequency.confirmed = true;      // limit deliberately left unconfirmed
  const log = logWith({ standard: s, tests: [{ id: "t1", paramId: "pa", performed: "2026-12-10", kind: "value", value: "1", unit: "units/100mL" }] });
  const r = W.review(log, "2026-12-15");
  assert.equal(r.counts.current, 0);
  assert.equal(r.counts.unconfirmed, 1);
  assert.equal(r.totals.limitUnconfirmed, 1);
  assert.equal(r.headlineState, "blocked");
  assert.ok(r.blockers.some((b) => /limit not confirmed/.test(b)));
});

test("a log with no permit and no health card says so loudly", () => {
  const s = loadSet();
  s.parameters[0].limit.confirmed = true;
  s.parameters[0].frequency.confirmed = true;
  const log = logWith({ standard: s, tests: [{ id: "t1", paramId: "pa", performed: "2026-12-10", kind: "value", value: "1", unit: "units/100mL" }] });
  const r = W.review(log, "2026-12-15");
  assert.ok(r.blockers.some((b) => /No permit recorded/.test(b)));
  assert.ok(r.blockers.some((b) => /No operator health card recorded/.test(b)));
  assert.equal(r.headlineState, "blocked");
});

test("a fully confirmed, fully tested log clears without claiming compliance", () => {
  const s = loadSet();
  s.parameters[0].limit.confirmed = true;
  s.parameters[0].frequency.confirmed = true;
  const log = logWith({
    standard: s,
    tests: [{ id: "t1", paramId: "pa", performed: "2026-12-10", kind: "value", value: "1", unit: "units/100mL", lab: "Fixture Lab" }],
    permits: [{ id: "p1", kind: "sanitary", name: "LGU sanitary permit", reference: "SP-1", expiry: "2027-06-30", validityId: "" }],
    cards: [{ id: "c1", holderLabel: "EMP-07", reference: "HC-1", expiry: "2027-06-30", validityId: "" }],
    prefs: { warnDays: 2 }
  });
  const r = W.review(log, "2026-12-15");
  assert.deepEqual(r.blockers, []);
  assert.equal(r.headlineState, "clear");
  assert.match(r.headline, /No blocking items/);
  assert.match(r.headline, /does not certify/);
  assert.equal(/compliant|certified|potable/i.test(r.headline), false);
  assert.equal(r.counts.current, 1);
});

test("a never-tested parameter with no frequency still counts in the no-frequency tally", () => {
  const s = loadSet({
    parameters: [{ id: "pa", name: "Param-A", group: "bacteriological", limit: { direction: "max", value: "5", unit: "u", source: "fixture" }, frequency: {} }]
  });
  s.parameters[0].limit.confirmed = true;
  const r = W.review(logWith({ standard: s }), "2026-12-15");
  assert.equal(r.counts["never-tested"], 1, "the worst category is still 'never tested'");
  assert.equal(r.counts["no-frequency"], 0);
  assert.equal(r.totals.noFrequency, 1, "but the board tile must not read zero");
  assert.ok(r.blockers.some((b) => /no test frequency set/.test(b)));
});
