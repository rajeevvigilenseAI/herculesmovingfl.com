/**
 * "Tap what you are moving": tiles for the things people move one at a time. Used on
 * estimate.html (when "A few items" is chosen) and on small-movers.html, which hands the taps
 * over in the address: /estimate?items=sofa.2,fridge.1
 *
 *   name   what our office reads on the estimate; keep it in English
 *   label  what the tile says, when shorter; the Spanish page translates it (HerculesText)
 *   room   the group it goes under in the item list
 */
(function () {
  "use strict";

  var LIST = [
    { id: "sofa", name: "Sofa", emoji: "🛋️", room: "Living room" },
    { id: "armchair", name: "Armchair", emoji: "🪑", room: "Living room" },
    { id: "tv", name: "TV", emoji: "📺", room: "Living room" },
    { id: "bed", name: "Bed + mattress", emoji: "🛏️", room: "Bedroom 1" },
    { id: "mattress", name: "Mattress only", emoji: "🛌", room: "Bedroom 1" },
    { id: "dresser", name: "Dresser", emoji: "🗄️", room: "Bedroom 1" },
    { id: "fridge", name: "Refrigerator", label: "Fridge", emoji: "🧊", room: "Kitchen & dining" },
    { id: "washer", name: "Washer", emoji: "🧺", room: "Other" },
    { id: "dryer", name: "Dryer", emoji: "🌀", room: "Other" },
    { id: "table", name: "Dining table", emoji: "🍽️", room: "Kitchen & dining" },
    { id: "desk", name: "Desk", emoji: "🖥️", room: "Office" },
    { id: "box", name: "Box", label: "Boxes", emoji: "📦", room: "Boxes" }
  ];
  // Priced by phone: on small-movers.html they are tiles too, on the estimate page their own question.
  var CALL_FIRST = [
    { id: "piano", name: "Piano", emoji: "🎹", special: "piano" },
    { id: "safe", name: "Safe", emoji: "🔒", special: "safe" },
    { id: "pool-table", name: "Pool table", emoji: "🎱", special: "pool table" }
  ];
  var MAX = 99;

  function t(text) { return (window.HerculesText && window.HerculesText[text]) || text; }
  function node(tag, props, kids) {
    var n = document.createElement(tag);
    Object.keys(props).forEach(function (k) { if (k in n) n[k] = props[k]; else n.setAttribute(k, props[k]); });
    (kids || []).forEach(function (kid) { n.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid); });
    return n;
  }

  /** Draws the tiles. count(item) says how many are chosen; change(item, n) is told the new number. */
  function draw(root, list, count, change) {
    var focused = document.activeElement && root.contains(document.activeElement) && document.activeElement.getAttribute("data-key");
    root.textContent = "";
    root.classList.add("picker");
    list.forEach(function (item) {
      var n = count(item), label = t(item.label || item.name);
      function button(key, props, kids, to) {
        var b = node("button", Object.assign({ type: "button", "data-key": item.id + key }, props), kids);
        b.addEventListener("click", function () { change(item, Math.max(0, Math.min(MAX, to))); draw(root, list, count, change); });
        return b;
      }
      var single = !!item.special;
      var tile = node("div", { className: "pick-tile" + (n ? " on" : "") }, [
        button("", { className: "pick-main", "aria-label": single ? label : label + ", " + (n ? n + ". " + t("Add one more") : t("Add")), "aria-pressed": String(n > 0) },
          [node("b", { textContent: item.emoji, "aria-hidden": "true" }), label], single ? (n ? 0 : 1) : n + 1)
      ]);
      if (n && !single) {
        tile.appendChild(node("span", { className: "pick-count" }, [
          button("-", { textContent: "−", "aria-label": t("One less") + ": " + label }, [], n - 1),
          node("output", { textContent: String(n) }),
          button("+", { textContent: "+", "aria-label": t("One more") + ": " + label }, [], n + 1)
        ]));
      }
      root.appendChild(tile);
    });
    if (focused) {
      var again = root.querySelector('[data-key="' + focused + '"]') || root.querySelector('[data-key="' + focused.replace(/[-+]$/, "") + '"]');
      if (again) again.focus({ preventScroll: true });
    }
  }

  /** The address part for these counts, { sofa: 2 } -> "sofa.2", and back. Unknown names are dropped. */
  function write(counts) {
    return Object.keys(counts).filter(function (id) { return counts[id] > 0; }).map(function (id) { return id + "." + counts[id]; }).join(",");
  }
  function read(text) {
    var out = {};
    String(text || "").split(",").forEach(function (part) {
      var m = /^([a-z-]+)(?:\.(\d{1,2}))?$/.exec(part.trim());
      if (m && LIST.concat(CALL_FIRST).some(function (i) { return i.id === m[1]; })) out[m[1]] = Math.max(1, Number(m[2] || 1));
    });
    return out;
  }

  window.HerculesPicker = { LIST: LIST, CALL_FIRST: CALL_FIRST, draw: draw, read: read, write: write };

  // A page that only hands the taps on: <div data-picker></div> and a link marked data-picker-go.
  var root = document.querySelector("[data-picker]"), go = document.querySelector("[data-picker-go]");
  if (!root || !go) return;
  var picked = {}, base = go.getAttribute("href");
  draw(root, LIST.concat(CALL_FIRST), function (i) { return picked[i.id] || 0; }, function (i, n) {
    picked[i.id] = n;
    var items = write(picked);
    go.setAttribute("href", items ? base + "?items=" + items : base);
  });
})();
