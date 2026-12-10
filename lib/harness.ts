/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars, @typescript-eslint/no-unused-expressions, @typescript-eslint/no-this-alias, no-var -- this function is serialized
   with toString() and runs inside the sandbox; it must stay self-contained plain JS. */
// Sandbox document builder + in-iframe harness.
// The harness runs INSIDE the sandboxed iframe (no allow-same-origin),
// stubs network, records submissions, executes one attack, and reports
// measured evidence back via postMessage. It must stay self-contained:
// it is serialized with Function.prototype.toString, so it cannot
// reference anything outside its own body.

export const CSP_META =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'">`;

function harness(nonce: string) {
  var NS = "patchproof";
  var requests: any[] = [];
  var formSubmits: any[] = [];

  function post(data: any) {
    var msg: any = { ns: NS, nonce: nonce };
    for (var k in data) msg[k] = data[k];
    parent.postMessage(msg, "*");
  }
  function wait(ms: number) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }
  function previewBody(body: any): string {
    try {
      if (body == null) return "";
      if (typeof body === "string") return body.slice(0, 500);
      if (typeof FormData !== "undefined" && body instanceof FormData) {
        var parts: string[] = [];
        body.forEach(function (v: any, k: string) {
          parts.push(k + "=" + String(v).slice(0, 100));
        });
        return parts.join(", ").slice(0, 500);
      }
      if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams)
        return body.toString().slice(0, 500);
      return String(body).slice(0, 500);
    } catch (e) {
      return "";
    }
  }

  // --- stub fetch: record, resolve ok after 800ms ---
  window.fetch = function (input: any, init: any) {
    var url = "";
    var method = "GET";
    var body = "";
    try {
      if (typeof input === "string") url = input;
      else if (input && input.url) url = input.url;
      else url = String(input);
      if (init && init.method) method = String(init.method).toUpperCase();
      else if (input && input.method) method = String(input.method).toUpperCase();
      if (init && "body" in init) body = previewBody(init.body);
    } catch (e) {}
    requests.push({ kind: "fetch", url: url.slice(0, 300), method: method, body: body });
    return new Promise(function (resolve) {
      setTimeout(function () {
        resolve({
          ok: true,
          status: 200,
          text: function () {
            return Promise.resolve('{"ok":true}');
          },
          json: function () {
            return Promise.resolve({ ok: true });
          },
        });
      }, 800);
    });
  } as any;

  // --- stub XMLHttpRequest ---
  function FakeXHR(this: any) {
    this.readyState = 0;
    this.status = 0;
    this.responseText = "";
    this.onload = null;
    this.onreadystatechange = null;
    this.onerror = null;
  }
  FakeXHR.prototype.open = function (method: string, url: string) {
    this._method = String(method || "GET").toUpperCase();
    this._url = String(url || "");
    this.readyState = 1;
  };
  FakeXHR.prototype.setRequestHeader = function () {};
  FakeXHR.prototype.send = function (body: any) {
    var self = this;
    requests.push({
      kind: "xhr",
      url: String(self._url || "").slice(0, 300),
      method: self._method || "GET",
      body: previewBody(body),
    });
    setTimeout(function () {
      self.readyState = 4;
      self.status = 200;
      self.responseText = '{"ok":true}';
      try {
        if (self.onreadystatechange) self.onreadystatechange();
      } catch (e) {}
      try {
        if (self.onload) self.onload();
      } catch (e) {}
    }, 800);
  };
  (window as any).XMLHttpRequest = FakeXHR;

  // Track page-registered submit listeners. A submit *event* that the page's
  // own handler intercepts and blocks (e.g. validation) was never submitted;
  // only native submissions the page did not take over count as the fallback.
  var pageSubmitTargets = new Set<any>();
  var origAddEventListener = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (this: any, type: string, listener: any, options: any) {
    if (type === "submit" && listener) pageSubmitTargets.add(this);
    return origAddEventListener.call(this, type, listener, options);
  } as any;

  // --- record form submits, prevent navigation (capture phase) ---
  // Registered via the original method so the harness itself is not
  // counted as a page submit handler.
  origAddEventListener.call(
    document,
    "submit",
    function (e: any) {
      e.preventDefault();
      var entries: any = {};
      try {
        var fd = new FormData(e.target);
        fd.forEach(function (v: any, k: string) {
          entries[k] = String(v).slice(0, 200);
        });
      } catch (err) {}
      var pageHandled =
        pageSubmitTargets.has(e.target) ||
        pageSubmitTargets.has(document) ||
        pageSubmitTargets.has(window) ||
        !!(e.target as any).onsubmit;
      formSubmits.push({
        action: e.target.action || "",
        entries: entries,
        pageHandled: pageHandled,
      });
    },
    true
  );

  function findOne(selector: string) {
    var els: any;
    try {
      els = document.querySelectorAll(selector);
    } catch (e) {
      return { error: "invalid selector: " + selector };
    }
    if (els.length !== 1)
      return { error: "selector matched " + els.length + " elements (need exactly 1): " + selector };
    return { el: els[0] };
  }
  function setValue(el: any, value: string) {
    try {
      el.focus && el.focus();
    } catch (e) {}
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function fillValid(list: any) {
    if (!list) return null;
    for (var i = 0; i < list.length; i++) {
      var f = findOne(list[i].selector);
      if (f.error) return f.error;
      setValue(f.el, String(list[i].value));
    }
    return null;
  }
  function pageOverflowX() {
    var d = document.documentElement;
    var b = document.body;
    var v = Math.max(0, d.scrollWidth - d.clientWidth);
    if (b) v = Math.max(v, b.scrollWidth - b.clientWidth);
    return v;
  }
  function metrics(el: any) {
    var cs = getComputedStyle(el);
    return {
      overflowX: Math.max(0, el.scrollWidth - el.clientWidth),
      overflowY: Math.max(0, el.scrollHeight - el.clientHeight),
      clippedX: (cs.overflowX === "hidden" || cs.overflowX === "clip") && el.scrollWidth > el.clientWidth,
      clippedY: (cs.overflowY === "hidden" || cs.overflowY === "clip") && el.scrollHeight > el.clientHeight,
      textOverflow: cs.textOverflow,
    };
  }
  function submissions() {
    if (requests.length > 0)
      return { count: requests.length, via: "network calls (fetch/XHR stub)", requests: requests.slice(0, 6), formSubmits: formSubmits.slice(0, 3) };
    var nativeSubmits = formSubmits.filter(function (f: any) {
      return !f.pageHandled;
    });
    return { count: nativeSubmits.length, via: "native form submits the page did not intercept (no network calls recorded)", requests: [], formSubmits: formSubmits.slice(0, 3) };
  }
  function findTextNode(el: any): any {
    var nodes = el.childNodes;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].nodeType === 3 && nodes[i].nodeValue && nodes[i].nodeValue.trim() !== "") return nodes[i];
    }
    for (var j = 0; j < nodes.length; j++) {
      if (nodes[j].nodeType === 1) {
        var inner = findTextNode(nodes[j]);
        if (inner) return inner;
      }
    }
    return null;
  }
  function couldNotRun(attack: any, why: string) {
    return {
      type: attack.type,
      status: "COULD NOT RUN",
      reason: attack.reason || "",
      selector: attack.selector || "",
      evidenceLines: [why],
      evidence: { error: why },
    };
  }

  async function run(attack: any) {
    try {
      if (attack.type === "long_text") {
        var t = findOne(attack.selector);
        if (t.error) return couldNotRun(attack, t.error);
        var el = t.el;
        var before = metrics(el);
        var beforePage = pageOverflowX();
        var textNode = findTextNode(el);
        if (!textNode) return couldNotRun(attack, "target has no visible text node to replace");
        textNode.nodeValue = "PatchProof".repeat(6); // 60-char unbroken word
        await wait(300);
        var after = metrics(el);
        var afterPage = pageOverflowX();
        var truncated = after.textOverflow === "ellipsis" && after.overflowX > 0;
        var newlyEscapes =
          !truncated &&
          ((after.overflowX > before.overflowX + 1 && after.overflowX > 0) ||
            (after.overflowY > before.overflowY + 1 && after.overflowY > 0));
        // Ellipsis truncation is intentional clipping by design, not a failure.
        var newlyClipped =
          !truncated &&
          ((after.clippedX && !before.clippedX) || (after.clippedY && !before.clippedY));
        var pageNew = afterPage - beforePage > 1;
        var reproduced = newlyEscapes || newlyClipped || pageNew;
        var lines = [
          "Element overflow-x before: " + before.overflowX + "px → after: " + after.overflowX + "px",
          "Element overflow-y before: " + before.overflowY + "px → after: " + after.overflowY + "px",
          "Page sideways overflow before: " + beforePage + "px → after: " + afterPage + "px",
          "Inserted 60-char unbroken word into first visible text node",
        ];
        if (truncated && !reproduced) lines.push('Text is truncated with intentional ellipsis ("…") — reported as truncated, not a failure.');
        if (newlyClipped) lines.push("Content became clipped (overflow hidden/clip) after insertion");
        return {
          type: attack.type,
          status: reproduced ? "REPRODUCED" : "NOT REPRODUCED",
          reason: attack.reason || "",
          selector: attack.selector,
          evidenceLines: lines,
          evidence: { before: before, after: after, beforePage: beforePage, afterPage: afterPage, truncated: truncated },
        };
      }

      if (attack.type === "double_submit" || attack.type === "happy_path") {
        var fillErr = fillValid(attack.valid_values);
        if (fillErr) return couldNotRun(attack, fillErr);
        if (!attack.submit_selector) return couldNotRun(attack, "no submit_selector in plan");
        var s = findOne(attack.submit_selector);
        if (s.error) return couldNotRun(attack, s.error);
        var btn = s.el;
        btn.click();
        if (attack.type === "double_submit") {
          await wait(50);
          btn.click();
        }
        await wait(1300);
        var subs = submissions();
        var ok =
          attack.type === "happy_path" ? subs.count === 1 : subs.count >= 2;
        var lines = [
          "Submissions counted: " + subs.count + " (via " + subs.via + ")",
          attack.type === "happy_path"
            ? subs.count === 1
              ? "Happy path produced exactly 1 submission"
              : "Happy path did NOT produce exactly 1 submission"
            : "Submit clicked twice, 50ms apart",
        ];
        subs.requests.forEach(function (r: any, i: number) {
          lines.push("Call " + (i + 1) + ": " + r.method + " " + r.url + (r.body ? " body: " + r.body.slice(0, 200) : ""));
        });
        subs.formSubmits.forEach(function (f: any, i: number) {
          lines.push("Form submit " + (i + 1) + ": " + JSON.stringify(f.entries).slice(0, 300));
        });
        return {
          type: attack.type,
          status: ok ? (attack.type === "happy_path" ? "NOT REPRODUCED" : "REPRODUCED") : attack.type === "happy_path" ? "REPRODUCED" : "NOT REPRODUCED",
          reason: attack.reason || "",
          selector: attack.selector || attack.submit_selector,
          evidenceLines: lines,
          evidence: subs,
        };
      }

      if (attack.type === "invalid_input") {
        var badValues: any = {
          negative_number: "-5",
          zero: "0",
          empty: "",
          whitespace_only: "   ",
          huge_number: "999999999999999999999",
        };
        var bad = badValues[attack.invalid_kind];
        if (bad === undefined) return couldNotRun(attack, "unknown invalid_kind: " + attack.invalid_kind);
        var fillErr2 = fillValid(attack.valid_values);
        if (fillErr2) return couldNotRun(attack, fillErr2);
        var tgt = findOne(attack.selector);
        if (tgt.error) return couldNotRun(attack, tgt.error);
        setValue(tgt.el, bad);
        await wait(50);
        var submitted = false;
        if (attack.submit_selector) {
          var sb = findOne(attack.submit_selector);
          if (sb.error) return couldNotRun(attack, sb.error);
          sb.el.click();
        } else {
          var form = tgt.el.form;
          if (!form) return couldNotRun(attack, "no submit_selector and target is not in a form");
          if (form.requestSubmit) form.requestSubmit();
          else form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        }
        await wait(1300);
        var subs2 = submissions();
        submitted = subs2.count >= 1;
        var lines2 = [
          "Bad value set on " + attack.selector + ' (kind "' + attack.invalid_kind + '"): ' + JSON.stringify(bad),
          "Submissions counted: " + subs2.count + " (via " + subs2.via + ")",
        ];
        subs2.requests.forEach(function (r: any, i: number) {
          lines2.push("Call " + (i + 1) + ": " + r.method + " " + r.url + (r.body ? " body: " + r.body.slice(0, 300) : ""));
        });
        subs2.formSubmits.forEach(function (f: any, i: number) {
          lines2.push("Form submit " + (i + 1) + ": " + JSON.stringify(f.entries).slice(0, 300));
        });
        return {
          type: attack.type,
          status: submitted ? "REPRODUCED" : "NOT REPRODUCED",
          reason: attack.reason || "",
          selector: attack.selector,
          evidenceLines: lines2,
          evidence: { badValue: bad, kind: attack.invalid_kind, submissions: subs2 },
        };
      }

      return couldNotRun(attack, "unknown attack type: " + attack.type);
    } catch (e: any) {
      return couldNotRun(attack, "harness error: " + (e && e.message ? e.message : String(e)));
    }
  }

  window.addEventListener("message", function (e: any) {
    var d = e.data;
    if (!d || d.ns !== NS || d.nonce !== nonce || d.command !== "run") return;
    run(d.attack).then(function (result: any) {
      post({ type: "result", result: result });
    });
  });
  post({ type: "ready" });
}

export function buildSandboxedDoc(userHtml: string, nonce: string): string {
  const harnessSource = `(${harness.toString()})(${JSON.stringify(nonce)})`;
  const injection = `${CSP_META}<script>${harnessSource}<\/script>`;
  const html = userHtml.trim();

  if (/<html[\s>]/i.test(html)) {
    if (/<head[\s>]/i.test(html)) {
      return html.replace(/<head([^>]*)>/i, `<head$1>${injection}`);
    }
    return html.replace(/<html([^>]*)>/i, `<html$1><head>${injection}</head>`);
  }
  // Fragment: wrap it, harness first in head before any user script.
  return `<!doctype html><html><head>${injection}</head><body>${html}</body></html>`;
}
