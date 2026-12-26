/*
 * Atlas · mejoras del editor de notas (rama muse-review)
 *
 * Parche en tiempo de ejecución, sin dependencias, que añade sobre la app ya
 * compilada:
 *   1. Deshacer / rehacer con dos flechas en la barra superior (y Ctrl+Z /
 *      Ctrl+Shift+Z en el teclado).
 *   2. Botones A− / A+ para cambiar el tamaño del texto mientras se escribe
 *      (se guarda en los ajustes, como el control de Ajustes, y afecta también
 *      al modo lectura).
 *   3. El campo de escritura deja de parecer una ventanita: sin borde, sin
 *      fondo de tarjeta y creciendo solo con el texto (sin scroll interno).
 *
 * La fuente de verdad para el próximo build está en src/NoteEditor.tsx; este
 * archivo replica el mismo comportamiento sobre el bundle publicado mientras
 * tanto. Es idempotente: se puede ejecutar varias veces sin duplicar nada.
 */
(function () {
  "use strict";

  var STYLE_ID = "atlas-editor-patch-styles";

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".atlas-ebtn{border:0;border-radius:9999px;padding:.45rem .55rem;background:transparent;color:var(--dim);font-weight:800;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;min-width:2.25rem;min-height:2.25rem;font-family:inherit}",
      ".atlas-ebtn:disabled{opacity:.35;cursor:default}",
      ".atlas-ebtn:not(:disabled):hover{background:var(--surface-alt);color:var(--text)}",
      ".atlas-esep{width:1px;height:1.25rem;background:var(--border);margin:0 .15rem;align-self:center}",
      "textarea#note-body{resize:none !important}",
    ].join("\n");
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }

  // ---------- historial deshacer/rehacer, uno por textarea ----------
  var histories = new WeakMap();

  function histFor(ta) {
    var h = histories.get(ta);
    if (!h) {
      h = { past: [], future: [], lastValue: ta.value, lastSel: ta.selectionStart || 0, lastPush: 0 };
      histories.set(ta, h);
    }
    return h;
  }

  // Cambia el valor del textarea de forma que React (controlado) lo reciba y
  // guarde con su autosave habitual.
  function setTaValue(ta, v) {
    var proto = window.HTMLTextAreaElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(ta, v);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function grow(ta) {
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + "px";
  }

  function updateButtons(ta) {
    var h = histFor(ta);
    var u = document.getElementById("atlas-undo");
    var r = document.getElementById("atlas-redo");
    if (u) u.disabled = h.past.length === 0;
    if (r) r.disabled = h.future.length === 0;
  }

  function onInput(ta) {
    var h = histFor(ta);
    var now = Date.now();
    if (h.lastValue !== ta.value) {
      if (now - h.lastPush < 800 && h.past.length > 0) {
        // escritura continua: se agrupa en un solo paso de deshacer
        h.past[h.past.length - 1] = { v: h.lastValue, sel: h.lastSel };
      } else {
        h.past.push({ v: h.lastValue, sel: h.lastSel });
        if (h.past.length > 200) h.past.shift();
      }
      h.future.length = 0;
      h.lastValue = ta.value;
      h.lastSel = ta.selectionStart || 0;
      h.lastPush = now;
      updateButtons(ta);
    }
    grow(ta);
  }

  function undo(ta) {
    var h = histFor(ta);
    if (!h.past.length) return;
    var cur = { v: ta.value, sel: ta.selectionStart || 0 };
    var p = h.past.pop();
    h.future.push(cur);
    h.lastValue = p.v;
    h.lastSel = p.sel;
    h.lastPush = Date.now();
    setTaValue(ta, p.v);
    updateButtons(ta);
    setTimeout(function () {
      ta.focus();
      try { ta.setSelectionRange(p.sel, p.sel); } catch (e) { /* sin selección */ }
      grow(ta);
    }, 0);
  }

  function redo(ta) {
    var h = histFor(ta);
    if (!h.future.length) return;
    var cur = { v: ta.value, sel: ta.selectionStart || 0 };
    var n = h.future.pop();
    h.past.push(cur);
    h.lastValue = n.v;
    h.lastSel = n.sel;
    h.lastPush = Date.now();
    setTaValue(ta, n.v);
    updateButtons(ta);
    setTimeout(function () {
      ta.focus();
      try { ta.setSelectionRange(n.sel, n.sel); } catch (e) { /* sin selección */ }
      grow(ta);
    }, 0);
  }

  // ---------- tamaño del texto (misma clave que Ajustes: settings.textSize) ----------
  function readStore() {
    try { return JSON.parse(localStorage.getItem("atlas.v1") || "{}"); } catch (e) { return {}; }
  }

  function readSize() {
    var s = readStore();
    var n = Number((s.settings && s.settings.textSize) || "16");
    return isFinite(n) ? n : 16;
  }

  function writeSize(n) {
    n = Math.min(24, Math.max(13, Math.round(n)));
    try {
      var s = readStore();
      s.settings = s.settings || {};
      s.settings.textSize = String(n);
      localStorage.setItem("atlas.v1", JSON.stringify(s));
    } catch (e) { /* almacenamiento bloqueado: el cambio vale solo en pantalla */ }
    var root = document.querySelector(".app-root");
    if (root) root.style.setProperty("--note-size", n + "px");
    var ta = document.getElementById("note-body");
    if (ta) { ta.style.fontSize = n + "px"; grow(ta); }
  }

  // ---------- quitar la ventanita del área de escritura ----------
  function deCard(ta) {
    var card = ta.closest("div.rounded-3xl, div.rounded-2xl");
    if (!card) return;
    var bg = card.style.background || "";
    if (!bg || bg.indexOf("var(--surface)") !== -1) {
      // sin color de nota propio: el área se integra con el fondo de la página
      card.style.background = "transparent";
      card.style.border = "none";
      card.classList.remove("rounded-3xl", "p-3");
      card.style.padding = "0";
    } else {
      // nota con color propio: se conserva el color, pero sin borde de tarjeta
      card.style.border = "none";
    }
  }

  // ---------- botones en la barra superior del editor ----------
  function mkBtn(id, label, title, text, fontSize) {
    var b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.className = "atlas-ebtn";
    b.setAttribute("aria-label", label);
    b.title = title;
    b.textContent = text;
    b.style.fontSize = fontSize;
    return b;
  }

  function ensureButtons() {
    var anchor = document.querySelector('button[aria-label="Buscar en el texto"]');
    if (!anchor || !anchor.parentNode) return;
    if (document.getElementById("atlas-undo")) return;

    var undoB = mkBtn("atlas-undo", "Deshacer", "Deshacer (Ctrl+Z)", "↶", "1.15rem");
    var redoB = mkBtn("atlas-redo", "Rehacer", "Rehacer (Ctrl+Shift+Z)", "↷", "1.15rem");
    var sep = document.createElement("span");
    sep.className = "atlas-esep";
    sep.setAttribute("aria-hidden", "true");
    var minus = mkBtn("atlas-size-down", "Reducir tamaño del texto", "Texto más pequeño (A−)", "A−", "0.85rem");
    var plus = mkBtn("atlas-size-up", "Ampliar tamaño del texto", "Texto más grande (A+)", "A+", "1rem");

    undoB.addEventListener("click", function () { var ta = document.getElementById("note-body"); if (ta) undo(ta); });
    redoB.addEventListener("click", function () { var ta = document.getElementById("note-body"); if (ta) redo(ta); });
    minus.addEventListener("click", function () { writeSize(readSize() - 1); });
    plus.addEventListener("click", function () { writeSize(readSize() + 1); });

    var p = anchor.parentNode;
    p.insertBefore(plus, anchor);
    p.insertBefore(minus, anchor);
    p.insertBefore(sep, anchor);
    p.insertBefore(redoB, anchor);
    p.insertBefore(undoB, anchor);
  }

  function setupTextarea(ta) {
    ta.setAttribute("data-atlas-enhanced", "1");
    histFor(ta);
    ta.addEventListener("input", function () { onInput(ta); });
    ta.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        var k = (e.key || "").toLowerCase();
        if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(ta); }
        else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(ta); }
      }
    });
    grow(ta);
  }

  function enhance() {
    ensureStyles();
    var ta = document.getElementById("note-body");
    if (!ta) return;
    if (ta.getAttribute("data-atlas-enhanced") !== "1") setupTextarea(ta);
    deCard(ta);
    ensureButtons();
    updateButtons(ta);
  }

  var mo = new MutationObserver(function () { enhance(); });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", enhance);
  }
  enhance();
})();
