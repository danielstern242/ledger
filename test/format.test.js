import { test } from "node:test";
import assert from "node:assert/strict";
import { extendedMove, marketSession } from "../src/lib/format.js";

const at = (iso) => new Date(iso); // UTC; Dec is EST (UTC-5)
test("market sessions in Eastern time, with overnight trading from Dec 6, 2026", () => {
  assert.equal(marketSession(at("2026-12-03T10:00:00Z")), "pre");       // Thu 5:00 am
  assert.equal(marketSession(at("2026-12-03T15:00:00Z")), "open");      // Thu 10:00 am
  assert.equal(marketSession(at("2026-12-03T22:00:00Z")), "post");      // Thu 5:00 pm
  assert.equal(marketSession(at("2026-12-04T01:30:00Z")), "closed");    // Thu 8:30 pm, before overnight launches
  assert.equal(marketSession(at("2026-12-07T03:00:00Z")), "overnight"); // Sun Dec 6, 10:00 pm
  assert.equal(marketSession(at("2026-12-08T01:30:00Z")), "closed");    // Mon 8:30 pm break
  assert.equal(marketSession(at("2026-12-08T07:00:00Z")), "overnight"); // Tue 2:00 am
  assert.equal(marketSession(at("2026-12-12T03:00:00Z")), "closed");    // Fri 10:00 pm: no overnight session
  assert.equal(marketSession(at("2026-12-12T16:00:00Z")), "closed");    // Saturday
});

test("extended move sums shares × (extended price − close)", () => {
  const m = extendedMove([
    { shares: 10, price: 100, extPrice: 103, extSession: "post", extTime: "2026-12-03T22:00:00Z" },
    { shares: 2, price: 50, extPrice: null },
    { shares: 4, price: 20, extPrice: 19.5, extSession: "post", extTime: "2026-12-03T22:05:00Z" },
  ]);
  assert.equal(m.change, 28);
  assert.equal(m.session, "post");
  assert.equal(m.count, 2);
  assert.equal(extendedMove([{ shares: 1, price: 10 }]), null);
});
