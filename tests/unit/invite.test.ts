import assert from "node:assert/strict";
import { test } from "node:test";
import { invitePath, parseInviteToken } from "../../lib/invite";

const TOKEN = "0f8fad5b-d9cb-469f-a165-70867728950e";

test("an invite link's token is read back, whatever its case or stray spaces", () => {
  assert.equal(parseInviteToken(TOKEN), TOKEN);
  assert.equal(parseInviteToken(` ${TOKEN.toUpperCase()}\n`), TOKEN);
  assert.equal(parseInviteToken(invitePath(TOKEN).split("/").pop()), TOKEN);
});

test("anything else is not a token, so it can't end up in an address or a query", () => {
  for (const raw of [null, undefined, "", "abc", TOKEN.slice(1), `${TOKEN}0`, `${TOKEN}/../..`, "//evil.example"]) {
    assert.equal(parseInviteToken(raw), null, String(raw));
  }
});
