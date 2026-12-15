/* Water-refilling station permit & DOH test log — pure logic. No DOM, no network.

   THE FILE LAYOUT LIVES HERE AND NOWHERE ELSE. The parameter-set file and the log file
   this tool reads and writes are THIS TOOL'S OWN WORKING LAYOUT. They are not a DOH or
   LGU prescribed form, and nothing in this repo claims they are. If you need to submit
   anything to a sanitary inspector, use the form they give you. Changing the shape means
   changing this one file (STD_FORMAT / LOG_FORMAT and the blank templates below).

   Three things this file is careful about:

   1. NO PARAMETER AND NO LIMIT IS DEFINED HERE. The bacteriological and physico-chemical
      parameters a water-refilling station must test, their limit values, and how often each
      must be tested, are set out in the Philippine National Standards for Drinking Water
      (PNSDW) issued by the Department of Health. This tool ships NONE of them — not even
      as an example file, because example numbers get copied. The station loads the
      parameter set from its own copy of the standard; every row carries the standard name
      and edition it came from, and that stamp is shown next to every verdict. A wrong
      coliform limit would let unsafe water pass as potable, so an empty tool the operator
      must fill is the only honest default.

   2. "NO TEST RECORDED" IS NOT "POTABLE". tested-and-passed, tested-and-failed, overdue,
      never-tested and no-frequency-set are five distinct states; never-tested and overdue
      are counted on the board in their own right, and nothing here will call a station
      compliant. A result outside a limit flags as a failure even when the limit itself is
      still unconfirmed — flagging is never the unsafe direction.

   3. MEASUREMENTS ARE EXACT DECIMALS, NOT BINARY FLOATS. A result is compared against a
      limit as scaled integers, so a result exactly on the boundary compares as equal
      instead of drifting over it.

   Works as a browser global (window.WRS) and as a CommonJS module for `node --test`. */
(function (root) {
  "use strict";

  var STD_FORMAT = "openmsme-pnsdw-set-v1";
  var LOG_FORMAT = "openmsme-wrs-log-v1";
  var UNITS = ["days", "weeks", "months", "years"];
  var DIRECTIONS = ["max", "min", "range"];
  var RESULT_KINDS = ["value", "lab-within", "lab-exceeds"];
  var GROUPS = ["bacteriological", "physico-chemical", "other"];
  var DAY_MS = 86400000;
  var DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  /* ---------- dates: integer epoch days, UTC, no timezone drift ---------- */

  function toDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? "" : s).trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var t = Date.UTC(y, mo - 1, d), dt = new Date(t);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return Math.floor(t / DAY_MS);
  }

  function fromDay(n) {
    if (n === null || n === undefined) return "";
    return new Date(n * DAY_MS).toISOString().slice(0, 10);
  }

  function weekdayName(n) { return DAY_NAMES[((n % 7) + 7 + 4) % 7]; }
  function isWeekend(n) { var w = ((n % 7) + 7 + 4) % 7; return w === 0 || w === 6; }

  /* Calendar-aware: 31 Jan + 1 month clamps to the last day of February. */
  function addInterval(day, every, unit) {
    if (day === null || day === undefined) return null;
    var n = Math.round(Number(every));
    if (!isFinite(n) || n <= 0 || UNITS.indexOf(unit) < 0) return null;
    if (unit === "days") return day + n;
    if (unit === "weeks") return day + n * 7;
    var dt = new Date(day * DAY_MS);
    var months = (unit === "years" ? n * 12 : n) + dt.getUTCMonth();
    var y = dt.getUTCFullYear() + Math.floor(months / 12);
    var mo = ((months % 12) + 12) % 12;
    var last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    return Math.floor(Date.UTC(y, mo, Math.min(dt.getUTCDate(), last)) / DAY_MS);
  }

  function intervalText(p) {
    if (!p || !p.every || UNITS.indexOf(p.unit) < 0) return "";
    var n = Math.round(Number(p.every));
    if (!isFinite(n) || n <= 0) return "";
    return "every " + n + " " + (n === 1 ? p.unit.replace(/s$/, "") : p.unit);
  }

  /* ---------- exact decimals: value x 10^scale, compared as integers ---------- */

  function parseDec(s) {
    if (s === null || s === undefined || s === "") return null;
    var raw = String(s).trim();
    var m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(raw);
    if (!m) return null;
    var frac = m[3] || "";
    if (frac.length > 6) return null;          // finer than any lab report; refuse, don't round
    var n = Number((m[2] + frac).replace(/^0+(?=\d)/, ""));
    if (!isFinite(n) || n > 9007199254740991) return null;
    return { m: m[1] === "-" ? -n : n, s: frac.length, raw: raw };
  }

  function cmpDec(a, b) {
    var s = Math.max(a.s, b.s);
    var av = a.m * Math.pow(10, s - a.s), bv = b.m * Math.pow(10, s - b.s);
    return av < bv ? -1 : av > bv ? 1 : 0;
  }

  /* ---------- the file layout (this tool's own; see header) ---------- */

  function blankStandardSet() {
    return {
      format: STD_FORMAT,
      _readme: [
        "This is this tool's own working layout for a drinking-water parameter set. It is NOT a",
        "DOH or LGU prescribed form. Fill it from your own copy of the standard.",
        "standard/edition/sourceTitle/retrieved: the instrument this set was copied from, e.g. the",
        "  DOH Philippine National Standards for Drinking Water and the edition printed on your copy.",
        "parameters[].id: short unique key you choose. name: the parameter as the standard names it.",
        "parameters[].group: bacteriological | physico-chemical | other.",
        "parameters[].limit.direction: max (result must not exceed value) | min (must be at least",
        "  value) | range (must be between low and high).",
        "parameters[].limit.value / low / high: the limit as a decimal, exactly as printed. unit: as printed.",
        "parameters[].limit.source: the clause, table or page you copied it from.",
        "parameters[].frequency.every + unit (days|weeks|months|years): how often the standard or your",
        "  LGU requires this test. frequency.source: where that requirement is written.",
        "Nothing is pre-filled and nothing loads as confirmed: you confirm each row in the tool."
      ],
      standard: "",
      edition: "",
      sourceTitle: "",
      sourceUrl: "",
      retrieved: "",
      parameters: []
    };
  }

  function blankLog() {
    return {
      format: LOG_FORMAT,
      station: { name: "", lgu: "" },
      standard: null,
      validities: [],
      permits: [],
      cards: [],
      tests: [],
      prefs: { warnDays: 30 }
    };
  }

  function emptyParam() {
    return {
      id: "", name: "", group: "bacteriological",
      limit: { direction: "max", value: "", low: "", high: "", unit: "", source: "", confirmed: false },
      frequency: { every: "", unit: "months", source: "", confirmed: false }
    };
  }

  /* ---------- parsing: a bad file must fail loudly, never load half ---------- */

  function str(v) { return typeof v === "string" ? v.trim() : (v === null || v === undefined ? "" : String(v)); }
  function bool(v) { return v === true; }

  function normLimit(raw, where, errors) {
    var l = raw && typeof raw === "object" ? raw : {};
    var dir = str(l.direction) || "max";
    if (DIRECTIONS.indexOf(dir) < 0) {
      errors.push(where + ": limit.direction is \"" + dir + "\"; expected max, min or range");
      dir = "max";
    }
    var out = { direction: dir, value: "", low: "", high: "", unit: str(l.unit), source: str(l.source), confirmed: false };
    function num(key) {
      var v = l[key];
      if (v === null || v === undefined || str(v) === "") return "";
      var d = parseDec(v);
      if (!d) { errors.push(where + ": limit." + key + " \"" + str(v) + "\" is not a plain decimal number"); return ""; }
      return d.raw;
    }
    if (dir === "range") { out.low = num("low"); out.high = num("high"); }
    else out.value = num("value");
    if (hasLimit(out) && !out.unit) errors.push(where + ": a limit value is given with no unit");
    return out;
  }

  function normFrequency(raw, where, errors) {
    var f = raw && typeof raw === "object" ? raw : {};
    var out = { every: "", unit: "months", source: str(f.source), confirmed: false };
    var u = str(f.unit);
    if (u) {
      if (UNITS.indexOf(u) < 0) errors.push(where + ": frequency.unit is \"" + u + "\"; expected days, weeks, months or years");
      else out.unit = u;
    }
    if (f.every !== null && f.every !== undefined && str(f.every) !== "") {
      var n = Number(f.every);
      if (!isFinite(n) || n <= 0 || Math.round(n) !== n) errors.push(where + ": frequency.every must be a whole number above zero");
      else out.every = n;
    }
    return out;
  }

  function parseStandardSet(text) {
    var errors = [], data;
    try { data = JSON.parse(String(text)); }
    catch (e) { return { set: null, errors: ["This file is not valid JSON: " + e.message] }; }
    if (!data || typeof data !== "object" || Array.isArray(data)) return { set: null, errors: ["This file is not a parameter-set object."] };
    if (str(data.format) !== STD_FORMAT) {
      errors.push("format is \"" + str(data.format) + "\"; this tool reads \"" + STD_FORMAT + "\". Start from the blank template.");
    }
    var set = {
      format: STD_FORMAT,
      standard: str(data.standard), edition: str(data.edition),
      sourceTitle: str(data.sourceTitle), sourceUrl: str(data.sourceUrl), retrieved: str(data.retrieved),
      parameters: []
    };
    if (!set.standard) errors.push("standard is empty: name the instrument this set was copied from, so every row can be stamped with it.");
    if (!set.edition) errors.push("edition is empty: a limit without the edition it came from cannot be checked by anyone.");
    if (set.retrieved && toDay(set.retrieved) === null) errors.push("retrieved \"" + set.retrieved + "\" is not a date in YYYY-MM-DD form.");

    var rows = Array.isArray(data.parameters) ? data.parameters : null;
    if (rows === null) errors.push("parameters is missing or is not a list.");
    var seen = {};
    (rows || []).forEach(function (r, i) {
      var where = "parameters[" + i + "]";
      var p = r && typeof r === "object" ? r : {};
      var id = str(p.id), name = str(p.name), group = str(p.group) || "other";
      if (!id) errors.push(where + ": id is empty.");
      else if (seen[id]) errors.push(where + ": id \"" + id + "\" is used more than once.");
      seen[id] = true;
      if (!name) errors.push(where + ": name is empty.");
      if (GROUPS.indexOf(group) < 0) { errors.push(where + ": group is \"" + group + "\"; expected " + GROUPS.join(", ") + "."); group = "other"; }
      set.parameters.push({
        id: id, name: name, group: group,
        limit: normLimit(p.limit, where, errors),
        frequency: normFrequency(p.frequency, where, errors)
      });
    });
    if (errors.length) return { set: null, errors: errors };
    return { set: set, errors: [] };
  }

  /* The operator's own log round-trips, so confirmations they made are kept here. */
  function parseLog(text) {
    var errors = [], data;
    try { data = JSON.parse(String(text)); }
    catch (e) { return { log: null, errors: ["This file is not valid JSON: " + e.message] }; }
    if (!data || typeof data !== "object" || Array.isArray(data)) return { log: null, errors: ["This file is not a log object."] };
    if (str(data.format) !== LOG_FORMAT) return { log: null, errors: ["format is \"" + str(data.format) + "\"; this tool reads \"" + LOG_FORMAT + "\"."] };
    var log = blankLog();
    log.station = { name: str((data.station || {}).name), lgu: str((data.station || {}).lgu) };
    if (data.standard) {
      var r = parseStandardSet(JSON.stringify(data.standard));
      if (!r.set) { r.errors.forEach(function (e) { errors.push("standard: " + e); }); }
      else {
        log.standard = r.set;
        // restore the operator's confirmations, which parseStandardSet deliberately drops
        var by = {}; (data.standard.parameters || []).forEach(function (p) { if (p && p.id) by[str(p.id)] = p; });
        log.standard.parameters.forEach(function (p) {
          var o = by[p.id]; if (!o) return;
          p.limit.confirmed = bool((o.limit || {}).confirmed);
          p.frequency.confirmed = bool((o.frequency || {}).confirmed);
        });
      }
    }
    (Array.isArray(data.validities) ? data.validities : []).forEach(function (v, i) {
      var f = normFrequency(v, "validities[" + i + "]", errors);
      log.validities.push({ id: str(v.id) || "v" + i, label: str(v.label), every: f.every, unit: f.unit, source: f.source, confirmed: bool(v.confirmed) });
    });
    ["permits", "cards"].forEach(function (key) {
      (Array.isArray(data[key]) ? data[key] : []).forEach(function (rec, i) {
        var where = key + "[" + i + "]";
        ["issued", "expiry"].forEach(function (k) {
          if (str(rec[k]) && toDay(rec[k]) === null) errors.push(where + ": " + k + " \"" + str(rec[k]) + "\" is not a date in YYYY-MM-DD form.");
        });
        var out = {
          id: str(rec.id) || key + i, reference: str(rec.reference),
          issued: str(rec.issued), expiry: str(rec.expiry), validityId: str(rec.validityId), note: str(rec.note)
        };
        if (key === "permits") { out.kind = str(rec.kind) || "permit"; out.name = str(rec.name); out.lgu = str(rec.lgu); }
        else out.holderLabel = str(rec.holderLabel);
        log[key].push(out);
      });
    });
    (Array.isArray(data.tests) ? data.tests : []).forEach(function (t, i) {
      var where = "tests[" + i + "]";
      var kind = str(t.kind) || "value";
      if (RESULT_KINDS.indexOf(kind) < 0) { errors.push(where + ": kind is \"" + kind + "\"; expected " + RESULT_KINDS.join(", ") + "."); kind = "value"; }
      if (toDay(t.performed) === null) errors.push(where + ": performed \"" + str(t.performed) + "\" is not a date in YYYY-MM-DD form.");
      log.tests.push({
        id: str(t.id) || "t" + i, paramId: str(t.paramId), performed: str(t.performed), recorded: str(t.recorded),
        lab: str(t.lab), kind: kind, value: str(t.value), unit: str(t.unit), reportRef: str(t.reportRef), note: str(t.note)
      });
    });
    var w = Number((data.prefs || {}).warnDays);
    log.prefs.warnDays = isFinite(w) && w >= 0 ? Math.round(w) : 30;
    if (errors.length) return { log: null, errors: errors };
    return { log: log, errors: [] };
  }

  /* ---------- assessment ---------- */

  function hasLimit(l) {
    if (!l) return false;
    if (l.direction === "range") return l.low !== "" || l.high !== "";
    return l.value !== "";
  }

  function limitText(l) {
    if (!hasLimit(l)) return "no limit value loaded";
    var u = l.unit ? " " + l.unit : "";
    if (l.direction === "max") return "not more than " + l.value + u;
    if (l.direction === "min") return "at least " + l.value + u;
    var lo = l.low === "" ? "(no low)" : l.low, hi = l.high === "" ? "(no high)" : l.high;
    return "between " + lo + " and " + hi + u;
  }

  function stamp(set) {
    if (!set) return "no standard loaded";
    var bits = [set.standard || "(standard not named)"];
    if (set.edition) bits.push(set.edition);
    if (set.retrieved) bits.push("copied " + set.retrieved);
    return bits.join(" · ");
  }

  function sourceText(p) {
    var s = str(p && p.source);
    return s ? s : "no source note recorded";
  }

  /* One test against one parameter. Names the result, the limit, its source and whether
     the limit is confirmed — every time. */
  function assessResult(param, test, set) {
    var l = param.limit, conf = !!l.confirmed;
    var who = stamp(set);
    var base = { confirmed: conf, limitText: limitText(l), source: sourceText(l), stamp: who };

    if (!test) return mk("never-tested", "bad", "No test recorded for " + param.name + ". Limit: " + limitText(l) + " (" + who + "; source: " + sourceText(l) + "; limit " + (conf ? "confirmed by operator" : "UNCONFIRMED") + "). No test recorded is not a pass.");

    var resultText;
    if (test.kind === "lab-within") resultText = "lab report states the result is within the limit";
    else if (test.kind === "lab-exceeds") resultText = "lab report states the result exceeds the limit";
    else resultText = (test.value === "" ? "(no value entered)" : test.value) + (test.unit ? " " + test.unit : "");

    var tail = " · limit " + limitText(l) + " (" + who + "; source: " + sourceText(l) + "; limit " + (conf ? "confirmed by operator" : "UNCONFIRMED — verdict cannot be relied on") + ")";

    if (test.kind === "lab-exceeds") return mk("failed", "bad", "FAIL as stated by the laboratory: " + resultText + tail);
    if (test.kind === "lab-within") return mk("lab-stated", "warn", "Not assessed by this tool — recorded from the laboratory's own conclusion: " + resultText + tail);

    var r = parseDec(test.value);
    if (!r) return mk("unassessable", "warn", "Cannot assess: result \"" + (test.value || "") + "\" is not a plain decimal number this tool can compare" + tail);
    if (!hasLimit(l)) return mk("unassessable", "warn", "Cannot assess: result " + resultText + " · no limit value is loaded for " + param.name + " (" + who + "). Not in this tool's data — this is not a pass.");
    if (l.unit && test.unit && l.unit !== test.unit) return mk("unassessable", "warn", "Cannot assess: result is in " + test.unit + " but the limit is in " + l.unit + " — convert the result before recording it" + tail);

    var out = false, hi, lo;
    if (l.direction === "max") { hi = parseDec(l.value); out = hi && cmpDec(r, hi) > 0; }
    else if (l.direction === "min") { lo = parseDec(l.value); out = lo && cmpDec(r, lo) < 0; }
    else {
      lo = l.low === "" ? null : parseDec(l.low); hi = l.high === "" ? null : parseDec(l.high);
      out = (lo && cmpDec(r, lo) < 0) || (hi && cmpDec(r, hi) > 0);
    }
    // A result outside the limit flags whether or not the limit is confirmed: flagging is never the unsafe direction.
    if (out) return mk("failed", "bad", "FAIL: result " + resultText + " is outside the limit" + tail);
    if (!conf) return mk("unconfirmed", "warn", "Within an UNCONFIRMED limit — not a pass: result " + resultText + tail);
    return mk("passed", "ok", "Within limit: result " + resultText + tail);

    function mk(state, severity, line) {
      base.state = state; base.severity = severity; base.line = line; base.resultText = resultText || "";
      return base;
    }
  }

  function testsFor(log, paramId) {
    return (log.tests || []).filter(function (t) { return t.paramId === paramId && toDay(t.performed) !== null; })
      .sort(function (a, b) { return toDay(a.performed) - toDay(b.performed); });
  }

  /* Due state. A parameter with no frequency is NEVER "current": it is "no frequency set". */
  function dueState(param, history, todayDay, warnDays) {
    var f = param.frequency, latest = history.length ? history[history.length - 1] : null;
    var out = { state: "", dueDate: "", days: 0, weekend: false, weekdayName: "", text: "", early: null, frequencyText: intervalText(f), frequencyConfirmed: !!f.confirmed, frequencySource: sourceText(f) };
    if (!f.every || UNITS.indexOf(f.unit) < 0) {
      out.state = "no-frequency";
      out.text = "No frequency set for " + param.name + " — this tool cannot say whether a test is due. Enter the required interval and its source.";
      return out;
    }
    if (!latest) {
      out.state = "never-tested";
      out.text = "Never tested. Required " + intervalText(f) + " (source: " + sourceText(f) + "; interval " + (f.confirmed ? "confirmed by operator" : "UNCONFIRMED") + ").";
      return out;
    }
    var due = addInterval(toDay(latest.performed), f.every, f.unit);
    out.dueDate = fromDay(due);
    out.weekend = isWeekend(due);
    out.weekdayName = weekdayName(due);

    // Was the latest test done before it was due? Honest either way; the next due date runs from the date performed.
    if (history.length > 1) {
      var prevDue = addInterval(toDay(history[history.length - 2].performed), f.every, f.unit);
      var d = prevDue - toDay(latest.performed);
      if (d > 0) out.early = d;
    }

    if (todayDay > due) { out.state = "overdue"; out.days = todayDay - due; out.text = "OVERDUE by " + out.days + " day" + (out.days === 1 ? "" : "s") + " — was due " + out.dueDate + "."; }
    else if (todayDay === due) { out.state = "due-today"; out.days = 0; out.text = "Due today (" + out.dueDate + ")."; }
    else {
      out.days = due - todayDay;
      out.state = out.days <= warnDays ? "due-soon" : "current";
      out.text = "Next test due " + out.dueDate + " (in " + out.days + " day" + (out.days === 1 ? "" : "s") + ").";
    }
    if (out.weekend && out.state !== "overdue") out.text += " That date is a " + out.weekdayName + " — laboratories may be closed, so collect earlier.";
    if (out.early) out.text += " Last test was performed " + out.early + " day" + (out.early === 1 ? "" : "s") + " before it was due; the next due date runs from the date it was performed.";
    return out;
  }

  var WORST = ["failed", "never-tested", "overdue", "no-frequency", "unassessable", "unconfirmed", "current"];

  function paramStatus(param, log, todayDay, warnDays, set) {
    var history = testsFor(log, param.id);
    var latest = history.length ? history[history.length - 1] : null;
    var assess = assessResult(param, latest, set);
    var due = dueState(param, history, todayDay, warnDays);
    var blockers = [];

    var cat;
    if (assess.state === "failed") cat = "failed";
    else if (!latest) cat = "never-tested";
    else if (due.state === "overdue" || due.state === "due-today") cat = "overdue";
    else if (due.state === "no-frequency") cat = "no-frequency";
    else if (assess.state === "unassessable" || assess.state === "lab-stated") cat = "unassessable";
    else if (assess.state === "unconfirmed" || !param.frequency.confirmed) cat = "unconfirmed";
    else cat = "current";

    if (assess.state === "failed") blockers.push(param.name + ": result outside the limit.");
    if (!latest) blockers.push(param.name + ": never tested.");
    if (due.state === "overdue") blockers.push(param.name + ": test overdue by " + due.days + " day" + (due.days === 1 ? "" : "s") + ".");
    if (due.state === "due-today") blockers.push(param.name + ": test due today.");
    if (due.state === "no-frequency") blockers.push(param.name + ": no test frequency set.");
    if (!param.limit.confirmed) blockers.push(param.name + ": limit not confirmed against your copy of the standard.");
    if (param.frequency.every && !param.frequency.confirmed) blockers.push(param.name + ": test frequency not confirmed.");
    if (assess.state === "unassessable") blockers.push(param.name + ": latest result could not be assessed.");
    if (assess.state === "lab-stated") blockers.push(param.name + ": latest result recorded from the laboratory's conclusion, not assessed here.");

    return { param: param, history: history, latest: latest, assess: assess, due: due, category: cat, blockers: blockers };
  }

  /* ---------- permits and health cards ---------- */

  function findValidity(log, id) {
    var all = log.validities || [];
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  /* Never renders "0 days left": an expiry that is today is the last valid day, and a past
     expiry reads as elapsed days. */
  function validityStatus(rec, log, todayDay, warnDays, what) {
    var v = findValidity(log, rec.validityId);
    var out = {
      state: "", days: 0, expiry: "", derived: false, weekend: false, weekdayName: "", text: "", blockers: [],
      validity: v, validityText: v ? intervalText(v) : "", validityConfirmed: !!(v && v.confirmed),
      validitySource: v ? sourceText(v) : "no source note recorded"
    };
    var exp = toDay(rec.expiry);
    if (exp === null && str(rec.expiry)) {
      out.state = "no-expiry";
      out.text = "Expiry date \"" + rec.expiry + "\" is not a date in YYYY-MM-DD form — this " + what + " cannot be checked.";
      out.blockers.push(label(rec, what) + ": expiry date unreadable.");
      return out;
    }
    if (exp === null) {
      var iss = toDay(rec.issued);
      if (iss !== null && v && v.every) {
        exp = addInterval(iss, v.every, v.unit);
        out.derived = true;
      } else {
        out.state = "no-expiry";
        out.text = "No expiry recorded for this " + what + ", and none can be worked out (needs the issue date plus a validity period). Not checked — this is not \"valid\".";
        out.blockers.push(label(rec, what) + ": no expiry recorded.");
        return out;
      }
    }
    out.expiry = fromDay(exp);
    out.weekend = isWeekend(exp);
    out.weekdayName = weekdayName(exp);
    var how = out.derived
      ? "Derived: issue date " + rec.issued + " plus " + intervalText(v) + " (source: " + sourceText(v) + "; period " + (v.confirmed ? "confirmed by operator" : "UNCONFIRMED") + "). The date printed on the document governs."
      : "Expiry as recorded from the document.";

    if (todayDay > exp) {
      out.state = "expired";
      out.days = todayDay - exp;
      out.text = "EXPIRED on " + out.expiry + " — " + out.days + " day" + (out.days === 1 ? "" : "s") + " ago. " + how;
      out.blockers.push(label(rec, what) + ": expired " + out.days + " day" + (out.days === 1 ? "" : "s") + " ago.");
    } else if (todayDay === exp) {
      out.state = "last-day";
      out.days = 0;
      out.text = "Last valid day is today (" + out.expiry + "). " + how;
      out.blockers.push(label(rec, what) + ": last valid day is today.");
    } else {
      out.days = exp - todayDay;
      out.state = out.days <= warnDays ? "expiring" : "valid";
      out.text = "Valid to " + out.expiry + " — " + out.days + " day" + (out.days === 1 ? "" : "s") + " left. " + how;
      if (out.weekend) out.text += " That date falls on a " + out.weekdayName + " — offices may be closed, so renew before the weekend.";
    }
    if (out.derived && !(v && v.confirmed)) out.blockers.push(label(rec, what) + ": expiry is derived from an unconfirmed validity period.");
    if (v && v.every && !v.confirmed) out.blockers.push((v.label || "validity period") + ": not confirmed.");
    return out;
  }

  function label(rec, what) {
    if (rec.holderLabel !== undefined) return "Health card " + (rec.reference || "(no reference)") + " [" + (rec.holderLabel || "unlabelled") + "]";
    return (rec.name || what) + (rec.reference ? " " + rec.reference : "");
  }

  /* ---------- the board ---------- */

  function review(log, today) {
    var todayDay = toDay(today);
    if (todayDay === null) return { ok: false, error: "Today's date \"" + today + "\" is not a date in YYYY-MM-DD form; nothing was assessed." };
    var warnDays = (log.prefs && isFinite(Number(log.prefs.warnDays))) ? Math.round(Number(log.prefs.warnDays)) : 30;
    var set = log.standard;
    var out = {
      ok: true, today: today, stamp: stamp(set), warnDays: warnDays,
      standardLoaded: !!set,
      params: [], counts: { failed: 0, "never-tested": 0, overdue: 0, "no-frequency": 0, unassessable: 0, unconfirmed: 0, current: 0 },
      // counts[] puts each parameter in its worst category only; totals[] counts the
      // structural gaps across every parameter, so a never-tested row with no frequency
      // cannot leave the "no frequency set" tile reading zero.
      totals: { noFrequency: 0, limitUnconfirmed: 0, frequencyUnconfirmed: 0, noLimitValue: 0 },
      permits: [], cards: [],
      permitCounts: { expired: 0, "last-day": 0, expiring: 0, "no-expiry": 0, valid: 0 },
      cardCounts: { expired: 0, "last-day": 0, expiring: 0, "no-expiry": 0, valid: 0 },
      blockers: [], headline: "", headlineState: ""
    };

    if (!set) {
      out.headlineState = "no-standard";
      out.headline = "No standard loaded — nothing assessed.";
      out.blockers.push("No parameter set is loaded: this tool knows no parameters and no limits until you load your own copy of the standard.");
    } else if (!set.parameters.length) {
      out.blockers.push("The loaded parameter set has no parameters in it: nothing is being watched.");
    }

    (set ? set.parameters : []).forEach(function (p) {
      var s = paramStatus(p, log, todayDay, warnDays, set);
      out.params.push(s);
      out.counts[s.category]++;
      if (s.due.state === "no-frequency") out.totals.noFrequency++;
      if (!p.limit.confirmed) out.totals.limitUnconfirmed++;
      if (p.frequency.every && !p.frequency.confirmed) out.totals.frequencyUnconfirmed++;
      if (!hasLimit(p.limit)) out.totals.noLimitValue++;
      s.blockers.forEach(function (b) { out.blockers.push(b); });
    });

    (log.permits || []).forEach(function (r) {
      var s = validityStatus(r, log, todayDay, warnDays, "permit");
      out.permits.push({ rec: r, status: s });
      out.permitCounts[s.state]++;
      s.blockers.forEach(function (b) { out.blockers.push(b); });
    });
    (log.cards || []).forEach(function (r) {
      var s = validityStatus(r, log, todayDay, warnDays, "health card");
      out.cards.push({ rec: r, status: s });
      out.cardCounts[s.state]++;
      s.blockers.forEach(function (b) { out.blockers.push(b); });
    });
    if (!(log.permits || []).length) out.blockers.push("No permit recorded: an LGU sanitary permit and a business/mayor's permit are not on this board at all.");
    if (!(log.cards || []).length) out.blockers.push("No operator health card recorded: no card is on this board at all.");

    // de-duplicate repeated validity-period blockers
    var seen = {}; out.blockers = out.blockers.filter(function (b) { if (seen[b]) return false; seen[b] = true; return true; });

    if (out.headlineState !== "no-standard") {
      if (out.blockers.length) {
        out.headlineState = "blocked";
        out.headline = "Not verifiable — " + out.blockers.length + " blocking item" + (out.blockers.length === 1 ? "" : "s") + " on " + today + ".";
      } else {
        out.headlineState = "clear";
        out.headline = "No blocking items in this log on " + today + ". This tool does not certify anything: only your LGU and an accredited laboratory can.";
      }
    }
    return out;
  }

  var api = {
    STD_FORMAT: STD_FORMAT, LOG_FORMAT: LOG_FORMAT, UNITS: UNITS, DIRECTIONS: DIRECTIONS,
    RESULT_KINDS: RESULT_KINDS, GROUPS: GROUPS,
    toDay: toDay, fromDay: fromDay, isWeekend: isWeekend, weekdayName: weekdayName,
    addInterval: addInterval, intervalText: intervalText,
    parseDec: parseDec, cmpDec: cmpDec,
    blankStandardSet: blankStandardSet, blankLog: blankLog, emptyParam: emptyParam,
    parseStandardSet: parseStandardSet, parseLog: parseLog,
    hasLimit: hasLimit, limitText: limitText, stamp: stamp,
    assessResult: assessResult, testsFor: testsFor, dueState: dueState, paramStatus: paramStatus,
    findValidity: findValidity, validityStatus: validityStatus, review: review
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WRS = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
