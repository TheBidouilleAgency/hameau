import assert from "node:assert/strict";
import { test } from "node:test";
import { isLocalUrl } from "./urls.ts";

test("only paths on this server count as local images", () => {
  assert.equal(isLocalUrl("/api/upload/shot.png"), true);
  assert.equal(isLocalUrl(" /office/a.png"), true);
  for (const src of ["https://evil.example/p.png?d=secret", "//evil.example/p.png", "/\\evil.example/p.png", "data:image/png;base64,AA", "javascript:alert(1)", "p.png", ""]) {
    assert.equal(isLocalUrl(src), false, src);
  }
});

import { isSafeVerificationUrl } from "./urls.ts";

test("verification page: https, or http on a local host; never javascript: or data:", () => {
  for (const ok of ["https://server.example/device?code=X", "http://localhost:8787/device", "http://127.0.0.1:8787/d"]) assert.ok(isSafeVerificationUrl(ok), ok);
  for (const bad of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "http://evil.example/d", "file:///etc/passwd", "//evil.example", "http://village.localhost/d", "", 42, null]) assert.ok(!isSafeVerificationUrl(bad), String(bad));
});
