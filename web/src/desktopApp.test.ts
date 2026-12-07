import assert from "node:assert/strict";
import { test } from "node:test";
import { locationOf, permissionOf } from "./desktopApp.ts";

test("reads the notification permission the desktop app reports", () => {
  assert.equal(permissionOf({ notifications: "granted" }), "granted");
  assert.equal(permissionOf({ notifications: "denied" }), "denied");
  assert.equal(permissionOf({ notifications: "default" }), "default");
  assert.equal(permissionOf({ notifications: "unsupported" }), "unsupported");
  assert.equal(permissionOf({ notifications: "pending" }), "pending");
});

test("ignores anything else", () => {
  assert.equal(permissionOf(null), null);
  assert.equal(permissionOf(undefined), null);
  assert.equal(permissionOf({}), null);
  assert.equal(permissionOf({ notifications: "yes" }), null);
  assert.equal(permissionOf({ notifications: 1 }), null);
});

test("reads the position the desktop app reports", () => {
  assert.deepEqual(locationOf({ location: { lat: 48.86, lon: 2.35 } }), { lat: 48.86, lon: 2.35 });
  assert.equal(locationOf({ location: "denied" }), "denied");
  assert.equal(locationOf({ location: "unavailable" }), "unavailable");
  assert.equal(locationOf({ location: { lat: "48", lon: 2 } }), null);
  assert.equal(locationOf({ location: { lat: Number.NaN, lon: 2 } }), null);
  assert.equal(locationOf({ notifications: "granted" }), null);
  assert.equal(locationOf(null), null);
});
