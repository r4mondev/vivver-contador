/* Vivver Contador 1.0.0 — page reading and an isolated summary panel only.
 * No fetch, XHR, cookies, storage, clipboard, form submission or agenda writes.
 * The manifest restricts execution to https://www.contagem-mg.vivver.com/.
 */
(() => {
  "use strict";
  const Core = globalThis.VivverCounterCore;
  const INSTANCE = "__vivverContadorV1";
  if (!Core || globalThis[INSTANCE]) return;
  const SETTLE_MS = 850;
  const NAV_TIMEOUT_MS = 15000;
  const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const normalize = text => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const MONTH_RE = /^(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+(?:de\s+)?(\d{4})$/;
  const records = new Map();
  const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
  let scheduled = 0;

  function own(node) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    return !!(el && (el.closest("vivver-contador") || el.getRootNode()?.host?.tagName === "VIVVER-CONTADOR"));
  }

  function displayed(el) {
    if (!el || !el.isConnected || el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    if (!el.getClientRects().length) return false;
    const css = getComputedStyle(el);
    return css.display !== "none" && css.visibility !== "hidden" && css.visibility !== "collapse";
  }

  function cellsOf(table) {
    return Array.from(table.querySelectorAll("td.day-cell, td[data-day][data-month][data-year]"))
      .filter(cell => cell.closest("table") === table && displayed(cell));
  }

  function findPeriod(table) {
    let scope = table.parentElement;
    for (let level = 0; scope && scope !== document.documentElement && level < 8; level++, scope = scope.parentElement) {
      const other = [...scope.querySelectorAll("table")].some(candidate => candidate !== table && displayed(candidate) && candidate.querySelector("td.day-cell"));
      if (other) break;
      const matches = new Map();
      // Read only short month headings, never the text of a complete form/table.
      const nodes = scope.querySelectorAll("h1,h2,h3,h4,h5,h6,.calendar-title,.month-title,.box-title,.panel-title,strong,span,div");
      for (const node of nodes) {
        if (table.contains(node) || node.contains(table) || own(node)) continue;
        const text = node.textContent.trim();
        if (!text || text.length > 48) continue;
        const match = MONTH_RE.exec(normalize(text));
        if (!match || !displayed(node)) continue;
        const month = MONTHS.findIndex(name => normalize(name) === match[1]) + 1;
        const year = Number(match[2]);
        if (year < 1 || year > 9999) continue;
        matches.set(`${year}-${month}`, { year, month, scope, heading: node });
      }
      if (matches.size === 1) return [...matches.values()][0];
      if (matches.size > 1) return null;
    }
    return null;
  }

  function legendCategory(text) {
    const value = normalize(text);
    if (/^bloqueadas?$/.test(value)) return "blocked";
    if (/^disponive(?:l|is)$/.test(value)) return "available";
    if (/^utilizadas?$/.test(value)) return "used";
    if (/^feriados?$/.test(value)) return "holiday";
    return null;
  }

  function findLegend(table) {
    let scope = table.parentElement;
    for (let level = 0; scope && scope !== document.body && level < 7; level++, scope = scope.parentElement) {
      // Never borrow a neighbouring calendar's legend, even if ours is missing.
      const otherCalendar = [...scope.querySelectorAll("table")].some(candidate => candidate !== table && displayed(candidate) && candidate.querySelector("td.day-cell"));
      if (otherCalendar) break;
      const markers = Array.from(scope.querySelectorAll("span.label,span[color]"))
        .filter(node => !table.contains(node) && !own(node) && displayed(node) && legendCategory(node.textContent));
      const groups = new Set();
      for (const marker of markers) {
        let parent = marker.parentElement;
        for (let depth = 0; parent && parent !== scope.parentElement && depth < 4; depth++, parent = parent.parentElement) {
          if (parent.contains(table) || parent.querySelector("td.day-cell")) break;
          const categories = new Set(markers.filter(node => parent.contains(node)).map(node => legendCategory(node.textContent)));
          if (categories.size === 4) { groups.add(parent); break; }
        }
      }
      if (groups.size) {
        const calendarBox = table.getBoundingClientRect();
        const score = node => {
          const box = node.getBoundingClientRect();
          return Math.abs(box.left - calendarBox.left) * 3 + Math.abs(box.top - calendarBox.bottom) + (box.top < calendarBox.top ? 10000 : 0);
        };
        return [...groups].sort((a, b) => score(a) - score(b))[0];
      }
    }
    return null;
  }

  function busy(table, scope) {
    for (let el = table; el && el !== document.documentElement; el = el.parentElement) {
      if (el.getAttribute("aria-busy") === "true") return true;
    }
    const selectors = '.blockUI.blockOverlay,.loading-mask,.loadmask,.k-loading-mask,.wk-loading,[role="progressbar"]';
    if (scope && [...scope.querySelectorAll(selectors)].some(el => !own(el) && displayed(el))) return true;
    return [...document.querySelectorAll("body > .blockUI.blockOverlay")].some(displayed);
  }

  function read(table) {
    const period = findPeriod(table);
    const errors = [];
    const entries = [];
    const dates = new Set();
    if (!period) errors.push("Não foi possível identificar o mês desta agenda.");
    const cells = cellsOf(table);
    for (const cell of cells) {
      const date = Core.parseCellDate({ day: cell.dataset.day, month: cell.dataset.month, year: cell.dataset.year, date: cell.dataset.date });
      const content = cell.querySelector(".day-content");
      if (!date) {
        const meaningful = cell.querySelector(".day-number")?.textContent.trim() || content?.textContent.trim();
        if (meaningful) errors.push("Há um dia cuja data não pôde ser conferida.");
        continue;
      }
      if (!period || date.year !== period.year || date.month !== period.month) continue;
      if (dates.has(date.key)) errors.push("Um dia aparece repetido no calendário. Confira a agenda.");
      dates.add(date.key);
      if (!content) {
        const dayNumber = cell.querySelector(".day-number")?.textContent || "";
        if (dayNumber.trim() && normalize(cell.textContent) === normalize(dayNumber) && !cell.querySelector("span.label,span[color]")) continue;
        errors.push("O conteúdo de um dia não pôde ser reconhecido.");
        continue;
      }
      const labels = [...content.querySelectorAll("span.label,span[color]")].filter(label => {
        return displayed(label) && !label.parentElement.closest("span.label,span[color]");
      });
      if (!labels.length && content.textContent.trim()) errors.push("O formato de uma quantidade não pôde ser reconhecido.");
      const textNodes = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
      let textNode;
      while ((textNode = textNodes.nextNode())) {
        if (textNode.textContent.trim() && displayed(textNode.parentElement) && !labels.some(label => label.contains(textNode))) {
          errors.push("Há conteúdo de um dia fora do formato de contagem conhecido.");
          break;
        }
      }
      for (const label of labels) {
        const attributeColor = Core.normalizeColor(label.getAttribute("color") || "");
        const visualColor = Core.normalizeColor(getComputedStyle(label).backgroundColor);
        if (attributeColor && visualColor && attributeColor !== visualColor) errors.push("Uma etiqueta apresenta cores diferentes. Confira a agenda.");
        if (label.dataset.date) {
          const labelDate = Core.parseCellDate({ date: label.dataset.date });
          if (!labelDate || labelDate.key !== date.key) errors.push("A data de uma quantidade difere da data do calendário.");
        }
        // Only visible numeric text; data-content, title and data-id are never read.
        const value = Core.parseQuantity(label.textContent);
        entries.push({ date: date.key, text: value === null ? "?" : value, color: visualColor || attributeColor || "?" });
      }
    }
    if (period) {
      const length = new Date(Date.UTC(period.year, period.month, 0)).getUTCDate();
      if (dates.size !== length) errors.push("Nem todos os dias do mês estão disponíveis para conferência.");
    }
    const result = Core.summarize(entries, period);
    const combined = [...new Set([...errors, ...result.errors])];
    return {
      period,
      scope: period?.scope || table.parentElement,
      busy: busy(table, period?.scope || table.parentElement),
      ok: result.ok && combined.length === 0,
      totals: result.totals,
      errors: combined,
      badges: entries.length,
      signature: JSON.stringify([period && [period.year, period.month], [...dates], entries, combined])
    };
  }

  function makePanel(table) {
    const host = document.createElement("vivver-contador");
    host.setAttribute("data-version", "1.0.0");
    host.setAttribute("aria-label", "Contagem das vagas da agenda");
    host.style.cssText = "display:block;box-sizing:border-box;clear:both;width:100%;max-width:100%;margin:8px 0 0;position:relative;";
    const shadow = host.attachShadow({ mode: "open" });
    // Constant markup only. No page-supplied text is inserted through innerHTML.
    shadow.innerHTML = `
      <style>
        :host{color-scheme:light;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.4;text-align:left;color:#263647}
        *{box-sizing:border-box} .panel{background:#fff;border:1px solid #d4dde5;border-top:3px solid #328ab3;border-radius:5px;padding:11px;box-shadow:0 1px 3px #1b32400c}
        .head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:9px}.title{font-weight:700;font-size:12px;color:#244459}.period{font-size:11px;color:#617486;text-align:right}
        .cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.card{min-width:0;border:1px solid var(--line);border-radius:4px;background:var(--bg);padding:7px 5px 6px;border-top:3px solid var(--color)}
        .label{font-size:10px;font-weight:600;display:block;color:var(--ink);white-space:nowrap}.number{font-size:22px;line-height:1.3;font-weight:700;display:block;color:#263647;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
        .blocked{--color:#555454;--line:#dedddd;--bg:#f5f5f5;--ink:#4d4c4c}.available{--color:#5cb85c;--line:#cde7cd;--bg:#f3faf3;--ink:#357235}.used{--color:#f0ad4e;--line:#f1dfc5;--bg:#fff9ee;--ink:#916013}.holiday{--color:#d9534f;--line:#f0d2d0;--bg:#fff5f4;--ink:#a33d39}
        .total{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:9px;background:#edf5fa;border:1px solid #d2e4f1;border-radius:4px;padding:8px 10px}.total strong{display:block;font-size:12px;color:#244e6d}.total small{display:block;font-size:10px;color:#54758b}.total .number{font-size:27px;color:#204e70}
        .foot{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:8px}.status{font-size:10px;color:#667887;min-width:0}.status:before{content:"";display:inline-block;background:#5d9b70;width:5px;height:5px;border-radius:50%;margin:0 5px 1px 0}
        button{font:inherit;font-size:10px;white-space:nowrap;cursor:pointer;color:#315e7c;background:#fff;border:1px solid #d4dfe8;border-radius:4px;padding:4px 6px}button:hover{background:#edf5fa}button:focus-visible{outline:2px solid #287ca9;outline-offset:2px}
        :host([data-state="loading"]) .status:before{background:#cf952f}:host([data-state="error"]) .status{color:#9b3e37}:host([data-state="error"]) .status:before{background:#c74f44}
        @media(max-width:420px){.label{font-size:9px}.number{font-size:20px}.panel{padding:9px}.cards{gap:4px}.card{padding:6px 4px}}@media print{button{display:none}}
      </style>
      <section class="panel">
        <header class="head"><span class="title">Resumo da agenda</span><span class="period" data-period>Mês exibido</span></header>
        <div class="cards">
          <div class="card blocked"><span class="label">Bloqueadas</span><span class="number" data-count="blocked">—</span></div>
          <div class="card available"><span class="label">Disponíveis</span><span class="number" data-count="available">—</span></div>
          <div class="card used"><span class="label">Utilizadas</span><span class="number" data-count="used">—</span></div>
          <div class="card holiday"><span class="label">Feriados</span><span class="number" data-count="holiday">—</span></div>
        </div>
        <div class="total"><div><strong>Total geral</strong><small>Disponíveis + utilizadas</small></div><span class="number" data-count="total">—</span></div>
        <footer class="foot"><span class="status" data-status role="status" aria-live="polite">Lendo o calendário…</span><button type="button" title="Conferir novamente os números que já aparecem no calendário">Recontar</button></footer>
      </section>`;
    const record = { table, host, shadow, scope: table.parentElement, signature: null, changedAt: 0, timer: 0, nav: null, wasBusy: false, revision: 0 };
    shadow.querySelector("button").addEventListener("click", () => {
      record.nav = null;
      record.signature = null;
      state(record, "loading", "Conferindo o calendário…");
      evaluate(record);
    });
    place(record);
    state(record, "loading", "Lendo o calendário…");
    return record;
  }

  function place(record) {
    const anchor = findLegend(record.table) || record.table;
    if (!anchor.parentElement) return;
    if (record.host.previousElementSibling !== anchor) anchor.after(record.host);
    record.host.dataset.placement = anchor === record.table ? "calendar" : "legend";
  }

  function state(record, name, message, totals) {
    record.host.dataset.state = name;
    record.host.setAttribute("aria-busy", String(name === "loading"));
    for (const node of record.shadow.querySelectorAll("[data-count]")) {
      const text = name === "ready" && totals ? integer.format(totals[node.dataset.count]) : "—";
      if (node.textContent !== text) node.textContent = text;
    }
    const status = record.shadow.querySelector("[data-status]");
    if (status.textContent !== message) status.textContent = message;
  }

  function later(record, delay = SETTLE_MS) {
    clearTimeout(record.timer);
    record.timer = setTimeout(() => evaluate(record), delay);
  }

  function evaluate(record) {
    if (!record.table.isConnected || !displayed(record.table)) { schedule(); return; }
    let snapshot;
    try { snapshot = read(record.table); }
    catch (_) {
      state(record, "error", "Não foi possível ler esta agenda. Atualize a página.");
      return;
    }
    record.scope = snapshot.scope;
    const now = performance.now();
    if (snapshot.period) record.shadow.querySelector("[data-period]").textContent = `${MONTHS[snapshot.period.month - 1]} ${snapshot.period.year}`;
    else record.shadow.querySelector("[data-period]").textContent = "Período não identificado";
    if (snapshot.signature !== record.signature) {
      record.signature = snapshot.signature;
      record.changedAt = now;
      state(record, "loading", "Atualizando a contagem…");
    }
    if (snapshot.busy) {
      record.wasBusy = true;
      record.changedAt = now;
      state(record, "loading", "Aguardando a agenda carregar…");
      later(record, 350);
      return;
    }
    if (record.wasBusy) {
      record.wasBusy = false;
      record.nav = null;
      record.changedAt = now;
    }
    if (record.nav) {
      // A full repaint may have exactly the previous quantities. A rendering
      // revision, rather than numerical inequality, acknowledges that repaint.
      // Empty intermediate cells are not proof that a new agenda has zero slots.
      if (snapshot.ok && snapshot.badges > 0 && record.revision > record.nav.revision) {
        record.nav = null;
      }
    }
    if (record.nav) {
      if (now - record.nav.at > NAV_TIMEOUT_MS) {
        state(record, "error", "Aguarde a agenda terminar de carregar e clique em Recontar.");
        return;
      }
      state(record, "loading", "Aguardando a agenda atualizar…");
      later(record, 350);
      return;
    }
    const remaining = SETTLE_MS - (now - record.changedAt);
    if (remaining > 0) { later(record, remaining + 15); return; }
    if (!snapshot.ok) {
      state(record, "error", snapshot.errors[0] || "Não foi possível conferir todas as quantidades.");
      return;
    }
    state(record, "ready", "Dados exibidos no calendário", snapshot.totals);
  }

  function scan() {
    scheduled = 0;
    const tables = new Set();
    for (const cell of document.querySelectorAll("td.day-cell,td[data-day][data-month][data-year]")) {
      const table = cell.closest("table");
      if (table && displayed(table) && !own(table)) tables.add(table);
    }
    for (const [table, record] of records) {
      if (table.isConnected && displayed(table)) tables.add(table);
      else { clearTimeout(record.timer); record.host.remove(); records.delete(table); }
    }
    for (const table of tables) {
      let record = records.get(table);
      if (!record) { record = makePanel(table); records.set(table, record); }
      else place(record);
      evaluate(record);
    }
  }

  function schedule() {
    if (!scheduled) scheduled = setTimeout(scan, 100);
  }

  function pending(record) {
    record.nav = { at: performance.now(), signature: record.signature, revision: record.revision };
    state(record, "loading", "Aguardando a agenda atualizar…");
    later(record, 150);
  }

  const observer = new MutationObserver(mutations => {
    let relevant = false;
    for (const mutation of mutations) {
      if (own(mutation.target)) continue;
      if (mutation.type === "childList" && !mutation.removedNodes.length && mutation.addedNodes.length && [...mutation.addedNodes].every(own)) continue;
      relevant = true;
      for (const record of records.values()) {
        const target = mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement;
        if (record.table.contains(target) || (target?.contains(record.table) && mutation.type === "attributes" && mutation.attributeName === "aria-busy")) {
          if (record.table.contains(target) && (mutation.type === "childList" || mutation.type === "characterData" || ["color", "data-date", "data-day", "data-month", "data-year"].includes(mutation.attributeName))) {
            record.revision++;
            record.changedAt = performance.now();
          }
          state(record, "loading", "Atualizando a contagem…");
        }
      }
    }
    if (relevant) schedule();
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ["class", "style", "hidden", "aria-hidden", "aria-busy", "data-day", "data-month", "data-year", "data-date", "color"]
  });

  function onClick(event) {
    const target = event.target;
    if (!(target instanceof Element) || own(target)) return;
    const control = target.closest("button,a,[role='button'],.btn,[data-calendar-nav]");
    if (!control) return;
    for (const record of records.values()) {
      if (record.table.contains(control)) continue; // Clicking a day does not change a monthly total.
      if (record.scope?.contains(control)) pending(record);
    }
  }
  document.addEventListener("click", onClick, true);
  // A choice above the calendar can change the professional/service asynchronously.
  function onChange(event) {
    const target = event.target;
    if (!(target instanceof Element) || own(target) || !target.matches("select,input")) return;
    const field = target.closest(".form-group,.field,.control-group,.input-group,.form-field");
    const name = normalize([target.id, target.getAttribute("name"), target.getAttribute("aria-label"), field?.querySelector("label")?.textContent].filter(Boolean).join(" "));
    if (!/(profissional|professional|servico|service|unidade|agenda|especialidade|municipio|\bcbo\b)/.test(name)) return;
    for (const record of records.values()) {
      if (target.compareDocumentPosition(record.table) & Node.DOCUMENT_POSITION_FOLLOWING) pending(record);
    }
  }
  document.addEventListener("change", onChange, true);
  const onVisible = () => { if (!document.hidden) schedule(); };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("resize", schedule, { passive: true });
  // A low-frequency, read-only fallback catches framework updates without mutations.
  const heartbeat = setInterval(() => { if (!document.hidden) schedule(); }, 2500);
  globalThis[INSTANCE] = Object.freeze({
    version: "1.0.0",
    stop() {
      observer.disconnect(); clearInterval(heartbeat); clearTimeout(scheduled);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("resize", schedule);
      for (const record of records.values()) { clearTimeout(record.timer); record.host.remove(); }
      records.clear(); delete globalThis[INSTANCE];
    }
  });
  scan();
})();
