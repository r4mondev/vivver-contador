/* Local synthetic-browser QA. This script makes no network requests. */
(() => {
  "use strict";
  if (document.getElementById("qa-runner")) return;
  const harnessScript = document.currentScript;
  const contentScript = Array.from(document.scripts).find(script =>
    script !== harnessScript && script.textContent.includes("__vivverContadorV1") && script.textContent.includes("function makePanel"));
  const contentSource = contentScript?.textContent || "";
  const BASE = { blocked: "0", available: "163", used: "125", holiday: "3", total: "288" };
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const TIMEOUT = 6000;

  const runner = document.createElement("section");
  runner.id = "qa-runner";
  runner.style.cssText = "padding:16px 20px;background:#152f4a;color:white;font:14px Arial,sans-serif;border-bottom:3px solid #65bd8e";
  runner.innerHTML = `<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><strong>Conferência da extensão · dados fictícios</strong><button type="button" id="qa-start" style="padding:9px 14px;border:0;border-radius:5px;background:#e4f7ec;color:#174a32;font-weight:700;cursor:pointer">Executar testes</button><span id="qa-progress" role="status" aria-live="polite">Preparando verificações.</span></div><ol id="qa-results" style="margin:12px 0 0;padding-left:24px;font-size:12px;line-height:1.6"></ol><details id="qa-details" style="margin-top:10px"><summary>Resultado detalhado em JSON</summary><pre id="qa-json" style="white-space:pre-wrap;max-height:300px;overflow:auto;font-size:11px;background:#0b2238;padding:10px;border-radius:4px">{ "running": false }</pre></details>`;
  document.body.prepend(runner);
  const button = document.getElementById("qa-start");
  const progress = document.getElementById("qa-progress");
  const resultList = document.getElementById("qa-results");
  const jsonOutput = document.getElementById("qa-json");

  function host(agenda = "agenda-a") {
    return document.getElementById(agenda)?.querySelector("vivver-contador") || null;
  }
  function numbers(agenda = "agenda-a") {
    const element = host(agenda);
    const result = {};
    for (const key of Object.keys(BASE)) result[key] = element?.shadowRoot?.querySelector(`[data-count="${key}"]`)?.textContent.trim() ?? null;
    return result;
  }
  function assert(value, message) {
    if (!value) throw new Error(message);
  }
  async function until(predicate, description, timeout = TIMEOUT) {
    const started = performance.now();
    let last;
    do {
      try { last = predicate(); } catch (error) { last = false; }
      if (last) return last;
      await pause(40);
    } while (performance.now() - started < timeout);
    const h = host();
    throw new Error(`${description}. Estado atual: ${h?.dataset.state || "sem painel"}; valores: ${JSON.stringify(numbers())}; mensagem: ${h?.shadowRoot?.querySelector("[data-status]")?.textContent || ""}`);
  }
  async function expectValues(expected = BASE, agenda = "agenda-a") {
    await until(() => {
      const element = host(agenda);
      if (element?.dataset.state !== "ready") return false;
      const current = numbers(agenda);
      return Object.entries(expected).every(([key,value]) => current[key] === String(value));
    }, `Esperava valores ${JSON.stringify(expected)} em ${agenda}`);
  }
  async function expectState(state, timeout = TIMEOUT) {
    await until(() => host()?.dataset.state === state, `Esperava estado ${state}`, timeout);
  }
  async function reset() {
    const container = document.getElementById("agenda-a");
    container.style.removeProperty("max-width");
    container.style.removeProperty("width");
    window.fixture.reset();
    await expectValues();
    assert(container.querySelectorAll("vivver-contador").length === 1, "A agenda base deve ter exatamente um painel.");
  }

  const tests = [
    ["Soma do print: 163 disponíveis + 125 utilizadas = 288", async () => {
      await expectValues();
      assert(host().dataset.placement === "legend", "Resumo deve ficar junto à legenda.");
    }],
    ["Preto e vermelho separados; tooltip não duplica bloqueio", async () => {
      fixture.addBlocked(1); fixture.addHoliday(1);
      await expectValues({ ...BASE, blocked: "1", holiday: "4" });
    }],
    ["Dias de dezembro não entram na contagem de novembro", async () => {
      fixture.addOutsideMonth();
      await pause(1100);
      await expectValues();
    }],
    ["Alteração de quantidade recalcula automaticamente", async () => {
      fixture.setBadge(3, "available", 11);
      await expectValues({ ...BASE, available: "164", total: "289" });
    }],
    ["Cor desconhecida sinaliza erro sem apresentar parcial", async () => {
      fixture.addBadge(6, "unknown", 7);
      await expectState("error");
      assert(numbers().total === "—", "Total deve ficar indisponível em caso de erro.");
    }],
    ["Texto inválido sinaliza erro sem apresentar parcial", async () => {
      fixture.setBadge(3, "available", "8 vagas");
      await expectState("error");
      assert(numbers().total === "—", "Total inválido não pode manter o número anterior.");
    }],
    ["Calendário oculto não recebe nem interfere no resumo", async () => {
      fixture.second(true);
      await pause(1100);
      await expectValues();
      assert(document.querySelectorAll("#agenda-hidden vivver-contador").length === 0, "Calendário oculto não deve receber painel.");
    }],
    ["Duas agendas visíveis têm totais independentes", async () => {
      fixture.second(false);
      await expectValues({ blocked:"0",available:"5",used:"7",holiday:"0",total:"12" }, "agenda-b");
      await expectValues();
      assert(document.querySelectorAll("#agenda-b vivver-contador").length === 1, "Segunda agenda deve ter exatamente um painel.");
    }],
    ["Dia duplicado não produz soma dobrada silenciosa", async () => {
      fixture.duplicateDay(3);
      await expectState("error");
      assert(numbers().total === "—", "Duplicidade deve impedir total parcial.");
    }],
    ["Inicialização repetida não duplica o painel", async () => {
      assert(contentSource.length > 100, "Script de conteúdo inline não foi encontrado para testar a reinicialização.");
      const script = document.createElement("script");
      script.textContent = contentSource;
      document.body.append(script);
      script.remove();
      await pause(150);
      assert(document.querySelectorAll("#agenda-a vivver-contador").length === 1, "Reinicialização criou painel duplicado.");
      fixture.setBadge(3, "used", 9);
      await expectValues({ ...BASE, used: "126", total: "289" });
    }],
    ["Calendário carregado sem etiquetas exibe zeros", async () => {
      fixture.clear();
      await expectValues({ blocked:"0", available:"0", used:"0", holiday:"0", total:"0" });
    }],
    ["Substituição do calendário não duplica o resumo", async () => {
      fixture.replaceCalendar();
      await expectValues({ blocked:"0", available:"4", used:"6", holiday:"0", total:"10" });
      assert(document.querySelectorAll("#agenda-a vivver-contador").length === 1, "Tabela substituída deixou painel antigo.");
    }],
    ["Navegação limpa o total antigo durante carregamento", async () => {
      document.querySelector('#agenda-a [data-calendar-nav="next"]').click();
      await expectState("loading", 500);
      assert(numbers().total === "—", "Total antigo apareceu durante a navegação.");
      await expectValues({ blocked:"0", available:"5", used:"7", holiday:"0", total:"12" });
    }],
    ["Indicador de carregamento suspende e restaura os números", async () => {
      fixture.markBusy(true);
      await expectState("loading", 1000);
      assert(numbers().total === "—", "Carregamento manteve total antigo.");
      fixture.markBusy(false);
      await expectValues();
    }],
    ["Resumo cabe em um calendário com largura de 300 pixels", async () => {
      const container = document.getElementById("agenda-a");
      container.style.maxWidth = "300px";
      container.style.width = "300px";
      await pause(1100);
      await expectValues();
      const outer = container.getBoundingClientRect();
      const box = host().getBoundingClientRect();
      assert(box.width <= 301 && box.left >= outer.left - 1 && box.right <= outer.right + 1, `Painel extrapola o contêiner: ${box.width}px.`);
      const panel = host().shadowRoot.querySelector(".panel");
      assert(panel.scrollWidth <= panel.clientWidth + 1, "Conteúdo do painel exige rolagem horizontal.");
      container.style.removeProperty("max-width");
      container.style.removeProperty("width");
    }],
    ["Troca de profissional aceita repintura com as mesmas quantidades", async () => {
      const professional = document.getElementById("professional");
      professional.selectedIndex = (professional.selectedIndex + 1) % professional.options.length;
      professional.dispatchEvent(new Event("change", { bubbles:true }));
      await expectState("loading", 500);
      await pause(120);
      const content = fixture.currentCell(3).querySelector(".day-content");
      content.replaceWith(content.cloneNode(true));
      await expectValues();
    }],
    ["Navegação sem indicador de carga não publica zero intermediário", async () => {
      const contents = [...document.querySelectorAll("#agenda-a td.day-cell .day-content")];
      const saved = contents.map(content => [...content.childNodes].map(node => node.cloneNode(true)));
      document.querySelector('#agenda-a [data-calendar-nav="previous"]').click();
      await expectState("loading", 500);
      for (const content of contents) content.replaceChildren();
      await pause(1100);
      assert(host()?.dataset.state === "loading", "Calendário temporariamente vazio não deve ser publicado como zero após navegar.");
      assert(numbers().total === "—", "Resultado intermediário deve ficar indisponível durante a navegação.");
      contents.forEach((content,index) => content.replaceChildren(...saved[index]));
      await expectValues();
    }],
    ["Agenda sem cabeçalho não utiliza o mês da agenda vizinha", async () => {
      fixture.second(false);
      await expectValues({ blocked:"0", available:"5", used:"7", holiday:"0", total:"12" }, "agenda-b");
      fixture.removeHeader();
      await expectState("error");
      assert(numbers().total === "—", "Ausência do mês local deve impedir a publicação do total.");
      await expectValues({ blocked:"0", available:"5", used:"7", holiday:"0", total:"12" }, "agenda-b");
    }],
    ["Agenda sem legenda usa o próprio calendário e mantém os painéis estáveis", async () => {
      fixture.second(false);
      await expectValues({ blocked:"0", available:"5", used:"7", holiday:"0", total:"12" }, "agenda-b");
      document.querySelector("#agenda-a .calendar-legend").remove();
      await until(() => host()?.dataset.placement === "calendar", "Agenda sem legenda deve posicionar o painel após seu calendário");
      await expectValues();
      await expectValues({ blocked:"0", available:"5", used:"7", holiday:"0", total:"12" }, "agenda-b");
      assert(document.querySelectorAll("#agenda-a vivver-contador").length === 1, "Primeira agenda deve manter um único painel local.");
      assert(document.querySelectorAll("#agenda-b vivver-contador").length === 1, "Segunda agenda deve manter um único painel local.");
      assert(document.querySelectorAll("vivver-contador").length === 2, "Não pode haver painéis duplicados ou órfãos.");
      let moves = 0;
      const observer = new MutationObserver(mutations => {
        for (const mutation of mutations) {
          if ([...mutation.addedNodes,...mutation.removedNodes].some(node => node.nodeType === 1 && node.tagName === "VIVVER-CONTADOR")) moves++;
        }
      });
      observer.observe(document.body, { childList:true, subtree:true });
      try {
        await pause(650);
        assert(moves === 0, `Os painéis continuaram se movendo após o posicionamento: ${moves} mutações.`);
      } finally { observer.disconnect(); }
    }],
    ["Dia vazio apenas com o número da data continua sendo zero", async () => {
      const cell = fixture.currentCell(1);
      assert(cell.querySelector(".day-content").textContent.trim() === "", "O dia escolhido deve estar vazio na fixture.");
      cell.querySelector(".day-content").remove();
      await pause(1100);
      await expectValues();
    }],
    ["Quantidade em elemento sem identificação impede soma parcial", async () => {
      const extra = document.createElement("span");
      extra.textContent = "7";
      fixture.currentCell(3).querySelector(".day-content").append(extra);
      await expectState("error");
      assert(numbers().total === "—", "Número sem situação identificada não pode ser ignorado silenciosamente.");
    }]
  ];
  progress.textContent = `Pronto para executar ${tests.length} verificações.`;

  let running = false;
  button.addEventListener("click", async () => {
    if (running) return;
    running = true;
    button.disabled = true;
    runner.dataset.state = "running";
    resultList.replaceChildren();
    const result = { running:true, passed:0, failed:0, skipped:0, tests:[], environment:window.__vivverQATestEnvironment || "Fixture sintética executada localmente; sem requisições de rede" };
    const publish = () => {
      jsonOutput.textContent = JSON.stringify(result, null, 2);
      window.__vivverQAResult = JSON.parse(JSON.stringify(result));
    };
    publish();
    for (let i=0; i<tests.length; i++) {
      const [name, action] = tests[i];
      progress.textContent = `Executando ${i+1}/${tests.length}: ${name}`;
      const item = document.createElement("li");
      item.textContent = name + " — executando";
      item.dataset.result = "running";
      resultList.append(item);
      if (window.__vivverQASkipLayout && name.startsWith("Resumo cabe")) {
        result.skipped++;
        item.dataset.result = "skipped";
        item.textContent = "Não executado (requer navegador com layout real): " + name;
        result.tests.push({ name, skipped:true, reason:"DOM emulado sem motor de layout; verificação visual não executada." });
        publish();
        continue;
      }
      const started = performance.now();
      try {
        await reset();
        await action();
        result.passed++;
        item.dataset.result = "pass";
        item.textContent = "✓ " + name;
        item.style.color = "#c8f6d8";
        result.tests.push({ name, ok:true, seconds:Math.round((performance.now()-started)/10)/100 });
      } catch (error) {
        result.failed++;
        item.dataset.result = "fail";
        item.textContent = "✕ " + name + " — " + error.message;
        item.style.color = "#ffd4ca";
        result.tests.push({ name, ok:false, error:error.message, seconds:Math.round((performance.now()-started)/10)/100 });
      }
      publish();
    }
    try { await reset(); } catch (error) { result.cleanupError = error.message; }
    result.running = false;
    runner.dataset.state = result.failed ? "fail" : "pass";
    progress.textContent = `${result.passed} passaram; ${result.failed} falharam; ${result.skipped} não executados. Agenda base restaurada.`;
    publish();
    running = false;
    button.disabled = false;
  });
})();
