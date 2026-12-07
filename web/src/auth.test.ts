import assert from "node:assert/strict";
import { test } from "node:test";
import { logoutEverywhere, takeOpenCode } from "./auth.ts";

const CODE = "c".repeat(43);

test("the one-time code is taken out of the address; the rest stays exactly as it was", () => {
  const urls: string[] = [];
  const loc = (hash: string) => ({ hash, pathname: "/", search: "?lang=fr" });
  assert.equal(takeOpenCode(loc(`#open=${CODE}`), (u) => urls.push(u)), CODE);
  assert.equal(takeOpenCode(loc(`#open=${CODE}&agent=herdr%3Aw1-2`), (u) => urls.push(u)), CODE);
  assert.equal(takeOpenCode(loc(`#agent=x&open=${CODE}`), (u) => urls.push(u)), CODE);
  assert.deepEqual(urls, ["/?lang=fr", "/?lang=fr#agent=herdr%3Aw1-2", "/?lang=fr#agent=x"]);
});

test("no code, or something that isn't one: nothing taken, address untouched unless it held open=", () => {
  const urls: string[] = [];
  assert.equal(takeOpenCode({ hash: "#agent=x", pathname: "/", search: "" }, (u) => urls.push(u)), null);
  assert.equal(urls.length, 0);
  assert.equal(takeOpenCode({ hash: "#open=<script>", pathname: "/", search: "" }, (u) => urls.push(u)), null);
  assert.deepEqual(urls, ["/"], "a malformed code is still removed from the address");
});

test("signing out every browser: this one signs out only once the daemon changed the token", async () => {
  let signedOut = 0;
  await logoutEverywhere(async () => ({ ok: true }), () => signedOut++);
  assert.equal(signedOut, 1);
  await assert.rejects(
    logoutEverywhere(async () => {
      throw new Error("le démon refuse (502)");
    }, () => signedOut++),
    /502/,
  );
  assert.equal(signedOut, 1, "a failed rotation keeps this browser signed in");
});
