/** Integration logic in Happy DOM. Geometry is simulated; this is NOT visual QA. */
import { Window } from "happy-dom";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await mkdir(path.join(root, "build"), { recursive: true });
const window = new Window({
  url: "https://www.contagem-mg.vivver.com/desktop",
  width: 1320, height: 940,
  settings: { enableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true, disableIframePageLoading: true }
});
// Disable every network API. The fixture and tested scripts are bundled locally.
window.fetch = () => { throw new Error("Network is disabled in these tests"); };
window.XMLHttpRequest = class { constructor() { throw new Error("Network is disabled in these tests"); } };
window.__vivverQATestEnvironment = "Happy DOM 21.0.4; visibilidade/geometria simuladas; sem QA visual em navegador real; rede desativada";
window.__vivverQASkipLayout = true;
const unhandled = [];
window.addEventListener("error", event => unhandled.push(event.error?.stack || event.message));

function hidden(element) {
  let node = element;
  while (node) {
    if (node.nodeType === 1) {
      if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true" || node.hasAttribute("inert")) return true;
      const style = window.getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return true;
    }
    node = node.parentElement || node.getRootNode()?.host;
  }
  return !element.isConnected;
}
window.HTMLElement.prototype.getClientRects = function () {
  return hidden(this) ? [] : [this.getBoundingClientRect()];
};
window.HTMLElement.prototype.getBoundingClientRect = function () {
  if (hidden(this)) return { x:0,y:0,top:0,left:0,right:0,bottom:0,width:0,height:0,toJSON() { return {}; } };
  const container = this.closest(".calendar-column") || this.getRootNode()?.host?.closest(".calendar-column");
  const width = Number.parseInt(container?.style.width) || 620;
  const left = container?.id === "agenda-b" ? 680 : 18;
  return { x:left,y:100,top:100,left,right:left+width,bottom:500,width,height:400,toJSON() { return {}; } };
};

const fixture = await readFile(path.join(root,"tests/fixture.html"),"utf8");
const scripts = await Promise.all(["src/contador-core.js","src/contador.js","tests/browser-harness.js"].map(name => readFile(path.join(root,name),"utf8")));
const html = fixture.replace("</body>", scripts.map(script=>"<script>"+script.replaceAll("</script>","<\\/script>")+"</script>").join("\n")+"</body>");
window.document.write(html);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const start = Date.now();
while (!window.document.getElementById("qa-start") && Date.now()-start < 5000) await sleep(50);
const button = window.document.getElementById("qa-start");
if (!button) throw new Error("Fixture/harness did not initialize");
button.click();
let reported = 0;
while (!window.__vivverQAResult || window.__vivverQAResult.running) {
  if (Date.now()-start > 160000) throw new Error("DOM integration timeout");
  const result = window.__vivverQAResult;
  if (result && result.tests.length > reported) {
    for (const item of result.tests.slice(reported)) console.log(item.skipped ? "SKIP" : item.ok ? "PASS" : "FAIL", item.name, item.error || "");
    reported = result.tests.length;
  }
  await sleep(250);
}
const result = window.__vivverQAResult;
for (const item of result.tests.slice(reported)) console.log(item.skipped ? "SKIP" : item.ok ? "PASS" : "FAIL", item.name, item.error || "");
result.unhandledErrors = unhandled;
await writeFile(path.join(root,"build/dom-test-results.json"),JSON.stringify(result,null,2));
console.log(JSON.stringify({passed:result.passed,failed:result.failed,skipped:result.skipped,unhandledErrors:unhandled}));
window.__vivverContadorV1?.stop();
await window.happyDOM.close();
process.exitCode = result.failed || unhandled.length ? 1 : 0;
