/* Vivver Contador 1.1.0 — page reading and an isolated summary panel only.
 * Only the position is stored locally. No agenda data leaves the page.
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

  // Uma preferência local por perfil do navegador. Nenhuma informação da agenda.
  const POSITION_KEY = "vivverPosicao";
  let position = "bottom";
  let changed = false;
  let stopped = false;
  function setPosition(value) {
    const next = value === "top" ? "top" : "bottom";
    if (stopped || position === next) return;
    position = next;
    for (const record of records.values()) {
      if (record.table.isConnected) place(record);
    }
  }
  function onPreference(changes, area) {
    if (area === "local" && changes[POSITION_KEY]) {
      changed = true;
      setPosition(changes[POSITION_KEY].newValue);
    }
  }
  async function restorePreference() {
    try {
      const storage = globalThis.chrome?.storage;
      if (!storage?.local) return;
      storage.onChanged?.addListener(onPreference);
      const saved = await storage.local.get(POSITION_KEY);
      if (!changed) setPosition(saved?.[POSITION_KEY]);
    } catch { /* Sem armazenamento, a escolha vale para esta página. */ }
  }
  async function togglePosition(record) {
    changed = true;
    setPosition(position === "top" ? "bottom" : "top");
    record.shadow.querySelector("[data-move]").focus({ preventScroll: true });
    try {
      await globalThis.chrome?.storage?.local?.set({ [POSITION_KEY]: position });
    } catch { /* Uma atualização pode invalidar o contexto da extensão. */ }
  }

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

  function findLegend(table, previous) {
    let scope = table.parentElement;
    for (let level = 0; scope && scope !== document.body && level < 7; level++, scope = scope.parentElement) {
      // Never borrow a neighbouring calendar's legend, even if ours is missing.
      const otherCalendar = [...scope.querySelectorAll("table")].some(candidate => candidate !== table && displayed(candidate) && candidate.querySelector("td.day-cell"));
      if (otherCalendar) break;
      const markers = Array.from(scope.querySelectorAll("span.label,span[color]"))
        .filter(node => !table.contains(node) && !own(node) && legendCategory(node.textContent) &&
          (displayed(node) || (previous?.contains(node) && displayed(previous.parentElement))));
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

  // Só ocultar o grupo original se ele contiver exatamente as quatro etiquetas.
  // Se houver botões, filtros ou texto extra, preservá-los e usar a linha seguinte.
  function simpleLegend(group) {
    if (!group.matches("div,section,p,span") || group.closest("button,a,label,[role=button],[contenteditable=true]")) return false;
    const labels = [...group.querySelectorAll("span.label,span[color]")];
    if (labels.length !== 4 || new Set(labels.map(el => legendCategory(el.textContent)).filter(Boolean)).size !== 4) return false;
    if (group.matches("[onclick],[tabindex],[role=button]") ||
        group.querySelector("[onclick],[tabindex],[role=button],[contenteditable=true]")) return false;
    if ([...group.querySelectorAll("*")].some(el => !el.matches("div,span,b,strong,small,br"))) return false;
    return normalize(group.textContent).replace(/\s/g, "") ===
      labels.map(el => normalize(el.textContent)).join("").replace(/\s/g, "");
  }

  function releaseLegend(record) {
    if (!record.legend) return;
    record.legend.removeAttribute("data-vivver-legenda");
    record.legend = null;
  }

  function topAnchor(table) {
    const period = findPeriod(table);
    if (!period || period.scope === document.body) return table;
    let anchor = period.heading;
    while (anchor.parentElement && anchor.parentElement !== period.scope) anchor = anchor.parentElement;
    if (anchor.contains(table) || anchor.closest("table") === table) return table;
    return (anchor.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING) ? anchor : table;
  }

  function place(record) {
    const { table, host, shadow } = record;
    const top = position === "top";
    const group = top ? null : findLegend(table, record.legend);
    const anchor = top ? topAnchor(table) : group || table;
    if (!anchor.parentElement) return;
    const hide = group && simpleLegend(group) ? group : null;
    if (record.legend !== hide) {
      releaseLegend(record);
      if (hide) {
        record.legend = hide;
        hide.setAttribute("data-vivver-legenda", "simples");
      }
    }
    const move = shadow.querySelector("[data-move]");
    const tip = top ? "Mover para baixo, na legenda" : "Mover para o topo";
    if (move.title !== tip) {
      move.title = tip;
      move.setAttribute("aria-label", tip);
    }
    host.dataset.placement = top ? "top" : group ? "legend" : "calendar";
    if (top && host.nextElementSibling !== anchor) anchor.before(host);
    if (!top && host.previousElementSibling !== anchor) anchor.after(host);
  }

  function makePanel(table) {
    const host = document.createElement("vivver-contador");
    host.setAttribute("data-version", "1.1.0");
    host.setAttribute("role", "group");
    host.setAttribute("aria-label", "Contagem das vagas da agenda");
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        :host{display:block;box-sizing:border-box;clear:both;width:100%;min-width:0;max-width:100%;margin:8px 0 0;position:relative;container-type:inline-size;color-scheme:light;font:12px/1.4 Arial,Helvetica,sans-serif;color:#263647;text-align:left}
        :host([data-placement=top]){margin:0 0 8px}
        *{box-sizing:border-box}
        .panel{padding:8px 10px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;background:#fff;box-shadow:0 1px 2px #1f3d5110;border:1px solid #cfdae2;border-radius:4px;min-height:47px}
        .card,.label,.total,.actions{display:flex;align-items:center;min-width:0}
        .card{gap:6px;max-width:100%}
        .label{gap:5px;color:#374c5c;flex-shrink:0}
        .label::before{content:"";width:9px;height:9px;display:block;border-radius:2px;background:var(--color);box-shadow:inset 0 0 0 1px #0000000e}
        .number{font-size:15px;font-weight:700;line-height:1.15;color:#182f40;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;min-width:0}
        .total{background:#e5f3ff;gap:7px;padding:5px 9px;color:#164f78;border-radius:4px;justify-content:center;min-height:30px;max-width:100%}
        .total .number{color:#07547f;font-size:17px}
        .actions{gap:1px}
        button{width:27px;height:28px;padding:0;border:0;display:grid;place-items:center;color:#33658e;border-radius:4px;background:transparent;cursor:pointer}
        button:hover{background:#e7f2fb;color:#064f81}
        button:focus-visible{outline:2px solid #287ca9;outline-offset:1px}
        svg{stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;fill:none;width:16px;height:16px}
        :host([data-placement=top]) [data-move] svg{transform:rotate(180deg)}
        .status,.period{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
        :host([data-state=error]) .status{position:static;clip-path:none;width:auto;height:auto;font-size:12px;flex-basis:100%;grid-column:1/-1;order:8;padding-top:2px;color:#9b3e37;font-weight:bold}
        :host([data-state=loading]) [data-refresh] svg{animation:turn 1.1s linear infinite}
        @keyframes turn{to{transform:rotate(360deg)}}
        @media(prefers-reduced-motion:reduce){[data-refresh] svg{animation:none!important}}
        @media print{.actions{display:none}}
        @container (max-width:599px){
          .panel{display:grid;grid-template-columns:repeat(4,minmax(0,1fr)) minmax(55px,1fr) 55px;padding:7px;gap:3px}
          .card{flex-direction:column;gap:4px}.label{font-size:10px;gap:3px}
          .label::before{width:7px;height:7px}.total{flex-direction:column;gap:3px;padding:4px}
          .total strong{font-size:10px}.total .number{font-size:15px}
        }
        @container (max-width:492px){
          .panel{grid-template-columns:1fr 1fr minmax(55px,.62fr) 28px;gap:4px 9px;padding:5px 8px}
          .card{flex-direction:row;justify-content:space-between;gap:3px}.label{font-size:11px}
          .total{grid-column:3;grid-row:1/3;height:100%}
          .actions{grid-column:4;grid-row:1/3;flex-direction:column}
          .number{font-size:14px}
        }
        @container (max-width:350px){
          .panel{grid-template-columns:repeat(2,minmax(0,1fr)) 28px;padding:5px 7px;gap:5px 9px}
          .label{font-size:10px}.number{font-size:13px}
          .total{grid-column:1/3;grid-row:3;flex-direction:row;gap:8px}
          .actions{grid-row:1/4;grid-column:3}
        }
        @container (max-width:269px){
          .panel{grid-template-columns:1fr 28px}.total{grid-column:1;grid-row:auto}.actions{grid-column:2;grid-row:1/6}
        }
      </style>
      <section class="panel">
        <span class="period" data-period>Mês exibido</span>
        <div class="card" style="--color:#555454"><span class="label">Bloqueadas</span><span class="number" data-count="blocked">—</span></div>
        <div class="card" style="--color:#5cb85c"><span class="label">Disponíveis</span><span class="number" data-count="available">—</span></div>
        <div class="card" style="--color:#f0ad4e"><span class="label">Utilizadas</span><span class="number" data-count="used">—</span></div>
        <div class="card" style="--color:#d9534f"><span class="label">Feriados</span><span class="number" data-count="holiday">—</span></div>
        <div class="total" title="Disponíveis + utilizadas"><strong>Total</strong><span class="number" data-count="total">—</span></div>
        <div class="actions">
          <button type="button" data-refresh aria-label="Recontar" title="Recontar"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.34 6.66M20 4v7h-7"/></svg></button>
          <button type="button" data-move><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 4h16M6 14l6-6 6 6M12 8v13"/></svg></button>
        </div>
        <span class="status" data-status role="status" aria-live="polite">Lendo o calendário…</span>
      </section>`;
    const record = { table, host, shadow, legend: null, scope: table.parentElement, signature: null, changedAt: 0, timer: 0, nav: null, wasBusy: false, revision: 0 };
    shadow.querySelector("[data-refresh]").addEventListener("click", () => {
      record.nav = null;
      record.signature = null;
      state(record, "loading", "Conferindo o calendário…");
      evaluate(record);
    });
    shadow.querySelector("[data-move]").addEventListener("click", () => togglePosition(record));
    shadow.addEventListener("click", event => event.stopPropagation());
    place(record);
    state(record, "loading", "Lendo o calendário…");
    return record;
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
      else { clearTimeout(record.timer); releaseLegend(record); record.host.remove(); records.delete(table); }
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
    version: "1.1.0",
    stop() {
      stopped = true;
      try { globalThis.chrome?.storage?.onChanged?.removeListener(onPreference); } catch {}
      observer.disconnect(); clearInterval(heartbeat); clearTimeout(scheduled);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("resize", schedule);
      for (const record of records.values()) { clearTimeout(record.timer); releaseLegend(record); record.host.remove(); }
      records.clear(); delete globalThis[INSTANCE];
    }
  });
  scan();
  restorePreference();
})();
