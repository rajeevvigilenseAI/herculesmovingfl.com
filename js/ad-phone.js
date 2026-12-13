/*
 * ChatGPT ad phone number. Visitors who clicked a paid ChatGPT ad see
 * AD_NUMBER instead of the main number, so the calls and texts those ads bring
 * in can be counted. Everyone else, search engines included, sees the main
 * number, which is what the HTML always contains.
 *
 * To switch it off, set AD_NUMBER to "". A blank or invalid number changes
 * nothing on the site.
 *
 * Loaded in the <head> without defer on purpose: the numbers are swapped while
 * the page is being read, before anything is painted, so the old number never
 * flashes. If this file fails to load, the main number shows and works.
 *
 * To keep the main number somewhere, put data-keep-number on the element.
 */
(function () {
  "use strict";

  var AD_NUMBER = "7543549311";
  var MAIN_NUMBER = "7543542008";

  var KEY = "hercules_ad_phone";
  var DAY = 86400000;
  var REMEMBER_DAYS = 30;

  // Never swapped: legal text, anything marked data-keep-number, code
  // (JSON-LD included) and what customers type.
  var KEEP = "[data-keep-number],.terms-article,#terms-body,#review-summary," +
    "script,style,noscript,template,textarea,input,select,[contenteditable]";
  // Deposits go to the main number, so text about sending money keeps it.
  var PAYMENT = /zelle|venmo|cash ?app|send (?:the |your |a )?(?:\$\d+ )?(?:deposit|payment)/i;

  function usDigits(value) {
    var d = String(value || "").replace(/\D/g, "");
    if (d.length === 11 && d.charAt(0) === "1") d = d.slice(1);
    return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : "";
  }

  /* ------------------------------------------------- who clicked a paid ad */

  function cookie(name) {
    var m = new RegExp("(?:^|;\\s*)" + name + "=([^;]*)").exec(document.cookie);
    if (!m) return "";
    try { return decodeURIComponent(m[1]); } catch (err) { return m[1]; }
  }

  // Stored as "chatgpt|<time>|" or "other|<time>|<__oppref at that moment>".
  function recall() {
    var raw = "";
    try { raw = localStorage.getItem(KEY) || ""; } catch (err) {}
    var p = (raw || cookie(KEY)).split("|");
    return { ad: p[0], at: Number(p[1]) || 0, click: p.slice(2).join("|") };
  }

  function remember(ad, click) {
    var value = ad + "|" + Date.now() + "|" + (click || "");
    try { localStorage.setItem(KEY, value); } catch (err) {}
    document.cookie = KEY + "=" + encodeURIComponent(value) + ";path=/;max-age=" + REMEMBER_DAYS * 86400 + ";SameSite=Lax";
  }

  function fromChatGptAd() {
    var q = new URLSearchParams(location.search);
    var click = cookie("__oppref"); // set by the OpenAI pixel, lasts 30 days

    if (q.get("oppref")) { remember("chatgpt"); return true; }
    // Another paid ad takes over. The pixel's cookie outlives that visit, so
    // note which click it holds: only a newer ChatGPT click counts again.
    if (q.get("gclid") || q.get("fbclid")) { remember("other", click); return false; }
    if (q.get("utm_source") === "chatgpt_ads") { remember("chatgpt"); return true; }

    var last = recall();
    var fresh = Date.now() - last.at < REMEMBER_DAYS * DAY;
    if (last.ad === "chatgpt" && fresh) return true;
    if (!click || (last.ad === "other" && last.click === click)) return false;
    remember("chatgpt");
    return true;
  }

  /* ------------------------------------------------------------- swapping */

  // Same spacing and punctuation, new digits, so every format on the site is
  // covered: "1 (754) 354-2008", "+1-754-354-2008", "7543542008"...
  var PATTERN = new RegExp(
    "(^|[^\\d])((?:\\+?1[\\s.-]*)?\\(?" + MAIN_NUMBER.slice(0, 3) + "\\)?[\\s.-]*" +
      MAIN_NUMBER.slice(3, 6) + "[\\s.-]*" + MAIN_NUMBER.slice(6) + ")(?!\\d)", "g");

  function swap(text, number) {
    return String(text).replace(PATTERN, function (all, before, found) {
      var skip = found.replace(/\D/g, "").length - 10; // leading country code
      var i = 0;
      return before + found.replace(/\d/g, function (d) {
        return i++ < skip ? d : number.charAt(i - 1 - skip);
      });
    });
  }

  // Only the number in a tel: or sms: link; an sms: message stays as written.
  function swapHref(href, number) {
    var m = /^((?:tel|sms):)([^?&;]*)([\s\S]*)$/i.exec(href || "");
    return m ? m[1] + swap(m[2], number) + m[3] : href;
  }

  function keeps(el) {
    if (!el || !el.closest || el.closest(KEEP) || el.closest("head")) return true;
    // Look at the surrounding sentence or small block, not the whole page.
    for (var n = el, hops = 0; n && n !== document.body && hops < 4; n = n.parentElement, hops++) {
      var text = n.textContent;
      if (text.length > 600) break;
      if (PAYMENT.test(text)) return true;
    }
    return false;
  }

  function swapText(node, number) {
    var now = node.nodeValue;
    if (now.indexOf(MAIN_NUMBER.slice(6)) < 0) return;
    var next = swap(now, number);
    if (next !== now && !keeps(node.parentElement)) node.nodeValue = next;
  }

  function swapAttrs(el, number) {
    ["href", "aria-label"].forEach(function (name) {
      var now = el.getAttribute(name);
      if (!now || now.indexOf(MAIN_NUMBER.slice(6)) < 0) return;
      var next = name === "href" ? swapHref(now, number) : swap(now, number);
      if (next !== now && !keeps(el)) el.setAttribute(name, next);
    });
  }

  function swapTree(root, number) {
    if (root.nodeType === 3) return swapText(root, number);
    if (root.nodeType !== 1) return;
    swapAttrs(root, number);
    Array.prototype.forEach.call(root.querySelectorAll("[href],[aria-label]"), function (el) { swapAttrs(el, number); });
    var walker = document.createTreeWalker(root, 4 /* text */, null, false);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) { swapText(node, number); });
  }

  // Runs on the page as it loads and on anything scripts add later
  // (confirmations, error messages).
  function watch(number) {
    swapTree(document.documentElement, number);
    new MutationObserver(function (changes) {
      changes.forEach(function (c) {
        if (c.type === "childList") Array.prototype.forEach.call(c.addedNodes, function (n) { swapTree(n, number); });
        else if (c.type === "attributes") swapAttrs(c.target, number);
        else swapText(c.target, number);
      });
    }).observe(document.documentElement, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ["href", "aria-label"]
    });
  }

  /* ----------------------------------------------------------------- start */

  // What the booking scripts read. "shown" goes into the lead emails.
  var api = window.HerculesPhone = {
    shown: "main number",
    display: "1 (754) 354-2008",
    tel: "+1" + MAIN_NUMBER
  };

  try {
    var number = usDigits(AD_NUMBER);
    // Search engines only ever see the main number ("[^u]" spares Cubot phones).
    var bot = /(?:^|[^u])bot\b|crawl|spider|slurp|lighthouse|google-inspection/i.test(navigator.userAgent);
    if (number && number !== MAIN_NUMBER && !bot && fromChatGptAd()) {
      watch(number);
      api.display = swap(api.display, number);
      api.tel = swap(api.tel, number);
      api.shown = "ChatGPT ad number";
    }
  } catch (err) {
    if (window.console) console.error("Ad phone number not applied:", err);
  }
})();
