// Dates in the app's language. Chrome and other Chromium browsers ship without Basque locale data, so Intl falls back
// to English ("Mon, Dec 7", "01:05 PM") in a Basque UI. For a language the browser lacks, AcroLog formats the date
// itself with the CLDR short names below and a 24-hour clock. Browsers that know the language use Intl as before.
const NAMES = {
  eu: {
    months: ["urt.", "ots.", "mar.", "api.", "mai.", "eka.", "uzt.", "abu.", "ira.", "urr.", "aza.", "abe."],
    days: ["ig.", "al.", "ar.", "az.", "og.", "or.", "lr."], // Sunday first, as Date.getDay()
    // CLDR order (year month day, weekday), without its "7(a)" suffix
    day: ({ y, m, d, wd }) => [y, m, d].filter(Boolean).join(" ") + (wd ? ", " + wd : ""),
    stamp: ({ m, d, hm }) => `${m} ${d} (${hm})`
  }
};

const known = new Map();
function intlKnows(lang) {
  if (!known.has(lang)) {
    let ok = true;
    try { ok = Intl.DateTimeFormat.supportedLocalesOf([lang]).length > 0; } catch { ok = true; }
    known.set(lang, ok);
  }
  return known.get(lang);
}
const own = (lang) => (NAMES[lang] && !intlKnows(lang) ? NAMES[lang] : null);
const pad = (n) => String(n).padStart(2, "0");

// A calendar day: weekday, day and month, plus the year when asked.
export function dayText(date, lang, { weekday = true, year = false } = {}) {
  const n = own(lang);
  if (!n) return date.toLocaleDateString(lang, { ...(weekday && { weekday: "short" }), day: "numeric", month: "short", ...(year && { year: "numeric" }) });
  return n.day({ y: year ? date.getFullYear() : "", m: n.months[date.getMonth()], d: date.getDate(), wd: weekday ? n.days[date.getDay()] : "" });
}

// A moment: day, month and time (e.g. "last checked").
export function stampText(date, lang) {
  const n = own(lang);
  if (!n) return date.toLocaleString(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return n.stamp({ m: n.months[date.getMonth()], d: date.getDate(), hm: `${pad(date.getHours())}:${pad(date.getMinutes())}` });
}

// Decimal comma for these languages when the browser has no number data for them (Basque in Chromium).
const DECIMAL_COMMA = new Set(["es", "eu"]);

// A number with a fixed count of decimals in the app's language ("1.5" in English, "1,5" in Spanish and Basque).
export function numText(n, lang, digits = 0) {
  let s;
  try { s = new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false }).format(n); } catch { s = n.toFixed(digits); }
  if (DECIMAL_COMMA.has(lang) && digits > 0 && !s.includes(",")) s = s.replace(".", ",");
  return s;
}
