# Water-refilling station permit & DOH test log

One alert board for a Philippine water-refilling station: every required potability test
with its due date and its laboratory result, the LGU sanitary and business permits, and
operator health cards — with **never-tested** and **overdue** counted as their own
categories instead of disappearing into a green tick. Part of the **Open MSME** family of
free tools for micro and small businesses in India and the Philippines.

Live tool: <https://sreenivas-sadhu-prabhakara.github.io/water-refilling-station-permit-doh-test/>

## What it does

- **Loads the parameter set from your own copy of the standard.** The tool ships no
  parameters and no limit values — see "What it refuses to do" below. Every row you load
  is stamped with the standard and edition it came from, and that stamp appears on every
  verdict.
- **Assesses each laboratory result against its limit** as an exact decimal, so a result
  sitting exactly on the boundary compares as equal rather than drifting over it. The
  verdict always names the result, the limit, the source note you recorded for that limit,
  and whether you have confirmed it.
- **Schedules the next test** from the date the last one was *performed* plus the interval
  you entered. A test done early is marked as early; a due date landing on a Saturday or
  Sunday says so.
- **Tracks permits and operator health cards** by the expiry printed on the document. If
  that is blank, the board works one out from the issue date plus a validity period you
  entered, and says plainly that it was derived and from what.
- **Counts the gaps.** Tested-and-failed, never-tested, overdue, no-frequency-set, no limit
  loaded, limits not confirmed, not assessed, tested-and-current, permits and cards expired
  or expiring — each is its own tile, each with a number.
- Everything stays in your browser. No account, no upload, no network call of any kind.

## Who it's for

Water-refilling stations and small purified or alkaline water sellers anywhere in the
Philippines, where a missed potability test, a failed one nobody chased, or a lapsed
sanitary permit closes the shop — and where the whole schedule usually lives in somebody's
memory.

## The named rules it implements

| Instrument | What this tool does with it | What it does **not** do |
|---|---|---|
| **DOH Philippine National Standards for Drinking Water (PNSDW)** — the Department of Health standard that sets the bacteriological and physico-chemical parameters for drinking water, their limits and testing requirements | Gives you a place to load **your own copy** of the parameter set, stamp every row with the standard and edition you copied it from, record laboratory results against it, and flag anything outside a limit | Reproduces **no parameter, no limit value and no test frequency** — not even as an example file |
| **LGU sanitary permit** for a water-refilling station (issued by the city or municipal health office) | Tracks the permit by number and expiry, warns ahead of the window you choose, and reports an expired permit with the days elapsed | Quotes no fee, no validity period, no renewal deadline and no penalty — these differ by LGU, so you enter them with your source |
| **LGU business / mayor's permit** | Same tracking | Same |
| **Health certificate ("health card") for food and water handlers**, issued by the local health office | Tracks each card by holder label, card reference and expiry only | Stores no diagnosis, no test result and no medical condition; quotes no validity period |

Nothing you load is treated as verified until you tick *confirmed* against your own copy.
Until then every verdict that depends on it is marked **UNCONFIRMED** and the station
summary is blocked.

## Install and run

It is a static page — no build step, no dependencies, no network calls. Serve the folder
and open it in a browser:

```sh
python3 -m http.server 20622
```

Then visit <http://localhost:20622/>. Opening `index.html` directly works too.

Tests (Node 18+, no dependencies):

```sh
node --test
```

## Where your data lives, and who can read it

In **this browser's local storage, for this site, on this computer only**, plus whatever
you save with "Download my log". There is no server, no account and no sync.

That store can be read by:

- **anyone who can open this browser profile on this computer** — there is no password on
  it;
- **anyone with administrator access to the machine**, or to an unencrypted backup or disk
  image of it;
- **anyone you hand a downloaded log file to**.

Health-card records are health information about named workers, so the tool keeps the
minimum: a holder **label** (use a staff number if you can), the **card reference** and the
**expiry date**. There is no field for a diagnosis, a test result or a medical condition.
Downloaded files are named by date only — `water-refilling-log-2026-12-15.json` — never by
a worker's name or label. Nothing is logged anywhere else, because there is nowhere else.

If the shop computer is shared, keep downloads somewhere only you can read, and use "Erase
everything" before handing the machine on.

## The file layout is this tool's own

The parameter-set file and the log file this tool reads and writes use **this tool's own
working layout**. They are **not** a DOH or LGU prescribed form, and nothing you export
from here is a submission to anybody. If you have to file or present something, use the
form the office gives you. The layout is defined in exactly one place —
[`assets/engine.js`](assets/engine.js), in `STD_FORMAT`, `LOG_FORMAT` and the blank
templates — and is described in the tool itself under "What the parameter-set file must
contain".

There is no example parameter file in this repository on purpose: a plausible-looking
example limit is the one that gets copied into a real station's set. Download the blank
template from the tool and fill it from the standard in your hands.

## Scope and accuracy — what it does NOT do

- It does **not** tell you which parameters to test, what the limits are, or how often.
  Those come from the PNSDW and from your city or municipality. This tool reproduces none
  of them and will assess nothing until you load your own.
- It does **not** certify anything. It will never say you are compliant, permitted or that
  your water is potable. Only your LGU and a DOH-accredited laboratory can.
- A result it cannot compare — "absent", "<1.1", a value in a different unit from the
  limit — is reported as **not assessed**, never as a pass. A parameter with no limit
  loaded reports "not in this tool's data", never "no problem found".
- It quotes no fee, penalty, validity period, test frequency or deadline, and invents none.
- It makes no network calls, so nothing syncs between devices, branches or staff phones. A
  log on this computer is a log on this computer.
- It is a reminder board and a result register, not a laboratory information system and not
  a record of regulatory standing.

## Testing packaged water in India instead?

Different regime entirely — a BIS licence and IS testing rather than DOH PNSDW and an LGU
sanitary permit. See the sibling Open MSME tool
[BIS packaged-water ISI compliance & test tracker](https://sreenivas-sadhu-prabhakara.github.io/bis-packaged-water-isi-compliance-test/).
This tool covers the **Philippine** side only.

MIT licensed. Part of [Open MSME](https://sreenivas-sadhu-prabhakara.github.io/openmsme/).
