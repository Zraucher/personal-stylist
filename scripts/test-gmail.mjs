import test from "node:test";
import assert from "node:assert/strict";
import { alreadyOwned, bodyOf, dedupeKey, isAddOn, looksLikeClothingOrder, orderText, productLink, tooFast } from "../src/lib/gmail/parse.ts";
import { open, seal } from "../src/lib/gmail/seal.ts";

const tracker = (u) => `https://click.example.net/L0/${encodeURIComponent(u + "?utm_source=x&utm_contact=SECRET")}/1/abc`;
const EMAIL = `<html><head><title>x</title></head><body><p>Hi Jamie Example,</p><div>Order number: 5001</div>
<table><tr><td><a href="${tracker("https://shop.example.com/products/box-tee-black")}"><img></a></td><td>Box Tee | Black</td><td>XL Quantity: 3 $33.00</td></tr>
<tr><td>Package Protection $3.00</td></tr></table>
<div>Customer information</div><p>Jamie Example</p><p>12 Sample Street</p><p>+15550001111</p>
<div>You might also like</div><a href="${tracker("https://shop.example.com/products/jogger")}">Jogger $79.00</a></body></html>`;

test("order text keeps bought items, drops personal details and recommendations", () => {
  const { text, links } = orderText(EMAIL);
  assert.match(text, /\[L1\][\s\S]*Box Tee \| Black/);
  assert.match(text, /Quantity: 3 \$33\.00/);
  assert.doesNotMatch(text, /Jamie|Sample Street|5550001111|SECRET|click\.example|Jogger/);
  assert.equal(links[0], "https://shop.example.com/products/box-tee-black");
  assert.ok(looksLikeClothingOrder("Your order is confirmed!", text));
});

test("an advert above its own add to cart button is dropped", () => {
  const a = (slug, label) => `<a href="${tracker(`https://shop.example.com/products/${slug}`)}">${label}</a>`;
  const { text } = orderText(`<p>Order 5001</p><p>${a("box-tee", "")}</p><p>Box Tee | Black XL $33.00</p><p>${a("curve-tee", "")}</p><p>Curve Tee | Black $38.00 ${a("curve-tee", "<!--[if mso]><i hidden>&emsp;</i><![endif]--> <span> Add to cart </span>")}</p>`);
  assert.match(text, /Box Tee \| Black XL \$33\.00/);
  assert.doesNotMatch(text, /Curve/);
});

test("order numbers stay, phone numbers go", () => {
  assert.match(orderText("Thanks for Your Acme Order 279-7025-8814").text, /279-7025-8814/);
  assert.doesNotMatch(orderText("Thanks Jamie for order 279-7025-8814").text, /Jamie/);
  assert.match(orderText("<p>Order Number:</p><p>279-7025-8814</p>").text, /279-7025-8814/);
  assert.doesNotMatch(orderText("Call us: 555-000-1111").text, /\d/);
});

test("address before the items is dropped, items stay", () => {
  const { text } = orderText("Order 77\nShipping address\nJamie Example\n12 Sample Street\nTown\nState 00000\nUS\n+1 555 000 1111\nMock Neck Tee White L $11.00");
  assert.doesNotMatch(text, /Jamie|Sample|00000/);
  assert.match(text, /Mock Neck Tee White L \$11\.00/);
});

test("only store product pages come out of a link", () => {
  assert.equal(productLink(tracker("https://shop.example.com/products/tee")), "https://shop.example.com/products/tee");
  assert.equal(productLink("https://shop.example.com/account/orders/123?token=abc"), null);
});

test("non-clothing orders are not sent on, add-ons are recognised", () => {
  assert.equal(looksLikeClothingOrder("Your order", "2 burritos $18.00"), false);
  assert.ok(isAddOn("Theft + Package Protection"));
  assert.ok(!isAddOn("Mock Neck Tee"));
});

test("closet match needs brand, colour and style", () => {
  const closet = [
    { name: "Hyper Overshirt", brand: "Acme", colors: [{ name: "cadet blue" }], source_page_url: "https://www.acme.com/products/hyper-overshirt-cadet" },
    { name: "Crewneck Tee", brand: "TS36", colors: [{ name: "black" }], source_page_url: null },
  ];
  const f = (name, brand, color, url = null) => ({ name, brand, color, url });
  assert.ok(alreadyOwned(f("Hyper Overshirt | Cadet Blue", "Acme Clothing", "Cadet Blue"), closet));
  assert.ok(!alreadyOwned(f("Hyper Overshirt | Black", "Acme", "Black"), closet));
  assert.ok(alreadyOwned(f("Crewneck T-Shirt Bundle of 3", "TS36", "Black"), closet));
  assert.ok(!alreadyOwned(f("Mock Neck T-Shirt", "TS36", "Black"), closet));
  assert.ok(alreadyOwned(f("Renamed", "Acme", null, "https://shop.acme.com/products/hyper-overshirt-cadet"), closet));
  assert.ok(!alreadyOwned(f("Crewneck Tee", null, "Black"), closet));
  // No brand in the email: the whole name has to match.
  const hoodie = [{ name: "Stick Performance Hoodie", brand: "Acme", colors: [{ name: "midnight black" }], source_page_url: null }];
  assert.ok(alreadyOwned(f("Stick Performance Hoodie", null, "Midnight Black"), hoodie));
  assert.ok(!alreadyOwned(f("Performance Hoodie", null, "Midnight Black"), hoodie));
  assert.ok(!alreadyOwned(f("Stick Performance Hoodie", null, "White"), hoodie));
  // The store counts when the email names a team or product line as the brand, and shop addresses spell out short brands.
  const more = [
    { name: "Racer Tech Snapback", brand: "Low Shop Co.", colors: [{ name: "white/blue" }], source_page_url: null },
    { name: "Mock Neck Tee", brand: "TS36", colors: [{ name: "white" }], source_page_url: "https://tsthirtysix.com" },
    { name: "Black Outs Jeans", brand: "Acme", colors: [{ name: "black" }], source_page_url: null },
    { name: "Crossover Hoodie", brand: "Acme", colors: [{ name: "moss" }], source_page_url: null },
  ];
  assert.ok(alreadyOwned(f("Lightweight Tech Snapback", "Racer", "White / Blue"), more, "Low Shop Co."));
  assert.ok(!alreadyOwned(f("Lightweight Tech Snapback", "Racer", "White / Blue"), more, "Other Shop"));
  assert.ok(alreadyOwned(f("Mock Neck T-Shirt", "Ts.Thirty Six", "White"), more));
  assert.ok(alreadyOwned(f("Black Outs", "Acme", null), more));
  assert.ok(!alreadyOwned(f("Crossover Hoodie", "Acme", null), more), "an unknown colour may be a new one");
  // The email's product line read as the brand, sold from the store's own shop address.
  assert.ok(alreadyOwned(f("Overshirt", "Hyper", "Cadet Blue", "https://acme-clothing.myshopify.com/products/hyper-overshirt-cadet"), closet));
  assert.ok(!alreadyOwned(f("Overshirt", "Hyper", "Cadet Blue", "https://other-shop.com/products/hyper-overshirt-cadet"), closet));
});

test("only rate limits are worth waiting for", () => {
  assert.ok(tooFast(429));
  assert.ok(tooFast(403, "userRateLimitExceeded"));
  assert.ok(tooFast(403, "rateLimitExceeded"));
  assert.ok(!tooFast(403, "insufficientPermissions"));
  assert.ok(!tooFast(403));
  assert.ok(!tooFast(500, "backendError"));
});

test("the shipped email repeats the confirmed one", () => {
  const f = { name: "Box Tee", brand: "Acme", color: "Black", size: "XL" };
  assert.equal(dedupeKey("#5001", f, "2026-01-01"), dedupeKey("5001", { ...f, name: "BOX TEE" }, "2026-01-04"));
  assert.notEqual(dedupeKey("5001", f, "d"), dedupeKey("5002", f, "d"));
});

test("body prefers html, nested parts work", () => {
  const b = (s) => ({ data: Buffer.from(s).toString("base64url") });
  assert.equal(bodyOf({ mimeType: "multipart/mixed", parts: [{ mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: b("p") }, { mimeType: "text/html", body: b("<b>h</b>") }] }] }), "<b>h</b>");
});

test("tokens are sealed to one person and can't be altered", () => {
  const s = seal("refresh", "client-secret", "user-a");
  assert.ok(!s.includes("refresh"));
  assert.equal(open(s, "client-secret", "user-a"), "refresh");
  assert.throws(() => open(s, "client-secret", "user-b"));
  assert.throws(() => open(s, "other", "user-a"));
});
