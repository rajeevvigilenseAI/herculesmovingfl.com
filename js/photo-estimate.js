/**
 * estimate.html: the move with photos by room, the price, the customer, the item list, the PDF.
 *
 * The CRM does the work (app/api/photo-quote there): it prices the move from the office's own price
 * list, saves the lead and the photos, has the photos read, and makes the PDF. This page only asks
 * and shows. After the contact step it holds a key ("token") to this one estimate, kept for the tab,
 * so a reload carries on where the customer was.
 */
(function () {
  "use strict";

  var HB = window.HerculesBooking || {};
  var API = HB.config.crmUrl + "/api/photo-quote";
  var CATALOG = (window.HerculesEstimate && window.HerculesEstimate.ITEMS) || [];
  var KEY = "hq_estimate";
  var PREFILL = "hq_estimate_prefill";
  var ROOMS = ["Living room", "Bedroom 1", "Bedroom 2", "Bedroom 3", "Kitchen & dining", "Office", "Garage & storage", "Patio & outdoor", "Boxes", "Other"];
  var STEPS = ["move", "price", "contact", "items"];
  var MAX_PHOTOS = 30;
  var UPLOADS_AT_ONCE = 3;
  var READ_WAIT_MS = 150000;

  var token = "";
  var known = false; // the CRM already has their name and phone: staff sent the link, or they entered them before a reload
  var fromQuoteForm = false; // already counted as a lead by the form they came from
  var sentPhone = "";
  var shots = []; // { id, room, src, status: waiting | saving | saved | error, error, broken, read }
  var items = [];
  var step = "";
  // A phone or tablet: a tapped room offers its camera. On a computer it opens the files straight away.
  var hasCamera = !!window.matchMedia && matchMedia("(pointer: coarse)").matches;
  var picking = ""; // the room the next photo is for

  function $(id) { return document.getElementById(id); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, props, kids) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k.indexOf("aria-") === 0) node.setAttribute(k, props[k]);
      else node[k] = props[k];
    });
    (kids || []).forEach(function (kid) { if (kid) node.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid); });
    return node;
  }
  function money(n) { return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  /** The page's words. /es/cotizacion loads js/estimate/es.js first; in English every text is itself. */
  function t(text, values) {
    var found = window.HerculesText && window.HerculesText[text];
    if (!found) (window.HerculesTextRules || []).some(function (rule) { if (rule[0].test(text)) found = text.replace(rule[0], rule[1]); return found; });
    return (found || text).replace(/\{(\w+)\}/g, function (all, key) { return values && key in values ? values[key] : all; });
  }
  function plural(n, word) { return n + " " + t(word + (n === 1 ? "" : "s")); }
  function remember(value) {
    token = value;
    try { if (value) sessionStorage.setItem(KEY, value); else sessionStorage.removeItem(KEY); } catch (e) { /* private browsing */ }
  }

  /* ---------------------------------------------------------- the CRM */

  function call(path, options) {
    return fetch(API + path, options).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.ok) return data;
        var err = new Error(t(data.error || "That did not work. Please try again, or call us at 754-354-2008."));
        err.status = res.status;
        throw err;
      });
    }, function () {
      throw new Error(t("No connection. Check your internet and try again, or call us at 754-354-2008."));
    });
  }
  function post(path, body) {
    return call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  }

  /* -------------------------------------------------------- the steps */

  function panel(name) { return $("step-" + name); }
  function fail(name, message) { panel(name).querySelector("[data-error]").textContent = message || ""; }

  function show(name) {
    step = name;
    all(".step").forEach(function (s) { s.hidden = s !== panel(name); });
    $("loading").hidden = true;
    $("intro").hidden = name !== "move";
    var at = STEPS.indexOf(name);
    $("progress").hidden = $("count").hidden = at < 0;
    $("progress").firstElementChild.style.width = ((at + 1) / STEPS.length) * 100 + "%";
    $("count").textContent = t("Step {n} of {all}", { n: at + 1, all: STEPS.length });
    if (name === "move") { drawPicker(); drawRooms(); }
    window.scrollTo(0, 0);
    var title = all("h2", panel(name)).filter(function (h) { return h.offsetParent; })[0];
    if (title) title.focus({ preventScroll: true });
  }

  /** Runs a button's work once at a time, with its label saying so. */
  function busy(button, label, work) {
    if (button.disabled) return;
    var was = button.textContent;
    button.disabled = true;
    button.textContent = label;
    work().then(null, function (err) { return err; }).then(function (err) {
      button.disabled = false;
      button.textContent = was;
      if (err instanceof Error) {
        // The key no longer opens anything: start over with what is still on the screen.
        if (err.status === 404 && token) startOver();
        fail(step, err.message);
      }
    });
  }

  /* ----------------------------------------------------- 1. the move */

  function suggestFor(input) {
    var box = el("div", { className: "suggest" });
    input.parentNode.insertBefore(box, input);
    var ul = el("ul", { hidden: true });
    box.appendChild(input);
    box.appendChild(ul);
    var found = [], on = -1;
    function close() { ul.hidden = true; on = -1; }
    function pick(i) { input.value = found[i].label; close(); }
    function draw() {
      ul.textContent = "";
      found.forEach(function (place, i) {
        var li = el("li", { textContent: place.label, className: i === on ? "on" : "" });
        li.addEventListener("mousedown", function (e) { e.preventDefault(); pick(i); });
        ul.appendChild(li);
      });
      ul.hidden = !found.length;
    }
    input.addEventListener("input", function () { found = HB.places ? HB.places.suggest(input.value) : []; on = -1; draw(); });
    input.addEventListener("blur", close);
    input.addEventListener("keydown", function (e) {
      if (ul.hidden) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        on = (on + (e.key === "ArrowDown" ? 1 : found.length)) % found.length;
        draw();
      } else if (e.key === "Enter" && on >= 0) { e.preventDefault(); pick(on); }
      else if (e.key === "Escape") close();
    });
  }

  function accessOf(end) {
    var kind = $(end + "-access").value;
    return { kind: kind, flights: kind === "stairs" ? Math.max(1, parseInt($(end + "-flights").value, 10) || 1) : 0 };
  }
  function setAccess(end, access) {
    $(end + "-access").value = access.kind;
    if (access.flights) $(end + "-flights").value = access.flights;
    $(end + "-flights-row").hidden = access.kind !== "stairs";
  }
  function sizeOf() { var on = document.querySelector("#sizes input:checked"); return on ? Number(on.value) : null; }

  function route() {
    var tidy = HB.places ? HB.places.tidy : function (t) { return t.trim(); };
    return {
      from: tidy($("from").value),
      to: tidy($("to").value),
      size: sizeOf(),
      fromAccess: accessOf("from"),
      toAccess: accessOf("to"),
      special: all("#specials input:checked").map(function (i) { return i.value; })
    };
  }

  function getPrice() {
    fail("move");
    var r = route();
    if (!r.from) return fail("move", t("Please enter your pickup address."));
    if (!r.to) return fail("move", t("Please enter your drop-off address."));
    if (r.size === null) return fail("move", t("Please choose how much you are moving."));
    busy(panel("move").querySelector("[type=submit]"), t("Working it out…"), function () {
      return post("/price", r).then(function (data) {
        drawPrice(data.price);
        show("price");
      });
    });
  }

  /* ---------------------------------------------------- 2. the price */

  function drawPrice(price) {
    $("price-box").hidden = !price;
    panel("price").querySelector("[data-call]").hidden = !!price;
    $("price-next").textContent = t(price ? "Get my PDF estimate" : "Leave my details");
    if (!price) return;
    $("price-total").textContent = money(price.total);
    $("price-sub").textContent = t("{hours}, 2 movers and a truck, about {miles}", { hours: plural(price.hours, "hour"), miles: plural(Math.max(1, price.miles), "mile") });
    var body = $("price-rows");
    body.textContent = "";
    price.rows.forEach(function (row) {
      var detail = row.qty && row.rate ? t("{qty} at {rate}", { qty: t(row.qty), rate: t(row.rate) }) : t(row.qty || row.rate);
      body.appendChild(el("tr", {}, [el("td", {}, [t(row.label), detail ? el("small", { textContent: detail }) : null]), el("td", { textContent: money(row.amount) })]));
    });
    body.appendChild(el("tr", { className: "sum" }, [el("td", { textContent: t("Estimated total") }), el("td", { textContent: money(price.total) })]));
  }

  /* ------------------------------------------------- 3. the customer */

  function today() {
    var t = new Date();
    t.setMinutes(t.getMinutes() - t.getTimezoneOffset());
    return t.toISOString().slice(0, 10);
  }

  function cameFrom() {
    var src = HB.leadSource ? HB.leadSource() : {};
    var from = [src.utm_source, src.utm_campaign, src.utm_content].filter(Boolean).join(" / ") ||
      (src.fbclid ? "facebook" : src.gclid ? "google ads" : src.oppref ? "chatgpt ads" : "");
    // The office sees this on the lead, so they know to answer in Spanish.
    return document.documentElement.lang === "es" ? (from ? from + ", " : "") + "Spanish page" : from;
  }

  function sendContact() {
    fail("contact");
    if ($("website").value) return; // a bot filled the hidden box
    var c = {
      name: $("name").value.trim(),
      phone: $("phone").value.trim(),
      email: $("email").value.trim(),
      moveDate: $("date").value,
      flexible: $("flexible").checked,
      cameFrom: cameFrom()
    };
    // Another phone number is another customer: never the estimate already begun.
    if (token && !known && c.phone !== sentPhone) startOver();
    busy(panel("contact").querySelector("[type=submit]"), t("Saving…"), function () {
      return post("", Object.assign({ token: token }, route(), c)).then(function (data) {
        var isNew = !token;
        remember(data.token);
        forgetPicked();
        sentPhone = c.phone;
        drawPrice(data.estimate.price);
        if (isNew && !fromQuoteForm && HB.trackConversion) {
          HB.trackConversion({ estimatedPrice: data.estimate.price && data.estimate.price.total }, {
            email: c.email, phone: c.phone, firstName: c.name.split(/\s+/)[0], lastName: c.name.split(/\s+/).slice(1).join(" ")
          });
        }
        openList();
      });
    });
  }

  /* ------------------------------------------------------ the photos */

  var ROOM_EMOJI = { "Living room": "🛋️", "Kitchen & dining": "🍽️", "Office": "🖥️", "Garage & storage": "🧰", "Patio & outdoor": "🪴", "Boxes": "📦", "Other": "➕" };

  /** The rooms this home has, and any that already hold a photo or an item. */
  function rooms() {
    var size = sizeOf();
    var bedrooms = size === 5 || !size ? 1 : Math.min(size, 3);
    return ROOMS.filter(function (room) {
      var n = /^Bedroom (\d)/.exec(room);
      return !n || Number(n[1]) <= bedrooms ||
        shots.some(function (s) { return s.room === room; }) || items.some(function (i) { return i.room === room; });
    });
  }

  /* ------------------------------------------- the item picker */

  /** Shown for "A few items". The list of items is the only record: tiles read it and change it. */
  function drawPicker() {
    var picker = window.HerculesPicker;
    $("few").hidden = !picker || sizeOf() !== 5;
    if ($("few").hidden) return;
    function row(it) { return items.filter(function (i) { return i.item === it.name; })[0]; }
    picker.draw($("picker"), picker.LIST, function (it) { return row(it) ? count(row(it)) : 0; }, pickItem);
  }

  function pickItem(it, n) {
    var now = items.filter(function (i) { return i.item === it.name; })[0];
    if (!n) items = items.filter(function (i) { return i !== now; });
    else if (now) { now.qty = String(n); now.own = true; }
    else items.push({ item: it.name, qty: String(n), room: it.room, handling: "", unsure: false, own: true });
  }

  /** Items tapped on another page of the site: /estimate?items=sofa.2,fridge.1 */
  function takePicked() {
    var picker = window.HerculesPicker;
    var picked = picker ? picker.read(new URLSearchParams(location.search).get("items")) : {};
    if (!Object.keys(picked).length) return false;
    all("#sizes input").forEach(function (i) { i.checked = i.value === "5"; });
    picker.LIST.forEach(function (it) { if (picked[it.id]) pickItem(it, picked[it.id]); });
    picker.CALL_FIRST.forEach(function (it) {
      if (picked[it.id]) all("#specials input").forEach(function (i) { if (i.value === it.special) i.checked = true; });
    });
    return true;
  }

  /** Once saved or used, so a reload does not start over from the address. */
  function forgetPicked() {
    var at = new URL(location.href);
    if (!at.searchParams.has("items")) return;
    at.searchParams.delete("items");
    history.replaceState(null, "", at.pathname + at.search + at.hash);
  }

  function drawRooms() {
    var box = $("rooms");
    box.textContent = "";
    rooms().forEach(function (room) {
      var n = shots.filter(function (s) { return s.room === room; }).length;
      var open = hasCamera && room === picking;
      var tile = el("button", { type: "button", className: (n ? "has" : "") + (open ? " open" : "") }, [
        el("b", { textContent: ROOM_EMOJI[room] || "🛏️", "aria-hidden": "true" }), t(room),
        el("small", { textContent: n ? plural(n, "photo") : t("Add photos") })
      ]);
      if (hasCamera) tile.setAttribute("aria-expanded", String(open));
      tile.addEventListener("click", function () { tapRoom(room); });
      box.appendChild(tile);
    });
    var at = hasCamera ? rooms().indexOf(picking) : -1;
    // Right under the tapped room: after the last tile of its row of three.
    if (at >= 0) box.insertBefore(drawPick(), box.children[at - at % 3 + 3] || null);
    var strip = $("shots");
    strip.textContent = "";
    rooms().forEach(function (room) {
      shots.forEach(function (s) { if (s.room === room) strip.appendChild(drawShot(s)); });
    });
  }

  function tapRoom(room) {
    if (!hasCamera) { picking = room; return $("choose").click(); }
    picking = picking === room ? "" : room;
    drawRooms();
    var tile = $("rooms").querySelectorAll("button[aria-expanded]")[rooms().indexOf(room)];
    if (tile) tile.focus({ preventScroll: true });
  }

  /** The two ways to add a photo of the tapped room. */
  function drawPick() {
    function way(id, text) {
      var button = el("button", { type: "button", className: "btn" + (id === "take" ? "" : " ghost"), textContent: text, "aria-label": text.replace(/^\S+ /, "") + ", " + t(picking) });
      button.addEventListener("click", function () { $(id).click(); });
      return button;
    }
    return el("div", { className: "pick" }, [way("take", "📷 " + t("Take photo")), way("choose", "🖼️ " + t("Choose photos"))]);
  }

  function drawShot(shot) {
    var remove = el("button", { type: "button", className: "x", "aria-label": t("Remove this photo of {room}", { room: t(shot.room) }) });
    remove.addEventListener("click", function () { removePhoto(shot); });
    var retry = null;
    if (shot.status === "error") {
      retry = el("button", { type: "button", className: "retry", textContent: shot.error });
      retry.addEventListener("click", function () { if (!shot.broken) { shot.status = "waiting"; upload(); } });
    }
    var saving = shot.status === "saving";
    var img = el("img", { src: shot.src, alt: t("Photo of {room}", { room: t(shot.room) }) });
    // A file this browser cannot show (some HEIC photos on a computer): say so now, not at the end.
    img.addEventListener("error", function () { if (shot.status === "waiting") { cannotOpen(shot); drawRooms(); } });
    return el("div", { className: "shot" + (saving ? " busy" : "") }, [
      img, el("em", { textContent: t(shot.room) }), retry, saving ? null : remove
    ]);
  }

  function cannotOpen(shot) {
    shot.status = "error";
    shot.broken = true;
    shot.error = t("This photo can't be opened. Remove it.");
  }

  function addPhotos(room, files) {
    var picked = Array.prototype.slice.call(files || []), space = MAX_PHOTOS - shots.length;
    $("photo-error").textContent = picked.length > space ? t("You can add up to {max} photos, so {left} did not fit.", { max: MAX_PHOTOS, left: plural(picked.length - space, "photo") }) : "";
    picked.slice(0, Math.max(0, space)).forEach(function (file) {
      shots.push({ id: "", room: room, src: URL.createObjectURL(file), status: "waiting" });
    });
    upload();
  }

  /**
   * Sends the waiting photos, a few side by side. They wait in the browser until the contact step:
   * there is no estimate to save them on before that.
   */
  function upload() {
    if (token) shots.forEach(function (shot) {
      var going = shots.filter(function (s) { return s.status === "saving"; }).length;
      if (shot.status !== "waiting" || going >= UPLOADS_AT_ONCE) return;
      shot.status = "saving";
      smallJpeg(shot.src).then(function (blob) {
        var form = new FormData();
        form.append("room", shot.room);
        form.append("file", blob, "photo.jpg");
        return call("/" + token + "/photos", { method: "POST", body: form });
      }).then(function (data) {
        shot.id = data.photo.id;
        shot.status = "saved";
      }, function (err) {
        if (err.cannotOpen) return cannotOpen(shot);
        shot.status = "error";
        shot.error = err.status ? err.message : t("Not saved. Tap to try again.");
      }).then(upload);
    });
    drawRooms();
  }

  /** Resolves once no photo is on its way any more. */
  function uploadsDone() {
    var left = shots.filter(function (s) { return s.status === "waiting" || s.status === "saving"; }).length;
    if (!left) return Promise.resolve();
    $("reading-text").textContent = t("Saving {photos}…", { photos: plural(left, "photo") });
    return new Promise(function (resolve) { setTimeout(resolve, 300); }).then(uploadsDone);
  }

  /** Lets go of the estimate behind the key. Photos picked in this tab are sent again to the next one. */
  function startOver() {
    remember("");
    known = false;
    $("who").hidden = false;
    items = items.filter(function (i) { return i.own; }); // what they tapped or typed here stays, like their photos
    shots = shots.filter(function (s) { return s.src.indexOf("blob:") === 0; });
    shots.forEach(function (s) { if (!s.broken) { s.id = ""; s.status = "waiting"; s.read = false; } });
    drawRooms();
  }

  /** At most 1600 px and always JPEG, which also turns an iPhone's HEIC into something we can read. */
  function smallJpeg(src) {
    return new Promise(function (resolve, reject) {
      function no() { var e = new Error(); e.cannotOpen = true; reject(e); }
      var img = new Image();
      img.onerror = no;
      img.onload = function () {
        var scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        var canvas = el("canvas", { width: Math.round(img.naturalWidth * scale), height: Math.round(img.naturalHeight * scale) });
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (blob) { if (blob) resolve(blob); else no(); }, "image/jpeg", 0.82);
      };
      img.src = src;
    });
  }

  function removePhoto(shot) {
    function drop() { shots = shots.filter(function (s) { return s !== shot; }); drawRooms(); }
    if (shot.status !== "saved") return drop();
    call("/" + token + "/photos/" + shot.id, { method: "DELETE" }).then(drop, function (err) {
      if (err.status === 404) drop(); else $("photo-error").textContent = err.message;
    });
  }

  /* ----------------------------------------------------- 4. the list */

  /** The list step: photos not looked at yet are saved and read first. */
  function openList() {
    show("items");
    reading(true);
    shots.forEach(function (s) { if (s.status === "error" && !s.broken) s.status = "waiting"; });
    upload();
    uploadsDone().then(function () {
      var failed = shots.filter(function (s) { return s.status === "error"; }).length;
      var lost = failed ? t("{photos} could not be saved. Go back to try again, or add those items here.", { photos: plural(failed, "photo") }) : "";
      if (!shots.some(function (s) { return s.status === "saved" && !s.read; })) return drawItems(lost);
      return readPhotos(lost);
    });
  }

  function readPhotos(lost) {
    var sorry = t("We could not read your photos. Add your main items here, or go straight to your estimate.");
    $("reading-text").textContent = t("Listing what is in your photos. This can take a minute.");
    return post("/" + token + "/read").then(function (data) {
      return data.reading ? waitForList(Date.now() + READ_WAIT_MS) : call("/" + token).then(function (d) { return d.estimate; });
    }).then(function (estimate) {
      if (!estimate.readFailed) shots.forEach(function (s) { if (s.status === "saved") s.read = true; });
      // What the customer added or changed themselves stays as they left it.
      var own = items.filter(function (i) { return i.own; });
      items = own.concat(estimate.items.filter(function (i) {
        return !own.some(function (t) { return t.item.toLowerCase() === i.item.toLowerCase() && t.room === i.room; });
      }));
      drawItems(lost || (estimate.readFailed && !estimate.items.length ? sorry : ""));
    }, function () { drawItems(sorry); });
  }

  function waitForList(until) {
    return new Promise(function (resolve) { setTimeout(resolve, 2500); }).then(function () {
      // One missed answer is no reason to give up; the next try may get through.
      return call("/" + token).then(function (d) { return d.estimate; }, function (err) { if (err.status) throw err; return { reading: true }; });
    }).then(function (estimate) {
      if (!estimate.reading) return estimate;
      if (Date.now() > until) throw new Error("The photos are taking too long.");
      return waitForList(until);
    });
  }

  function reading(on) { $("reading").hidden = !on; $("list").hidden = on; }

  /** The picture for an item: the closest name in the site's own item list. */
  var PLAIN = /^(large|small|medium|big|tall|or|with|and|a|of|the|to)$/;
  function emojiFor(name) {
    var words = name.toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w && !PLAIN.test(w); });
    var best = "📦", bestScore = 0;
    CATALOG.forEach(function (it) {
      var own = " " + (it.name + " " + (it.alt || "")).toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
      var score = words.filter(function (w) { return own.indexOf(" " + w + " ") >= 0 || own.indexOf(" " + w.replace(/e?s$/, "") + " ") >= 0; }).length;
      if (score > bestScore) { best = it.emoji; bestScore = score; }
    });
    return best;
  }
  function count(item) { return parseInt(String(item.qty).replace(/\D/g, ""), 10) || 1; }

  function drawItems(hint) {
    reading(false);
    $("list-hint").textContent = hint ||
      t(items.length ? "Check the list. Change the numbers, remove what stays, and add what is missing." : "Add your main items so they are on your estimate, or go straight to it.");
    var box = $("items");
    box.textContent = "";
    var order = ROOMS.concat("");
    items.forEach(function (i) { if (order.indexOf(i.room) < 0) order.push(i.room); });
    order.forEach(function (room) {
      var here = items.filter(function (i) { return i.room === room; });
      if (!here.length) return;
      var total = here.reduce(function (n, i) { return n + count(i); }, 0);
      box.appendChild(el("div", { className: "group" }, [
        el("h3", {}, [t(room || "Other things"), el("span", { textContent: plural(total, "item") })]),
        el("ul", {}, here.map(drawItem))
      ]));
    });
    var pick = $("add-room"), was = pick.value;
    pick.textContent = "";
    rooms().forEach(function (room) { pick.appendChild(el("option", { value: room, textContent: t(room) })); });
    if (was) pick.value = was;
  }

  /** The mark helps only while it is rare; the line above the list already asks them to check it all. */
  function doubtful(item) {
    return item.unsure && items.filter(function (i) { return i.unsure; }).length <= Math.max(2, items.length / 4);
  }

  function drawItem(item) {
    function set(n) { item.qty = String(n); item.unsure = false; item.own = true; drawItems(); }
    var less = el("button", { type: "button", textContent: "−", disabled: count(item) < 2, "aria-label": t("One less") + ": " + t(item.item) });
    var more = el("button", { type: "button", textContent: "+", "aria-label": t("One more") + ": " + t(item.item) });
    var drop = el("button", { type: "button", className: "drop", textContent: "×", "aria-label": t("Remove") + ": " + t(item.item) });
    less.addEventListener("click", function () { set(count(item) - 1); });
    more.addEventListener("click", function () { set(Math.min(999, count(item) + 1)); });
    drop.addEventListener("click", function () { items = items.filter(function (i) { return i !== item; }); drawItems(); });
    return el("li", {}, [
      el("span", { className: "emo", textContent: emojiFor(item.item), "aria-hidden": "true" }),
      el("span", { className: "name" }, [t(item.item),
        doubtful(item) ? el("small", { className: "unsure", textContent: t("Please check this one") }) : item.handling ? el("small", { textContent: t(item.handling) }) : null]),
      el("span", { className: "qty" }, [less, el("output", { textContent: String(count(item)) }), more]),
      drop
    ]);
  }

  function addItem() {
    var name = $("add-item").value.trim();
    if (!name) return;
    // The office reads English: a name picked from our own list goes back to it.
    var known = CATALOG.filter(function (it) { return t(it.name).toLowerCase() === name.toLowerCase(); })[0];
    items.push({ item: known ? known.name : name, qty: "1", room: $("add-room").value, handling: "", unsure: false, own: true });
    $("add-item").value = "";
    drawItems();
    $("add-item").focus();
  }

  function finish() {
    fail("items");
    busy($("finish"), t("Making your PDF…"), function () {
      return post("/" + token + "/finish", { items: items }).then(function (data) {
        // The server also adds what was ticked at the start.
        items = data.estimate.items;
        drawDone(data.estimate, data.emailed);
        show("done");
      });
    });
  }

  function drawDone(estimate, emailed) {
    $("done-pdf").hidden = !estimate.hasPdf;
    panel("done").querySelector("[data-call]").hidden = estimate.hasPdf;
    if (!estimate.hasPdf) return;
    $("done-total").textContent = money(estimate.price.total);
    $("done-sub").textContent = t("Service charge included.") + (emailed ? " " + t("We emailed you the PDF too.") : "");
    $("pdf").href = API + "/" + token + "/pdf";
    $("deposit").href = API + "/" + token + "/deposit";
  }

  /* ------------------------------------------------------- starting up */

  function fillMove(m) {
    if (m.from) $("from").value = m.from;
    if (m.to) $("to").value = m.to;
    if (m.fromAccess) setAccess("from", m.fromAccess);
    if (m.toAccess) setAccess("to", m.toAccess);
    if (m.moveDate && m.moveDate >= today()) $("date").value = m.moveDate;
    $("flexible").checked = !!m.flexible;
    all("#sizes input").forEach(function (i) { i.checked = m.size != null && Number(i.value) === m.size; });
    all("#specials input").forEach(function (i) { i.checked = (m.special || []).indexOf(i.value) >= 0; });
  }

  /** Carries on with an estimate already begun, or a link our office sent. */
  function resume() {
    all(".step").forEach(function (s) { s.hidden = true; });
    $("loading").hidden = false;
    call("/" + token).then(function (data) {
      var e = data.estimate;
      known = e.known || !!e.move;
      $("who").hidden = known;
      if (known) $("email-hint").textContent = t("(optional, we send the PDF here)");
      if (!e.move) { fillMove(data.prefill || {}); takePicked(); return show("move"); }
      fillMove(e.move);
      drawPrice(e.price);
      shots = e.photos.map(function (p) { return { id: p.id, room: p.room, src: API + "/" + token + "/photos/" + p.id, status: "saved", read: e.items.length > 0 }; });
      items = e.items;
      // Back with new taps from the small moves page: those come before the estimate already made.
      if (takePicked()) { forgetPicked(); return show("move"); }
      if (e.finished) { drawDone(e, false); drawItems(); return show("done"); }
      openList();
    }, function (err) {
      if (err.status === 404) remember("");
      show("move");
      if (err.status !== 404) fail("move", err.message);
    });
  }

  // Details typed on the homepage or the /quote form, so nothing is asked twice.
  function takePrefill() {
    var p = null;
    try { p = JSON.parse(sessionStorage.getItem(PREFILL) || "null"); sessionStorage.removeItem(PREFILL); } catch (e) { /* nothing to carry over */ }
    if (!p) return;
    fillMove(p);
    ["name", "phone", "email"].forEach(function (k) { if (p[k]) $(k).value = p[k]; });
    fromQuoteForm = !!p.sent;
  }

  suggestFor($("from"));
  suggestFor($("to"));
  ["from", "to"].forEach(function (end) {
    $(end + "-access").addEventListener("change", function () { $(end + "-flights-row").hidden = this.value !== "stairs"; });
  });
  CATALOG.forEach(function (it) { $("item-names").appendChild(el("option", { value: t(it.name) })); });
  $("date").min = today();
  panel("move").addEventListener("submit", function (e) { e.preventDefault(); getPrice(); });
  panel("contact").addEventListener("submit", function (e) { e.preventDefault(); sendContact(); });
  $("add").addEventListener("submit", function (e) { e.preventDefault(); addItem(); });
  $("sizes").addEventListener("change", function () { drawPicker(); drawRooms(); });
  if (hasCamera) $("photo-how").textContent = t("Tap a room, then take a photo or choose one you have.");
  ["take", "choose"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      addPhotos(picking, this.files);
      this.value = ""; // so the same photo can be picked again
    });
  });
  $("finish").addEventListener("click", finish);
  all("[data-go]").forEach(function (b) {
    b.addEventListener("click", function () { fail(step === "done" || step === "price" ? "items" : step); show(b.getAttribute("data-go")); });
  });

  try { token = sessionStorage.getItem(KEY) || ""; } catch (e) { /* private browsing */ }
  token = token || window.HerculesEstimateToken || "";
  if (token) resume();
  else { takePrefill(); takePicked(); show("move"); }
})();
