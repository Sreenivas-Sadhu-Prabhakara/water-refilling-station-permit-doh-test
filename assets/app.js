/* DOM wiring and local storage. All assessment lives in engine.js; this file only renders
   what the engine says and never decides anything about potability itself.

   No fetch, no XHR, no beacon: a file chosen with "Load…" is read with FileReader in this
   browser and goes nowhere else. Health-card records are written to this browser's local
   storage only, and downloaded filenames carry a date, never a worker label. */
(function () {
  "use strict";
  var W = window.WRS;
  var KEY = "omsme-wrs-log-v1";

  var state = W.blankLog();
  var storeError = null;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function todayISO() {
    var d = new Date();
    return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  }

  /* ---------- storage ---------- */

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); storeError = null; }
    catch (e) { storeError = "Could not save to this browser's storage: " + e.message + ". Download your log before closing the tab."; }
    showErrors("log-errors", storeError ? [storeError] : []);
  }

  function restore() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { storeError = "This browser blocked local storage, so nothing will be remembered between visits."; }
    if (!raw) return;
    var r = W.parseLog(raw);
    if (!r.log) {
      // A stored log that will not parse must not quietly become an empty board.
      storeError = "The log saved in this browser could not be read, so it was NOT loaded and nothing has been assessed: " + r.errors.join(" / ");
      return;
    }
    state = r.log;
  }

  /* ---------- small render helpers ---------- */

  function showErrors(id, list) {
    var box = $(id);
    clear(box);
    if (!list || !list.length) { box.hidden = true; return; }
    list.forEach(function (e) { box.appendChild(el("li", null, e)); });
    box.hidden = false;
  }

  function badge(text, tone) { return el("span", "badge" + (tone ? " " + tone : ""), text); }

  var CAT = {
    failed: { label: "Failed", tone: "bad" },
    "never-tested": { label: "Never tested", tone: "bad" },
    overdue: { label: "Overdue", tone: "bad" },
    "no-frequency": { label: "No frequency set", tone: "warn" },
    unassessable: { label: "Not assessed", tone: "warn" },
    unconfirmed: { label: "Unconfirmed", tone: "warn" },
    current: { label: "Tested & current", tone: "ok" }
  };
  var VAL = {
    expired: { label: "Expired", tone: "bad" },
    "last-day": { label: "Last valid day", tone: "bad" },
    "no-expiry": { label: "No expiry recorded", tone: "bad" },
    expiring: { label: "Expiring", tone: "warn" },
    valid: { label: "Valid", tone: "ok" }
  };

  function tile(parent, n, label, tone) {
    var t = el("div", "tile " + (n ? tone : "zero"));
    t.appendChild(el("div", "n", String(n)));
    t.appendChild(el("div", "k", label));
    parent.appendChild(t);
  }

  function removeBtn(label, fn) {
    var b = el("button", "linkbtn", label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }

  function download(name, text) {
    var blob = new Blob([text], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function readFile(input, done) {
    var f = input.files && input.files[0];
    if (!f) return;
    var fr = new FileReader();
    fr.onerror = function () { done(null, ["Could not read that file."]); };
    fr.onload = function () { done(String(fr.result), null); };
    fr.readAsText(f);
    input.value = "";
  }

  /* ---------- board ---------- */

  function renderBoard(r) {
    var h = $("headline"), tiles = $("tiles"), bl = $("blockers");
    clear(tiles); clear(bl);
    h.className = "headline " + (r.ok === false || r.headlineState === "no-standard" || r.headlineState === "blocked" ? "bad" : "ok");
    h.textContent = r.ok === false ? r.error : r.headline;
    $("board-stamp").textContent = "Assessed against: " + r.stamp + (r.ok === false ? "" : " · as at " + r.today + " · warning window " + r.warnDays + " days");
    if (r.ok === false) { $("blocker-count").textContent = ""; return; }

    tile(tiles, r.counts.failed, "Tested & FAILED", "bad");
    tile(tiles, r.counts["never-tested"], "Never tested", "bad");
    tile(tiles, r.counts.overdue, "Overdue", "bad");
    tile(tiles, r.totals.noFrequency, "No frequency set", "warn");
    tile(tiles, r.counts.unassessable, "Not assessed", "warn");
    tile(tiles, r.totals.noLimitValue, "No limit loaded", "warn");
    tile(tiles, r.totals.limitUnconfirmed, "Limits not confirmed", "warn");
    tile(tiles, r.counts.current, "Tested & current", "ok");
    tile(tiles, r.permitCounts.expired + r.permitCounts["last-day"] + r.permitCounts["no-expiry"], "Permits expired / unknown", "bad");
    tile(tiles, r.permitCounts.expiring, "Permits expiring", "warn");
    tile(tiles, r.cardCounts.expired + r.cardCounts["last-day"] + r.cardCounts["no-expiry"], "Health cards expired / unknown", "bad");
    tile(tiles, r.cardCounts.expiring, "Health cards expiring", "warn");

    $("blocker-count").textContent = r.blockers.length ? "(" + r.blockers.length + ")" : "";
    if (!r.blockers.length) {
      bl.appendChild(el("li", "none", "Nothing in this log is blocking. That is not a finding of compliance — it only means this log has no gap in it."));
    } else {
      r.blockers.forEach(function (b) { bl.appendChild(el("li", null, b)); });
    }
  }

  /* ---------- standard + parameters ---------- */

  function renderStandardState() {
    var s = $("std-state");
    clear(s);
    if (!state.standard) {
      s.className = "stdstate";
      s.textContent = "No standard loaded — this tool knows no parameters and no limits, and assesses nothing.";
      return;
    }
    s.className = "stdstate loaded";
    s.appendChild(document.createTextNode(
      state.standard.parameters.length + " parameter" + (state.standard.parameters.length === 1 ? "" : "s") +
      " loaded from your own copy of the standard."));
    var st = el("span", "stamp", W.stamp(state.standard) + (state.standard.sourceTitle ? " · " + state.standard.sourceTitle : ""));
    s.appendChild(st);
  }

  function paramRow(ps) {
    var p = ps.param, cat = CAT[ps.category];
    var box = el("div", "rec " + cat.tone);
    var top = el("div", "top");
    top.appendChild(el("span", "nm", p.name));
    top.appendChild(badge(p.group, null));
    top.appendChild(el("span", "sp"));
    top.appendChild(badge(cat.label, cat.tone));
    box.appendChild(top);

    box.appendChild(el("div", "line" + (ps.assess.severity === "ok" ? "" : " " + ps.assess.severity), ps.assess.line));
    box.appendChild(el("div", "line" + (ps.due.state === "overdue" || ps.due.state === "due-today" ? " bad" : ps.due.state === "no-frequency" || ps.due.state === "never-tested" ? " warn" : ""), ps.due.text));
    if (ps.history.length) {
      var last = ps.history[ps.history.length - 1];
      box.appendChild(el("div", "history", ps.history.length + " result" + (ps.history.length === 1 ? "" : "s") + " recorded · latest performed " + last.performed + (last.lab ? " · " + last.lab : "") + (last.reportRef ? " · report " + last.reportRef : "")));
    }

    var c = el("div", "controls");

    c.appendChild(chk("Limit confirmed against my copy", p.limit.confirmed, function (v) {
      p.limit.confirmed = v; save(); render();
    }));

    var f1 = el("div", "field");
    f1.appendChild(el("label", null, "Test every"));
    var wrap = el("div", "row2 tight");
    var every = el("input"); every.type = "number"; every.min = "1"; every.step = "1"; every.value = p.frequency.every === "" ? "" : p.frequency.every;
    every.addEventListener("change", function () {
      var n = Number(every.value);
      p.frequency.every = (isFinite(n) && n >= 1) ? Math.round(n) : "";
      p.frequency.confirmed = false;        // a changed interval is unconfirmed again
      save(); render();
    });
    var unit = el("select");
    W.UNITS.forEach(function (u) { var o = el("option", null, u); o.value = u; if (p.frequency.unit === u) o.selected = true; unit.appendChild(o); });
    unit.addEventListener("change", function () {
      if (W.UNITS.indexOf(unit.value) < 0) return;
      p.frequency.unit = unit.value; p.frequency.confirmed = false; save(); render();
    });
    wrap.appendChild(every); wrap.appendChild(unit);
    f1.appendChild(wrap);
    c.appendChild(f1);

    var f2 = el("div", "field");
    f2.appendChild(el("label", null, "Where that interval is written"));
    var src = el("input"); src.type = "text"; src.value = p.frequency.source; src.placeholder = "clause, table or office notice";
    src.addEventListener("change", function () { p.frequency.source = src.value.trim(); save(); render(); });
    f2.appendChild(src);
    c.appendChild(f2);

    c.appendChild(chk("Interval confirmed", p.frequency.confirmed, function (v) {
      p.frequency.confirmed = v; save(); render();
    }));

    box.appendChild(c);
    return box;
  }

  function chk(label, on, fn) {
    var l = el("label", "chk");
    var i = el("input"); i.type = "checkbox"; i.checked = !!on;
    i.addEventListener("change", function () { fn(i.checked); });
    l.appendChild(i);
    l.appendChild(document.createTextNode(label));
    return l;
  }

  function renderParams(r) {
    var box = $("params");
    clear(box);
    if (!state.standard) return;
    if (!state.standard.parameters.length) {
      box.appendChild(el("div", "empty", "The loaded set has no parameters in it — nothing is being watched."));
      return;
    }
    box.appendChild(el("h3", null, "Parameters in the loaded set"));
    r.params.forEach(function (ps) { box.appendChild(paramRow(ps)); });
  }

  /* ---------- tests ---------- */

  function renderTestSelect() {
    var sel = $("t-param");
    clear(sel);
    var ph = el("option", null, state.standard && state.standard.parameters.length ? "— choose a parameter —" : "— load a parameter set first —");
    ph.value = "";
    sel.appendChild(ph);
    (state.standard ? state.standard.parameters : []).forEach(function (p) {
      var o = el("option", null, p.name + " (" + p.group + ")");
      o.value = p.id;
      sel.appendChild(o);
    });
  }

  function paramById(id) {
    var ps = state.standard ? state.standard.parameters : [];
    for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i];
    return null;
  }

  function renderTests(r) {
    var box = $("test-list");
    clear(box);
    if (!state.tests.length) {
      box.appendChild(el("div", "empty", "No laboratory result recorded yet. An empty log is not a clean log."));
      return;
    }
    box.appendChild(el("h3", null, "Recorded results"));
    state.tests.slice().sort(function (a, b) { return a.performed < b.performed ? 1 : a.performed > b.performed ? -1 : 0; })
      .forEach(function (t) {
        var p = paramById(t.paramId);
        var a = p ? W.assessResult(p, t, state.standard) : null;
        var row = el("div", "rec " + (a ? a.severity : "warn"));
        var top = el("div", "top");
        top.appendChild(el("span", "nm", p ? p.name : "Unknown parameter \"" + t.paramId + "\""));
        top.appendChild(el("span", "meta", "performed " + t.performed + (t.recorded ? " · recorded " + t.recorded : "")));
        top.appendChild(el("span", "sp"));
        top.appendChild(removeBtn("Remove", function () {
          if (!window.confirm("Remove this result? The parameter goes back to whatever it was before — if this was its only test, back to NEVER TESTED.")) return;
          state.tests = state.tests.filter(function (x) { return x.id !== t.id; });
          save(); render();
        }));
        row.appendChild(top);
        row.appendChild(el("div", "line" + (a && a.severity !== "ok" ? " " + a.severity : ""),
          a ? a.line : "This result is attached to a parameter that is not in the loaded set, so it has not been assessed."));
        var meta = [];
        if (t.lab) meta.push("laboratory: " + t.lab);
        if (t.reportRef) meta.push("report: " + t.reportRef);
        if (meta.length) row.appendChild(el("div", "history", meta.join(" · ")));
        box.appendChild(row);
      });
  }

  /* ---------- validities, permits, cards ---------- */

  function renderValiditySelects() {
    ["p-validity", "c-validity"].forEach(function (id) {
      var sel = $(id), keep = sel.value;
      clear(sel);
      var ph = el("option", null, "— none —"); ph.value = ""; sel.appendChild(ph);
      state.validities.forEach(function (v) {
        var o = el("option", null, (v.label || "(unlabelled)") + " · " + (W.intervalText(v) || "no period"));
        o.value = v.id;
        sel.appendChild(o);
      });
      sel.value = keep;
    });
  }

  function renderValidities() {
    var box = $("validity-list");
    clear(box);
    if (!state.validities.length) {
      box.appendChild(el("div", "empty", "No validity period added. Any permit or card without a printed expiry date cannot be checked until you add one."));
      return;
    }
    box.appendChild(el("h3", null, "Your validity periods"));
    state.validities.forEach(function (v) {
      var row = el("div", "rec " + (v.confirmed ? "ok" : "warn"));
      var top = el("div", "top");
      top.appendChild(el("span", "nm", v.label || "(unlabelled)"));
      top.appendChild(badge(W.intervalText(v) || "no period set", v.confirmed ? "ok" : "warn"));
      top.appendChild(el("span", "sp"));
      top.appendChild(removeBtn("Remove", function () {
        state.validities = state.validities.filter(function (x) { return x.id !== v.id; });
        state.permits.concat(state.cards).forEach(function (rec) { if (rec.validityId === v.id) rec.validityId = ""; });
        save(); render();
      }));
      row.appendChild(top);
      row.appendChild(el("div", "line", "Source: " + (v.source || "no source note recorded") + " · " + (v.confirmed ? "confirmed by you" : "UNCONFIRMED — anything derived from it is marked unconfirmed and blocks the summary")));
      var c = el("div", "controls");
      c.appendChild(chk("I have read this myself and it is current", v.confirmed, function (on) { v.confirmed = on; save(); render(); }));
      row.appendChild(c);
      box.appendChild(row);
    });
  }

  function recordRow(entry, title, meta, onRemove) {
    var s = entry.status, v = VAL[s.state] || { label: s.state, tone: "warn" };
    var row = el("div", "rec " + v.tone);
    var top = el("div", "top");
    top.appendChild(el("span", "nm", title));
    if (meta) top.appendChild(el("span", "meta", meta));
    top.appendChild(el("span", "sp"));
    top.appendChild(badge(v.label, v.tone));
    top.appendChild(removeBtn("Remove", onRemove));
    row.appendChild(top);
    row.appendChild(el("div", "line" + (v.tone === "ok" ? "" : " " + v.tone), s.text));
    return row;
  }

  function renderPermits(r) {
    var box = $("permit-list");
    clear(box);
    if (!r.permits.length) {
      box.appendChild(el("div", "empty", "No permit recorded. Nothing is being watched — an empty list is not a valid permit."));
      return;
    }
    box.appendChild(el("h3", null, "Permits"));
    r.permits.forEach(function (e) {
      box.appendChild(recordRow(e, e.rec.name || "(unnamed permit)",
        [e.rec.reference ? "no. " + e.rec.reference : "", e.rec.lgu, e.rec.issued ? "issued " + e.rec.issued : ""].filter(Boolean).join(" · "),
        function () {
          state.permits = state.permits.filter(function (x) { return x.id !== e.rec.id; });
          save(); render();
        }));
    });
  }

  function renderCards(r) {
    var box = $("card-list");
    clear(box);
    if (!r.cards.length) {
      box.appendChild(el("div", "empty", "No operator health card recorded. Nothing is being watched."));
      return;
    }
    box.appendChild(el("h3", null, "Operator health cards"));
    r.cards.forEach(function (e) {
      box.appendChild(recordRow(e, e.rec.holderLabel || "(unlabelled holder)",
        [e.rec.reference ? "card " + e.rec.reference : "", e.rec.issued ? "issued " + e.rec.issued : ""].filter(Boolean).join(" · "),
        function () {
          state.cards = state.cards.filter(function (x) { return x.id !== e.rec.id; });
          save(); render();
        }));
    });
  }

  /* ---------- render all ---------- */

  function asAt() { return $("today").value || todayISO(); }

  function render() {
    var r = W.review(state, asAt());
    renderBoard(r);
    renderStandardState();
    if (r.ok !== false) {
      renderParams(r);
      renderPermits(r);
      renderCards(r);
    }
    renderTestSelect();
    renderTests(r);
    renderValidities();
    renderValiditySelects();
    if (storeError) showErrors("log-errors", [storeError]);
  }

  /* ---------- wiring ---------- */

  function loadSetText(text) {
    var r = W.parseStandardSet(text);
    if (!r.set) { showErrors("std-errors", ["The parameter set was NOT loaded. Nothing has changed."].concat(r.errors)); return false; }
    showErrors("std-errors", []);
    state.standard = r.set;
    save(); render();
    return true;
  }

  $("dl-template").addEventListener("click", function () {
    download("pnsdw-parameter-set-template.json", JSON.stringify(W.blankStandardSet(), null, 2) + "\n");
  });
  $("load-std").addEventListener("change", function () {
    readFile(this, function (text, errs) {
      if (errs) return showErrors("std-errors", errs);
      loadSetText(text);
    });
  });
  $("paste-std").addEventListener("click", function () { $("paste-wrap").hidden = false; $("paste-box").focus(); });
  $("paste-cancel").addEventListener("click", function () { $("paste-wrap").hidden = true; $("paste-box").value = ""; });
  $("paste-go").addEventListener("click", function () {
    if (loadSetText($("paste-box").value)) { $("paste-wrap").hidden = true; $("paste-box").value = ""; }
  });

  $("t-kind").addEventListener("change", function () {
    $("t-value-wrap").hidden = this.value !== "value";
  });

  $("test-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var errs = [];
    var id = $("t-param").value;
    var p = paramById(id);                                   // unknown selections are refused, not trusted
    if (!id || !p) errs.push("Choose a parameter from the loaded set.");
    var performed = $("t-performed").value;
    if (W.toDay(performed) === null) errs.push("Enter the date the test was performed, as a real date.");
    var kind = $("t-kind").value;
    if (W.RESULT_KINDS.indexOf(kind) < 0) errs.push("Choose how the result was reported.");
    var value = $("t-value").value.trim(), unit = $("t-unit").value.trim();
    if (kind === "value") {
      if (!value) errs.push("Enter the value printed on the report.");
      else if (!W.parseDec(value)) errs.push("\"" + value + "\" is not a plain decimal number. Record the numeric value from the report, or pick one of the two \"laboratory states…\" options so the conclusion is attributed to the laboratory and not to this tool.");
      if (value && !unit) errs.push("Enter the unit the value is printed in.");
    }
    showErrors("test-errors", errs);
    if (errs.length) return;
    state.tests.push({
      id: uid("t"), paramId: id, performed: performed, recorded: todayISO(),
      lab: $("t-lab").value.trim(), kind: kind,
      value: kind === "value" ? value : "", unit: kind === "value" ? unit : "",
      reportRef: $("t-ref").value.trim(), note: ""
    });
    save();
    $("t-value").value = ""; $("t-ref").value = "";
    render();
  });

  $("validity-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var errs = [];
    var label = $("v-label").value.trim();
    var every = Number($("v-every").value);
    var unit = $("v-unit").value;
    if (!label) errs.push("Say what this validity period covers.");
    if (!isFinite(every) || every < 1 || Math.round(every) !== every) errs.push("The period must be a whole number above zero.");
    if (W.UNITS.indexOf(unit) < 0) errs.push("Choose days, weeks, months or years.");
    showErrors("validity-errors", errs);
    if (errs.length) return;
    state.validities.push({ id: uid("v"), label: label, every: Math.round(every), unit: unit, source: $("v-source").value.trim(), confirmed: false });
    save();
    $("v-label").value = ""; $("v-every").value = ""; $("v-source").value = "";
    render();
  });

  function recordDates(issuedId, expiryId, errs) {
    var issued = $(issuedId).value, expiry = $(expiryId).value;
    if (issued && W.toDay(issued) === null) errs.push("The issue date is not a real date.");
    if (expiry && W.toDay(expiry) === null) errs.push("The expiry date is not a real date.");
    return { issued: issued, expiry: expiry };
  }

  $("permit-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var errs = [];
    var name = $("p-name").value.trim();
    if (!name) errs.push("Name the permit.");
    var d = recordDates("p-issued", "p-expiry", errs);
    var vid = $("p-validity").value;
    if (vid && !W.findValidity(state, vid)) errs.push("That validity period is no longer in the list.");
    if (!d.expiry && !(d.issued && vid)) errs.push("Enter the expiry printed on the permit, or an issue date plus a validity period so one can be worked out. Without either, this permit cannot be checked.");
    showErrors("permit-errors", errs);
    if (errs.length) return;
    state.permits.push({
      id: uid("p"), kind: "permit", name: name, lgu: $("p-lgu").value.trim(),
      reference: $("p-ref").value.trim(), issued: d.issued, expiry: d.expiry, validityId: vid, note: ""
    });
    save();
    $("p-name").value = ""; $("p-ref").value = ""; $("p-issued").value = ""; $("p-expiry").value = "";
    render();
  });

  $("card-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var errs = [];
    var holder = $("c-holder").value.trim();
    if (!holder) errs.push("Enter a short label for the card holder (a staff number is enough).");
    var d = recordDates("c-issued", "c-expiry", errs);
    var vid = $("c-validity").value;
    if (vid && !W.findValidity(state, vid)) errs.push("That validity period is no longer in the list.");
    if (!d.expiry && !(d.issued && vid)) errs.push("Enter the expiry printed on the card, or an issue date plus a validity period so one can be worked out. Without either, this card cannot be checked.");
    showErrors("card-errors", errs);
    if (errs.length) return;
    state.cards.push({
      id: uid("c"), holderLabel: holder, reference: $("c-ref").value.trim(),
      issued: d.issued, expiry: d.expiry, validityId: vid, note: ""
    });
    save();
    $("c-holder").value = ""; $("c-ref").value = ""; $("c-issued").value = ""; $("c-expiry").value = "";
    render();
  });

  $("s-name").addEventListener("change", function () { state.station.name = this.value.trim(); save(); });
  $("s-lgu").addEventListener("change", function () { state.station.lgu = this.value.trim(); save(); });
  $("warn-days").addEventListener("change", function () {
    var n = Number(this.value);
    state.prefs.warnDays = (isFinite(n) && n >= 0) ? Math.round(n) : 30;
    this.value = state.prefs.warnDays;
    save(); render();
  });
  $("today").addEventListener("change", render);

  $("dl-log").addEventListener("click", function () {
    download("water-refilling-log-" + asAt() + ".json", JSON.stringify(state, null, 2) + "\n");
  });
  $("load-log").addEventListener("change", function () {
    readFile(this, function (text, errs) {
      if (errs) return showErrors("log-errors", errs);
      var r = W.parseLog(text);
      if (!r.log) return showErrors("log-errors", ["That log was NOT loaded; what is on screen is unchanged."].concat(r.errors));
      if (!window.confirm("Replace everything currently in this browser with the log from that file?")) return;
      state = r.log;
      storeError = null;
      showErrors("log-errors", []);
      save(); fillFields(); render();
    });
  });
  $("print").addEventListener("click", function () { window.print(); });
  $("clear-all").addEventListener("click", function () {
    if (!window.confirm("Erase the standard, every result, every permit and every health card from this browser? This cannot be undone. Download your log first if you want a copy.")) return;
    state = W.blankLog();
    try { localStorage.removeItem(KEY); } catch (e) { /* nothing to remove */ }
    storeError = null;
    showErrors("log-errors", []); showErrors("std-errors", []);
    fillFields(); render();
  });

  function fillFields() {
    $("s-name").value = state.station.name;
    $("s-lgu").value = state.station.lgu;
    $("warn-days").value = state.prefs.warnDays;
    if (!$("today").value) $("today").value = todayISO();
  }

  restore();
  fillFields();
  render();
})();
