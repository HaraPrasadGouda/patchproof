import type { AttackPlan } from "./types";

export interface Fixture {
  id: string;
  label: string;
  html: string;
  /** Hand-written plans used for the deterministic measurement run. */
  plans: AttackPlan[];
  /** Expected measured status for plans[0]. Never edited to hide a miss. */
  expected: "REPRODUCED" | "NOT REPRODUCED";
  planted: string;
}

// 10 fixtures: 6 planted bugs, 4 clean. Written once, before running eval.

const f1 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;max-width:320px}
label{display:block;margin:10px 0 4px}input{width:100%;padding:8px;box-sizing:border-box}button{margin-top:14px;width:100%;padding:12px}</style></head>
<body><form id="f" class="card"><h2>Pay</h2>
<label>Card <input id="card" name="card"></label>
<button id="pay" type="submit">Pay now</button></form>
<script>document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();
fetch('/pay',{method:'POST',body:JSON.stringify({card:document.getElementById('card').value})});});</script>
</body></html>`;

const f2 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;max-width:320px}
label{display:block;margin:10px 0 4px}input{width:100%;padding:8px;box-sizing:border-box}button{margin-top:14px;width:100%;padding:12px}</style></head>
<body><form id="f" class="card"><h2>Pay</h2>
<label>Card <input id="card" name="card"></label>
<button id="pay" type="submit">Pay now</button></form>
<script>var busy=false;document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();
if(busy)return;busy=true;document.getElementById('pay').disabled=true;
fetch('/pay',{method:'POST',body:JSON.stringify({card:document.getElementById('card').value})});});</script>
</body></html>`;

const f3 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;width:230px}
.card h2{font-size:21px;margin:0 0 6px}.card p{margin:0;color:#475569;font-size:14px}</style></head>
<body><div class="card"><h2 id="name">Meera Nair</h2><p>Designer from Kochi.</p></div></body></html>`;

const f4 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;width:230px}
.card h2{font-size:21px;margin:0 0 6px;overflow-wrap:anywhere}.card p{margin:0;color:#475569;font-size:14px}</style></head>
<body><div class="card"><h2 id="name">Meera Nair</h2><p>Designer from Kochi.</p></div></body></html>`;

const f5 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;max-width:320px}
label{display:block;margin:10px 0 4px}input{width:100%;padding:8px;box-sizing:border-box}button{margin-top:14px;width:100%;padding:12px}</style></head>
<body><form id="f" class="card"><h2>Book</h2>
<label>Name <input id="name" name="name"></label>
<label>Guests <input id="guests" name="guests" type="number"></label>
<button id="go" type="submit">Book</button></form>
<script>document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();
fetch('/book',{method:'POST',body:JSON.stringify({name:document.getElementById('name').value,guests:document.getElementById('guests').value})});});</script>
</body></html>`;

const f6 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;max-width:320px}
label{display:block;margin:10px 0 4px}input{width:100%;padding:8px;box-sizing:border-box}button{margin-top:14px;width:100%;padding:12px}#msg{color:#b91c1c}</style></head>
<body><form id="f" class="card"><h2>Book</h2>
<label>Name <input id="name" name="name"></label>
<label>Guests <input id="guests" name="guests" type="number"></label>
<p id="msg"></p><button id="go" type="submit">Book</button></form>
<script>document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();
var g=Number(document.getElementById('guests').value);
if(!Number.isFinite(g)||g<1){document.getElementById('msg').textContent='Guests must be at least 1.';return;}
fetch('/book',{method:'POST',body:JSON.stringify({name:document.getElementById('name').value,guests:g})});});</script>
</body></html>`;

const f7 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;max-width:320px}
label{display:block;margin:10px 0 4px}input{width:100%;padding:8px;box-sizing:border-box}button{margin-top:14px;width:100%;padding:12px}</style></head>
<body><form id="f" class="card"><h2>Notify me</h2>
<label>Email <input id="email" name="email" type="text"></label>
<button id="go" type="submit">Notify</button></form>
<script>document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();
fetch('/notify',{method:'POST',body:JSON.stringify({email:document.getElementById('email').value})});});</script>
</body></html>`;

const f8 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;max-width:320px}
label{display:block;margin:10px 0 4px}input{width:100%;padding:8px;box-sizing:border-box}button{margin-top:14px;width:100%;padding:12px}</style></head>
<body><form id="f" class="card"><h2>Buy tickets</h2>
<label>Tickets <input id="qty" name="qty" type="text"></label>
<button id="go" type="submit">Buy</button></form>
<script>document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();
fetch('/buy',{method:'POST',body:JSON.stringify({qty:document.getElementById('qty').value})});});</script>
</body></html>`;

const f9 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;width:230px}
.card h2{font-size:21px;margin:0 0 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.card p{margin:0;color:#475569;font-size:14px}</style></head>
<body><div class="card"><h2 id="name">Meera Nair</h2><p>Designer from Kochi.</p></div></body></html>`;

const f10 = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,sans-serif;margin:20px}.card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;max-width:320px}
label{display:block;margin:10px 0 4px}input{width:100%;padding:8px;box-sizing:border-box}button{margin-top:14px;width:100%;padding:12px}</style></head>
<body><div class="card"><h2>Apply coupon</h2>
<label>Code <input id="code" name="code"></label>
<button id="apply" type="button">Apply</button></div>
<script>document.getElementById('apply').addEventListener('click',function(){
fetch('/coupon',{method:'POST',body:JSON.stringify({code:document.getElementById('code').value})});});</script>
</body></html>`;

export const FIXTURES: Fixture[] = [
  {
    id: "pay-double-bug",
    label: "Pay form — double submit (buggy)",
    html: f1,
    plans: [
      {
        type: "double_submit",
        selector: "#pay",
        submit_selector: "#pay",
        valid_values: [{ selector: "#card", value: "4111111111111111" }],
        reason: "Pay button never disables; double-click submits twice.",
      },
    ],
    expected: "REPRODUCED",
    planted: "double_submit: submit handler fetches with no in-flight guard",
  },
  {
    id: "pay-double-clean",
    label: "Pay form — guarded (clean)",
    html: f2,
    plans: [
      {
        type: "double_submit",
        selector: "#pay",
        submit_selector: "#pay",
        valid_values: [{ selector: "#card", value: "4111111111111111" }],
        reason: "Same attack as the buggy twin; guard should stop the second submit.",
      },
    ],
    expected: "NOT REPRODUCED",
    planted: "clean: busy flag + disabled button",
  },
  {
    id: "profile-overflow-bug",
    label: "Profile card — long text (buggy)",
    html: f3,
    plans: [
      {
        type: "long_text",
        selector: "#name",
        reason: "Unbroken long name in a fixed-width card with no wrap guard.",
      },
    ],
    expected: "REPRODUCED",
    planted: "long_text: no overflow-wrap on card heading",
  },
  {
    id: "profile-wrap-clean",
    label: "Profile card — wraps (clean)",
    html: f4,
    plans: [
      {
        type: "long_text",
        selector: "#name",
        reason: "Same attack; overflow-wrap:anywhere should contain it.",
      },
    ],
    expected: "NOT REPRODUCED",
    planted: "clean: overflow-wrap:anywhere",
  },
  {
    id: "booking-negative-bug",
    label: "Booking — negative guests (buggy)",
    html: f5,
    plans: [
      {
        type: "invalid_input",
        selector: "#guests",
        submit_selector: "#go",
        valid_values: [
          { selector: "#name", value: "Asha" },
          { selector: "#guests", value: "2" },
        ],
        invalid_kind: "negative_number",
        reason: "Negative guest count should be rejected.",
      },
    ],
    expected: "REPRODUCED",
    planted: "invalid_input: no validation before fetch",
  },
  {
    id: "booking-validated-clean",
    label: "Booking — validated (clean)",
    html: f6,
    plans: [
      {
        type: "invalid_input",
        selector: "#guests",
        submit_selector: "#go",
        valid_values: [
          { selector: "#name", value: "Asha" },
          { selector: "#guests", value: "2" },
        ],
        invalid_kind: "negative_number",
        reason: "Same attack; validation should block it with a message.",
      },
    ],
    expected: "NOT REPRODUCED",
    planted: "clean: rejects guests < 1 before fetch",
  },
  {
    id: "notify-empty-bug",
    label: "Notify form — empty email (buggy)",
    html: f7,
    plans: [
      {
        type: "invalid_input",
        selector: "#email",
        submit_selector: "#go",
        valid_values: [{ selector: "#email", value: "asha@example.com" }],
        invalid_kind: "empty",
        reason: "Empty email should be rejected, not submitted.",
      },
    ],
    expected: "REPRODUCED",
    planted: "invalid_input: empty email posted as-is",
  },
  {
    id: "tickets-huge-bug",
    label: "Tickets — huge quantity (buggy)",
    html: f8,
    plans: [
      {
        type: "invalid_input",
        selector: "#qty",
        submit_selector: "#go",
        valid_values: [{ selector: "#qty", value: "2" }],
        invalid_kind: "huge_number",
        reason: "Astronomical ticket quantity should be rejected.",
      },
    ],
    expected: "REPRODUCED",
    planted: "invalid_input: quantity posted with no range check",
  },
  {
    id: "profile-ellipsis-clean",
    label: "Profile card — intentional ellipsis (clean)",
    html: f9,
    plans: [
      {
        type: "long_text",
        selector: "#name",
        reason: "Same attack; ellipsis truncation is intentional design, not overflow.",
      },
    ],
    expected: "NOT REPRODUCED",
    planted: "clean: nowrap + ellipsis truncation by design",
  },
  {
    id: "coupon-click-double-bug",
    label: "Coupon button — double click (buggy)",
    html: f10,
    plans: [
      {
        type: "double_submit",
        selector: "#apply",
        submit_selector: "#apply",
        valid_values: [{ selector: "#code", value: "OPENBUILD10" }],
        reason: "Click handler fetches with no guard; double-click applies twice.",
      },
    ],
    expected: "REPRODUCED",
    planted: "double_submit: unguarded click fetch (no form)",
  },
];
