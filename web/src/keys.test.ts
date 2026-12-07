import assert from "node:assert/strict";
import { test } from "node:test";
import { isTextField, keyBelongsElsewhere } from "./keys.ts";

const key = (target: object | null, defaultPrevented = false) => ({ target, defaultPrevented });

test("a window shortcut leaves Enter to fields, buttons and links", () => {
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"]) {
    assert.equal(keyBelongsElsewhere(key({ tagName })), true, tagName);
  }
  assert.equal(keyBelongsElsewhere(key({ tagName: "DIV", isContentEditable: true })), true);
});

test("a window shortcut gets the key when nothing in particular has the focus", () => {
  assert.equal(keyBelongsElsewhere(key({ tagName: "BODY" })), false);
  assert.equal(keyBelongsElsewhere(key({ tagName: "DIV" })), false);
  assert.equal(keyBelongsElsewhere(key(null)), false);
});

test("a key another handler already took is left alone (the search's Enter)", () => {
  assert.equal(keyBelongsElsewhere(key({ tagName: "BODY" }, true)), true);
});

test("text fields are told apart from buttons", () => {
  assert.equal(isTextField({ tagName: "INPUT" }), true);
  assert.equal(isTextField({ tagName: "TEXTAREA" }), true);
  assert.equal(isTextField({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTextField({ tagName: "BUTTON" }), false);
  assert.equal(isTextField(null), false);
});
