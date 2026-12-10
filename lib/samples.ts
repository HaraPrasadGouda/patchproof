import type { Sample } from "./types";

export const MAX_INPUT_CHARS = 20000;

const checkoutHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Checkout</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 24px; }
  .card { border: 1px solid #cbd5e1; border-radius: 12px; padding: 20px; max-width: 340px; }
  label { display: block; margin: 12px 0 4px; font-size: 14px; }
  input { width: 100%; padding: 8px; box-sizing: border-box; }
  button { margin-top: 16px; width: 100%; padding: 12px; font-size: 16px; cursor: pointer; }
  #status { color: #475569; font-size: 14px; }
</style>
</head>
<body>
  <form id="pay-form" class="card">
    <h2>Checkout</h2>
    <label for="email">Email</label>
    <input id="email" name="email" type="email" autocomplete="off">
    <label for="amount">Amount (INR)</label>
    <input id="amount" name="amount" type="number" value="499">
    <button id="pay-btn" type="submit">Pay ₹499</button>
    <p id="status">Nothing charged yet.</p>
  </form>
<script>
  document.getElementById('pay-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = document.getElementById('email').value;
    var amount = document.getElementById('amount').value;
    document.getElementById('status').textContent = 'Processing payment...';
    fetch('/api/pay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, amount: amount })
    }).then(function () {
      document.getElementById('status').textContent = 'Paid';
    });
  });
</script>
</body>
</html>`;

const profileHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Profile</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 24px; }
  .card { border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px; width: 240px; }
  .card h2 { font-size: 22px; margin: 0 0 8px; }
  .card p { margin: 0; color: #475569; font-size: 14px; }
</style>
</head>
<body>
  <div class="card">
    <h2 id="profile-name">Asha Rao</h2>
    <p id="profile-bio">Student developer. Loves tidy inputs.</p>
  </div>
</body>
</html>`;

const bookingHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Book a session</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 24px; }
  .card { border: 1px solid #cbd5e1; border-radius: 12px; padding: 20px; max-width: 340px; }
  label { display: block; margin: 12px 0 4px; font-size: 14px; }
  input { width: 100%; padding: 8px; box-sizing: border-box; }
  button { margin-top: 16px; width: 100%; padding: 12px; font-size: 16px; cursor: pointer; }
  #status { color: #475569; font-size: 14px; }
</style>
</head>
<body>
  <form id="book-form" class="card">
    <h2>Book a session</h2>
    <label for="guest-name">Name</label>
    <input id="guest-name" name="name" type="text">
    <label for="session-date">Date</label>
    <input id="session-date" name="date" type="date">
    <label for="guests">Guests</label>
    <input id="guests" name="guests" type="number">
    <button id="book-btn" type="submit">Book</button>
    <p id="status">No booking yet.</p>
  </form>
<script>
  document.getElementById('book-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var payload = {
      name: document.getElementById('guest-name').value,
      date: document.getElementById('session-date').value,
      guests: document.getElementById('guests').value
    };
    document.getElementById('status').textContent = 'Booking...';
    fetch('/api/book', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function () {
      document.getElementById('status').textContent = 'Booked for ' + payload.guests + ' guest(s)';
    });
  });
</script>
</body>
</html>`;

export const SAMPLES: Sample[] = [
  {
    id: "checkout",
    label: "Checkout (double submit)",
    blurb: "Pay button never disables itself — a double-click charges twice.",
    html: checkoutHtml,
    handPlan: [
      {
        type: "double_submit",
        selector: "#pay-btn",
        submit_selector: "#pay-btn",
        valid_values: [
          { selector: "#email", value: "asha@example.com" },
          { selector: "#amount", value: "499" },
        ],
        reason: "Pay button stays enabled while the request is in flight, so a double-click can submit twice.",
      },
    ],
  },
  {
    id: "profile",
    label: "Profile card (long text)",
    blurb: "A fixed-width card with no wrapping guard for long names.",
    html: profileHtml,
    handPlan: [
      {
        type: "long_text",
        selector: "#profile-name",
        reason: "A very long unbroken name may overflow the fixed-width card.",
      },
    ],
  },
  {
    id: "booking",
    label: "Booking form (invalid input)",
    blurb: "Guests field is sent to the server with no sanity check.",
    html: bookingHtml,
    handPlan: [
      {
        type: "invalid_input",
        selector: "#guests",
        submit_selector: "#book-btn",
        valid_values: [
          { selector: "#guest-name", value: "Asha" },
          { selector: "#session-date", value: "2026-12-20" },
          { selector: "#guests", value: "2" },
        ],
        invalid_kind: "negative_number",
        reason: "A negative guest count makes no sense and should be rejected before booking.",
      },
    ],
  },
];
