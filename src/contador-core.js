/* Vivver Contador — arithmetic and validation only. No DOM, storage or network. */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.VivverCounterCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var COLORS = Object.freeze({
    "#555454": "blocked",
    "#5cb85c": "available",
    "#f0ad4e": "used",
    "#d9534f": "holiday"
  });
  var MAX = Number.MAX_SAFE_INTEGER;

  function emptyTotals() {
    return { blocked: 0, available: 0, used: 0, holiday: 0, total: 0 };
  }

  /** Normalize a CSS hexadecimal or opaque RGB color without guessing its role. */
  function normalizeColor(value) {
    if (typeof value !== "string") return null;
    var text = value.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(text)) return text;
    if (/^#[0-9a-f]{3}$/.test(text)) {
      return "#" + text.slice(1).split("").map(function (ch) { return ch + ch; }).join("");
    }
    var rgb = /^rgba?\(\s*([^()]*)\s*\)$/.exec(text);
    if (!rgb) return null;
    var components;
    var alpha = null;
    if (rgb[1].indexOf(",") !== -1) {
      components = rgb[1].split(",").map(function (part) { return part.trim(); });
      if (components.length === 4) alpha = components.pop();
    } else {
      var slash = rgb[1].split("/");
      if (slash.length > 2) return null;
      if (slash.length === 2) alpha = slash[1].trim();
      components = slash[0].trim().split(/\s+/);
    }
    if (components.length !== 3) return null;
    if (alpha !== null && !/^(?:1(?:\.0+)?|100(?:\.0+)?%)$/.test(alpha)) return null;
    var channels = components.map(function (part) {
      if (!/^\d{1,3}(?:\.0+)?$/.test(part)) return null;
      var n = Number(part);
      return n >= 0 && n <= 255 && Number.isInteger(n) ? n : null;
    });
    if (channels.some(function (channel) { return channel === null; })) return null;
    return "#" + channels.map(function (n) { return n.toString(16).padStart(2, "0"); }).join("");
  }

  /** Parse the label's visible text, never its popover / data-content fields. */
  function parseQuantity(value) {
    if (typeof value === "number") {
      return Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0) ? value : null;
    }
    if (typeof value !== "string") return null;
    var text = value.trim();
    if (!/^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(text)) return null;
    var number = Number(text.replace(/\./g, ""));
    return Number.isSafeInteger(number) && number >= 0 ? number : null;
  }

  function component(value) {
    if (typeof value === "number") return Number.isInteger(value) ? value : null;
    if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
    var n = Number(value.trim());
    return Number.isSafeInteger(n) ? n : null;
  }

  function hasValue(value) {
    return value !== undefined && value !== null && !(typeof value === "string" && value.trim() === "");
  }

  function validDate(year, month, day) {
    if (!Number.isInteger(year) || year < 1 || year > 9999 || !Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1) return null;
    var leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    var lastDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (day > lastDays[month - 1]) return null;
    return {
      year: year,
      month: month,
      day: day,
      key: String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0")
    };
  }

  function isoDate(value) {
    if (typeof value !== "string") return null;
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return match ? validDate(Number(match[1]), Number(match[2]), Number(match[3])) : null;
  }

  /** attrs are the values of data-day, data-month, data-year and data-date. */
  function parseCellDate(attrs) {
    if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) return null;
    var named = {};
    var keys = ["year", "month", "day"];
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i];
      if (hasValue(attrs[key])) {
        named[key] = component(attrs[key]);
        if (named[key] === null) return null;
      }
    }
    var fromText = null;
    if (hasValue(attrs.date)) {
      if (typeof attrs.date !== "string") return null;
      var text = attrs.date.trim();
      var match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
      fromText = match ? validDate(Number(match[3]), Number(match[2]), Number(match[1])) : isoDate(text);
      if (!fromText) return null;
    }
    var fromParts = null;
    if (keys.every(function (key) { return named[key] !== undefined; })) {
      fromParts = validDate(named.year, named.month, named.day);
      if (!fromParts) return null;
    }
    var result = fromParts || fromText;
    if (!result) return null;
    for (var j = 0; j < keys.length; j += 1) {
      var part = keys[j];
      if (named[part] !== undefined && named[part] !== result[part]) return null;
    }
    if (fromText && fromText.key !== result.key) return null;
    return result;
  }

  /**
   * Sum every label in the selected month, including separate labels of one color
   * on the same day. Caller identifies visible calendar cells; this module never
   * reads popovers, legends, patient details or side tables.
   * On failure totals are reset: only an ok:true result may be displayed.
   */
  function summarize(entries, period) {
    var totals = emptyTotals();
    var errors = [];
    var counts = { days: 0, badges: 0, excluded: 0 };
    var seenDays = new Set();
    function fail(message) {
      if (errors.indexOf(message) === -1) errors.push(message);
    }
    var year = period && component(period.year);
    var month = period && component(period.month);
    if (!validDate(year, month, 1)) fail("O período do calendário não pôde ser identificado.");
    if (!Array.isArray(entries)) fail("As etiquetas do calendário não puderam ser lidas.");
    if (errors.length) return { ok: false, totals: emptyTotals(), counts: counts, errors: errors };

    entries.forEach(function (entry) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        fail("Há uma etiqueta inválida no calendário.");
        return;
      }
      var date = isoDate(entry.date);
      if (!date) {
        fail("Uma etiqueta não possui uma data válida.");
        return;
      }
      if (date.year !== year || date.month !== month) {
        counts.excluded += 1;
        return;
      }
      seenDays.add(date.key);
      counts.badges += 1;
      var color = normalizeColor(entry.color);
      var category = color && COLORS[color];
      if (!category) {
        fail("Há uma etiqueta com cor não reconhecida no mês exibido.");
        return;
      }
      var quantity = parseQuantity(entry.text);
      if (quantity === null) {
        fail("Há uma quantidade inválida no mês exibido.");
        return;
      }
      if (quantity > MAX - totals[category]) {
        fail("Uma soma ultrapassa o limite numérico seguro.");
        return;
      }
      totals[category] += quantity;
    });
    counts.days = seenDays.size;
    if (totals.used > MAX - totals.available) {
      fail("O total geral ultrapassa o limite numérico seguro.");
    } else {
      // Deliberately excludes both blocked slots and holiday markers.
      totals.total = totals.available + totals.used;
    }
    return { ok: errors.length === 0, totals: errors.length ? emptyTotals() : totals, counts: counts, errors: errors };
  }

  return Object.freeze({
    COLORS: COLORS,
    normalizeColor: normalizeColor,
    parseQuantity: parseQuantity,
    parseCellDate: parseCellDate,
    summarize: summarize
  });
});
