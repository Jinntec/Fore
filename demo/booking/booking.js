/**
 * Helpers for the booking demo. Pure functions, exposed as `window.booking` and wrapped
 * by the <fx-function> declarations in index.html.
 *
 * Slots are generated from data/calendar.xml (+ the experts' timezones in data/experts.xml)
 * and are always handled as UTC instants. Display formatting happens in the customer's
 * timezone and language via Intl.
 */

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SUPPORTED = ['en', 'de', 'fr'];
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/* ---------------------------------------------------------------- time helpers */

const dtfCache = new Map();
function dtf(locale, options) {
  const key = `${locale}|${JSON.stringify(options)}`;
  if (!dtfCache.has(key)) {
    let format;
    try {
      format = new Intl.DateTimeFormat(locale, options);
    } catch (e) {
      // e.g. an unknown timezone typed by the user: fall back to UTC
      format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    }
    dtfCache.set(key, format);
  }
  return dtfCache.get(key);
}

function pad(n) {
  return String(n).padStart(2, '0');
}

/** Wall-clock parts of an instant in a timezone. */
function partsIn(ms, tz) {
  const p = {};
  dtf('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  })
    .formatToParts(new Date(ms))
    .forEach(({ type, value }) => {
      p[type] = Number(value);
    });
  return p;
}

function offsetAt(ms, tz) {
  const p = partsIn(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
}

/** The UTC instant at which the wall clock in `tz` shows the given date and time. */
function zonedToUtc(y, m, d, hh, mm, tz) {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let ms = guess - offsetAt(guess, tz);
  ms = guess - offsetAt(ms, tz); // second pass for instants close to a DST change
  return ms;
}

/** `YYYY-MM-DD` of an instant in a timezone. */
function dateKey(ms, tz) {
  const p = partsIn(ms, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Minimal ISO-8601 duration (PnW, PnD, PTnH, PTnM) in milliseconds. */
function parseDuration(str, fallback) {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec((str || '').trim());
  if (!m) return fallback;
  const [, w = 0, d = 0, h = 0, min = 0] = m;
  return (Number(w) * 7 + Number(d)) * DAY + Number(h) * HOUR + Number(min) * MINUTE;
}

function parseTime(str) {
  const [h, m] = str.split(':').map(Number);
  return h * 60 + (m || 0);
}

function nowMs() {
  const override = new URLSearchParams(window.location.search).get('now');
  const t = override ? Date.parse(override) : NaN;
  return Number.isNaN(t) ? Date.now() : t;
}

/* ---------------------------------------------------------------- data access */

function rootOf(form, instanceId) {
  const ctx = form.getModel().getInstance(instanceId).getDefaultContext();
  return ctx.documentElement || ctx;
}

function kids(el, name) {
  return [...el.children].filter(c => c.localName === name);
}

function expertTimezone(expert) {
  return kids(expert, 'timezone')[0]?.textContent.trim() || 'UTC';
}

/* ---------------------------------------------------------------- slot generation */

function weekdayNames(attr) {
  return (attr || '').toLowerCase().split(/\s+/).filter(Boolean);
}

/** Time ranges (minutes since midnight) an expert is open on a local date. */
function rangesFor(cal, expert, y, m, d, weekday, key) {
  const id = expert.getAttribute('id');
  const own = kids(cal, 'availability').find(a => a.getAttribute('expert') === id);
  const template = own || kids(cal, 'default-availability')[0];
  const ranges = [];
  const exceptions = kids(kids(cal, 'exceptions')[0] || cal, 'closed');
  const applies = el => !el.hasAttribute('expert') || el.getAttribute('expert') === id;
  const covers = el => {
    const from = el.getAttribute('date');
    const to = el.getAttribute('to') || from;
    return from <= key && key <= to;
  };

  if (!exceptions.some(el => applies(el) && covers(el))) {
    kids(template || cal, 'day').forEach(day => {
      if (weekdayNames(day.getAttribute('name')).includes(weekday)) {
        ranges.push([parseTime(day.getAttribute('from')), parseTime(day.getAttribute('to'))]);
      }
    });
  }
  kids(kids(cal, 'exceptions')[0] || cal, 'open').forEach(el => {
    if (applies(el) && covers(el)) {
      ranges.push([parseTime(el.getAttribute('from')), parseTime(el.getAttribute('to'))]);
    }
  });
  return ranges;
}

const slotCache = { key: '', slots: [] };

/** All bookable slots for all experts: `[{expert, start}]`, `start` in epoch ms (UTC). */
function allSlots(form) {
  const cal = rootOf(form, 'calendar');
  const experts = rootOf(form, 'experts');
  const now = nowMs();
  const key = `${new XMLSerializer().serializeToString(cal)}|${new XMLSerializer().serializeToString(
    experts,
  )}|${Math.floor(now / MINUTE)}`;
  if (slotCache.key === key) return slotCache.slots;

  const settings = kids(cal, 'settings')[0];
  const duration = Number(settings?.getAttribute('duration') || 60) * MINUTE;
  const step = Number(settings?.getAttribute('step') || 30) * MINUTE;
  const buffer = Number(settings?.getAttribute('buffer') || 0) * MINUTE;
  const lead = parseDuration(settings?.getAttribute('lead-time'), 0);
  const horizon = parseDuration(settings?.getAttribute('horizon'), 56 * DAY);
  const booked = kids(cal, 'booked').map(b => ({
    expert: b.getAttribute('expert'),
    start: Date.parse(b.getAttribute('start')),
  }));

  const slots = [];
  kids(experts, 'expert').forEach(expert => {
    const id = expert.getAttribute('id');
    const tz = expertTimezone(expert);
    const today = partsIn(now, tz);
    const days = Math.ceil(horizon / DAY) + 1;
    for (let i = 0; i < days; i += 1) {
      const date = new Date(Date.UTC(today.year, today.month - 1, today.day + i));
      const [y, m, d] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
      const localKey = `${y}-${pad(m)}-${pad(d)}`;
      rangesFor(cal, expert, y, m, d, WEEKDAYS[date.getUTCDay()], localKey).forEach(
        ([from, to]) => {
          for (let t = from; t + duration / MINUTE <= to; t += step / MINUTE) {
            const start = zonedToUtc(y, m, d, Math.floor(t / 60), t % 60, tz);
            const clash = booked.some(
              b => b.expert === id && Math.abs(b.start - start) < duration + buffer,
            );
            if (start >= now + lead && start < now + horizon && !clash) {
              slots.push({ expert: id, start });
            }
          }
        },
      );
    }
  });
  // two ranges may overlap — keep each (expert, start) once
  const seen = new Set();
  slotCache.slots = slots
    .filter(s => !seen.has(`${s.expert}|${s.start}`) && seen.add(`${s.expert}|${s.start}`))
    .sort((a, b) => a.start - b.start);
  slotCache.key = key;
  return slotCache.slots;
}

function matching(form, ids) {
  const wanted = new Set((ids || '').split(/\s+/).filter(Boolean));
  return allSlots(form).filter(s => wanted.has(s.expert));
}

/* ---------------------------------------------------------------- exposed XPath functions */

function firstDay(lang) {
  try {
    const info = new Intl.Locale(lang).getWeekInfo?.() || new Intl.Locale(lang).weekInfo;
    return info ? info.firstDay % 7 : 1; // 7 (Sunday) -> 0
  } catch (e) {
    return 1;
  }
}

const booking = {
  /** UI string for a key; falls back to 'en', then to the key itself. */
  t(form, key, lang) {
    const strings = kids(rootOf(form, 'i18n'), 'lang');
    const find = code =>
      kids(strings.find(l => l.getAttribute('code') === code) || document.createElement('i'), 's').find(
        s => s.getAttribute('key') === key,
      );
    return (find(lang) || find('en'))?.textContent.trim() || key;
  },

  /** `?lang=` if it names a supported language, else the browser language, else 'en'. */
  initialLang() {
    const wanted = (new URLSearchParams(window.location.search).get('lang') || '')
      .slice(0, 2)
      .toLowerCase();
    if (SUPPORTED.includes(wanted)) return wanted;
    const l = (navigator.language || 'en').slice(0, 2).toLowerCase();
    return SUPPORTED.includes(l) ? l : 'en';
  },

  /** Keeps `?lang=` in the address bar in step with the selection (no reload, other params kept). */
  syncLangParam(lang) {
    const url = new URL(window.location.href);
    if (url.searchParams.get('lang') !== lang) {
      url.searchParams.set('lang', lang);
      window.history.replaceState(window.history.state, '', url);
    }
    return lang;
  },

  browserTz() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  },

  validTz(tz) {
    try {
      Intl.DateTimeFormat('en', { timeZone: tz });
      return true;
    } catch (e) {
      return false;
    }
  },

  /** `YYYY-MM-DD` for today in tz. */
  today(tz) {
    return dateKey(nowMs(), tz);
  },

  hash() {
    return window.location.hash;
  },

  /** Cells of a 6x7 month grid: `YYYY-MM-DD|day|inMonth|slotCount`. */
  monthGrid(form, year, month, lang, tz, ids) {
    const counts = {};
    matching(form, ids).forEach(s => {
      const k = dateKey(s.start, tz);
      counts[k] = (counts[k] || 0) + 1;
    });
    const first = new Date(Date.UTC(year, month - 1, 1));
    const lead = (first.getUTCDay() - firstDay(lang) + 7) % 7;
    const cells = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(Date.UTC(year, month - 1, 1 - lead + i));
      const key = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
      cells.push(`${key}|${d.getUTCDate()}|${d.getUTCMonth() + 1 === month ? 1 : 0}|${counts[key] || 0}`);
    }
    return cells;
  },

  weekdayNames(lang) {
    const start = firstDay(lang);
    return Array.from({ length: 7 }, (_, i) =>
      // 2023-01-01 was a Sunday
      dtf(lang, { weekday: 'short', timeZone: 'UTC' }).format(
        new Date(Date.UTC(2023, 0, 1 + ((start + i) % 7))),
      ),
    );
  },

  monthLabel(year, month, lang) {
    return dtf(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(Date.UTC(year, month - 1, 1)),
    );
  },

  /** Expert ids with at least one slot on a (customer-local) day. */
  dayExperts(form, ids, day, tz) {
    return [...new Set(matching(form, ids).filter(s => dateKey(s.start, tz) === day).map(s => s.expert))];
  },

  /** Slots of one expert on a day as `expert|ISO|label`. */
  daySlots(form, expert, day, tz, lang) {
    const fmt = dtf(lang, { hour: 'numeric', minute: '2-digit', timeZone: tz });
    return matching(form, expert)
      .filter(s => dateKey(s.start, tz) === day)
      .map(s => `${s.expert}|${new Date(s.start).toISOString()}|${fmt.format(new Date(s.start))}`);
  },

  /** style: 'full' (weekday, date, time, zone) | 'date' | 'time' */
  formatDate(iso, lang, tz, style) {
    if (!iso) return '';
    const options = {
      full: {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      },
      date: { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' },
      time: { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' },
    }[style || 'full'];
    return dtf(lang, { ...options, timeZone: tz }).format(new Date(iso));
  },

  /** Local date heading for a `YYYY-MM-DD` key. */
  formatDay(day, lang) {
    if (!day) return '';
    const [y, m, d] = day.split('-').map(Number);
    return dtf(lang, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(y, m - 1, d)));
  },

  formatPrice(amount, currency, lang) {
    return new Intl.NumberFormat(lang, { style: 'currency', currency }).format(Number(amount));
  },
};

window.booking = booking;
export default booking;
