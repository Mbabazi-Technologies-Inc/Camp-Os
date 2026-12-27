import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { isPushEndpoint, mentions, messageNotice, morningNotice, taskNotice, urgentEmailNotice } from "../../lib/push-rules";

test("our server only ever sends to the browsers' own delivery services", () => {
  for (const good of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://web.push.apple.com/QABC",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-by3p.notify.windows.com/w/?token=abc",
  ]) assert.ok(isPushEndpoint(good), good);
  for (const bad of [
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evil.example/fcm.googleapis.com/",
    "https://fcm.googleapis.com@evil.example/x",
    "https://fcm.googleapis.com:8443/x",
    "https://evilpush.apple.com.example/x",
    "https://evilnotify.windows.com/x",
    "https://169.254.169.254/latest",
    "https://localhost/x",
    "",
    null,
  ]) assert.ok(!isPushEndpoint(bad), String(bad));
});

test("notifications name the sender and nothing private", () => {
  assert.equal(messageNotice("direct", "Dana Brooks", "dm-1").title, "Dana Brooks sent you a message");
  assert.deepEqual(messageNotice("mention", "Dana", "office").href, "/chat/office");
  assert.match(messageNotice("announcement", "Alex", "office").title, /posted an announcement/);
  assert.equal(morningNotice(1).title, "You have 1 task to do");
  assert.equal(morningNotice(3).title, "You have 3 tasks to do");
  assert.equal(urgentEmailNotice().href, "/email-assistant");
  assert.equal(taskNotice("Alex").href, "/tasks");
});

test("a mention needs the person's name after an @", () => {
  assert.ok(mentions("can you help @Dana?", "Dana Brooks"));
  assert.ok(mentions("@Dana Brooks please", "Dana Brooks"));
  assert.ok(!mentions("Dana did it", "Dana Brooks"));
  assert.ok(!mentions("@Al hi", "Al Po"));
  assert.ok(!mentions("hello @", null));
});

test("the background script shows every notification, and a tap only opens this app", async () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const shown: { title: string; options: { body: string; data: { href?: string } } }[] = [];
  const opened: string[] = [];
  const self = {
    addEventListener: (name: string, handler: (event: unknown) => void) => (handlers[name] = handler),
    location: { origin: "https://app.example" },
    registration: { showNotification: async (title: string, options: never) => void shown.push({ title, options }) },
    clients: { matchAll: async () => [], openWindow: async (url: string) => void opened.push(url) },
  };
  runInNewContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), { self, URL });
  const run = async (name: string, event: object) => {
    const waits: Promise<unknown>[] = [];
    handlers[name]({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  await run("push", { data: { json: () => taskNotice("Alex") } });
  await run("push", { data: null });
  assert.deepEqual(shown.map((n) => n.title), ["You have a new task", "Something new is waiting"]);
  const tap = (href?: string) => run("notificationclick", { notification: { close() {}, data: { href } } });
  await tap("/tasks");
  await tap(undefined);
  await tap("https://evil.example/");
  await tap("//evil.example/");
  assert.deepEqual(opened, ["https://app.example/tasks", "https://app.example/dashboard"]);
});
