import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  IMPORT_LIMITS,
  ImportBlockedError,
  ImportError,
  checkImportUrl,
  extractFaqEntriesFromText,
  extractPastedPages,
  readPastedText,
  stripMenuLines,
  isVerificationPage,
  decodeEntities,
  extractFaqEntries,
  fetchFaqPage,
  guessCategory,
  isPrivateAddress,
  createSafeLookup,
  importFromUrls,
  reviewedCount,
  mergeEntries,
  splitUrls,
  type Transport,
} from "../../lib/kb-import";
import { DEMO_FAQ_HTML, DEMO_VERIFICATION_HTML } from "../../lib/demo/sample-faq";

const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", "kb", name), "utf8");

test("the demo FAQ page yields every question with its answer", () => {
  const entries = extractFaqEntries(DEMO_FAQ_HTML);
  assert.equal(entries.length, 14);
  const titles = entries.map((e) => e.title);
  // Question headings, <summary>, bold lead-in and <dt> layouts all count.
  for (const title of [
    "What time is sign-in and sign-out?",
    "What should my camper bring?",
    "Can my camper bring snacks?",
    "Can my child bunk with a friend?",
    "What is your refund policy?",
  ]) {
    assert.ok(titles.includes(title), title);
  }
  // Multi-paragraph answers stay together; nav, scripts and footer are dropped.
  const pickup = entries.find((e) => e.title === "Can someone else pick up my camper?");
  assert.match(pickup!.content, /photo ID[\s\S]*email the office/);
  assert.ok(!entries.some((e) => /analytics|Register|Call the office/.test(e.content)));
  // An intro line with no answer under it is not an entry.
  assert.ok(!titles.some((t) => t.startsWith("Can't find")));
});

test("categories are guessed from the question first", () => {
  const byTitle = Object.fromEntries(extractFaqEntries(DEMO_FAQ_HTML).map((e) => [e.title, e.category]));
  assert.equal(byTitle["What time is sign-in and sign-out?"], "pickup_times");
  assert.equal(byTitle["What should my camper bring?"], "packing_list");
  assert.equal(byTitle["Can campers bring phones or smartwatches?"], "rules");
  assert.equal(byTitle["What is your refund policy?"], "policy");
  assert.equal(guessCategory("Where is camp?", "Near the lake."), "other");
});

test("JSON-LD in <head> is still read when the page has a <main>", () => {
  const head = fixture("faq-jsonld.html").split("</head>")[0];
  const entries = extractFaqEntries(`${head}</head><body><main><h3>Unrelated?</h3><p>Text.</p></main></body>`);
  assert.equal(entries[0].title, "When does registration open?");
  // ...and when it comes after </main> (some plugins print it at the end of <body>).
  const script = head.slice(head.indexOf("<script"), head.indexOf("</script>") + 9);
  const after = extractFaqEntries(`<body><main></main>${script}</body>`);
  assert.equal(after.length, 3);
  // Characters that change length when lower-cased ("İ") don't shift offsets.
  const turkish = extractFaqEntries(`<title>İstanbul Camp</title>${script}<main></main>`);
  assert.equal(turkish.length, 3);
  assert.equal(extractFaqEntries(`<p>İİİ</p><main><h3>When is pickup?</h3><p>At 4.</p></main>`)[0].content, "At 4.");
});

test("schema.org FAQPage markup is preferred and decoded", () => {
  const entries = extractFaqEntries(fixture("faq-jsonld.html"));
  assert.deepEqual(
    entries.map((e) => e.title),
    ["When does registration open?", "What’s the camper-to-staff ratio?", "Do you offer bursaries?"]
  );
  assert.equal(entries[0].content, "Registration for summer 2027 opens on January 28 at 7:00 a.m.");
  assert.equal(entries[2].content, "Yes & families can apply on the registration form.");
});

test("an info page without questions falls back to its headed sections", () => {
  const entries = extractFaqEntries(fixture("info-sections.html"));
  assert.deepEqual(entries.map((e) => e.title), ["Drop-off and pickup", "What to bring"]);
  assert.match(entries[1].content, /Sleeping bag and pillow\nWater bottle/);
  assert.equal(entries[0].category, "pickup_times");
});

test("long answers are clipped and duplicates dropped", () => {
  const long = "Camp is great. ".repeat(200);
  const html = `<h3>What is camp like?</h3><p>${long}</p><h3>What is camp like?</h3><p>Again.</p><h3>Where is camp?</h3><p>By the lake.</p><h3>Who runs it?</h3><p>The director.</p>`;
  const entries = extractFaqEntries(html);
  assert.equal(entries.length, 3);
  assert.ok(entries[0].content.length <= IMPORT_LIMITS.maxContentChars + 2);
  assert.ok(entries[0].content.endsWith("…"));
});

test("decodeEntities handles named and numeric entities", () => {
  assert.equal(decodeEntities("Tom &amp; Jerry&#8217;s &#x2014; caf&eacute;&nbsp;"), "Tom & Jerry’s — café ");
});

test("only public http(s) pages are accepted", () => {
  assert.ok(checkImportUrl("https://www.campbigcanoe.ca/get-ready-for-camp/faq/").ok);
  const bare = checkImportUrl("campmenesetung.ca/faq");
  assert.ok(bare.ok && bare.url.protocol === "https:");
  for (const bad of [
    "",
    "file:///etc/passwd",
    "ftp://example.com/faq",
    "javascript:alert(1)",
    "http://localhost/faq",
    "http://intranet/faq",
    "http://printer.local/",
    "http://127.0.0.1/",
    "http://10.0.0.5/faq",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://[fd00::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:7f00:1]/",
    "http://[::ffff:a9fe:a9fe]/latest/meta-data/",
    "https://user:pass@example.com/",
    "https://example.com:8080/faq",
  ]) {
    assert.equal(checkImportUrl(bad).ok, false, bad);
  }
});

test("private, loopback and reserved addresses are recognised", () => {
  for (const ip of ["10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "127.0.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "255.255.255.255", "::1", "fe80::1", "fc00::1", "::ffff:10.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "64:ff9b::a00:1", "::7f00:1", "ff02::1"]) {
    assert.ok(isPrivateAddress(ip), ip);
  }
  for (const ip of ["8.8.8.8", "172.32.0.1", "142.250.80.46", "2607:f8b0:4004::200e", "::ffff:8.8.8.8", "64:ff9b::808:808"]) {
    assert.ok(!isPrivateAddress(ip), ip);
  }
});

const publicLookup = async () => ["93.184.216.34"];

function fakeFetch(responses: Record<string, () => Response>): Transport {
  return (async (url: string) => {
    const make = responses[url];
    if (!make) throw new Error(`unexpected fetch ${url}`);
    return make();
  }) as Transport;
}

const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", ...headers } });

test("fetchFaqPage returns the page and follows a public redirect", async () => {
  const result = await fetchFaqPage("https://camp.example/faq", {
    lookup: publicLookup,
    transport: fakeFetch({
      "https://camp.example/faq": () => new Response(null, { status: 301, headers: { location: "/faq/" } }),
      "https://camp.example/faq/": () => html("<h3>When?</h3><p>Now.</p>"),
    }),
  });
  assert.equal(result.finalUrl, "https://camp.example/faq/");
  assert.match(result.html, /When\?/);
});

test("fetchFaqPage refuses private hosts, private redirects and DNS that points inside", async () => {
  await assert.rejects(
    fetchFaqPage("https://camp.example/faq", {
      lookup: async () => ["10.0.0.7"],
      transport: fakeFetch({}),
    }),
    ImportError
  );
  await assert.rejects(
    fetchFaqPage("https://camp.example/faq", {
      lookup: async () => ["93.184.216.34", "127.0.0.1"],
      transport: fakeFetch({}),
    }),
    ImportError
  );
  await assert.rejects(
    fetchFaqPage("https://camp.example/faq", {
      lookup: publicLookup,
      transport: fakeFetch({
        "https://camp.example/faq": () =>
          new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/" } }),
      }),
    }),
    /Only public web pages/
  );
});

test("fetchFaqPage refuses non-HTML, oversized pages and redirect loops", async () => {
  await assert.rejects(
    fetchFaqPage("https://camp.example/handbook.pdf", {
      lookup: publicLookup,
      transport: fakeFetch({
        "https://camp.example/handbook.pdf": () =>
          new Response("%PDF", { status: 200, headers: { "content-type": "application/pdf" } }),
      }),
    }),
    /isn't a web page/
  );
  await assert.rejects(
    fetchFaqPage("https://camp.example/big", {
      lookup: publicLookup,
      transport: fakeFetch({
        "https://camp.example/big": () => html("x".repeat(IMPORT_LIMITS.maxBytes + 10)),
      }),
    }),
    /too large/
  );
  await assert.rejects(
    fetchFaqPage("https://camp.example/a", {
      lookup: publicLookup,
      transport: fakeFetch({
        "https://camp.example/a": () => new Response(null, { status: 302, headers: { location: "/a" } }),
      }),
    }),
    /too many times/
  );
  await assert.rejects(
    fetchFaqPage("https://camp.example/missing", {
      lookup: publicLookup,
      transport: fakeFetch({ "https://camp.example/missing": () => new Response("nope", { status: 404 }) }),
    }),
    /answered 404/
  );
});

test("the connection lookup refuses private answers, so DNS rebinding can't slip through", async () => {
  const call = (lookup: ReturnType<typeof createSafeLookup>, options: unknown) =>
    new Promise<{ err: unknown; address: unknown }>((resolve) =>
      lookup("camp.example", options, (err, address) => resolve({ err, address }))
    );
  const publicOnly = createSafeLookup(async () => ["93.184.216.34"]);
  assert.deepEqual(await call(publicOnly, {}), { err: null, address: "93.184.216.34" });
  assert.deepEqual(await call(publicOnly, { all: true }), {
    err: null,
    address: [{ address: "93.184.216.34", family: 4 }],
  });
  const rebinding = createSafeLookup(async () => ["127.0.0.1"]);
  const refused = await call(rebinding, { all: true });
  assert.ok(refused.err instanceof ImportError);
});

test("the default transport never connects when DNS changes to a private address after the check", async () => {
  let calls = 0;
  // First answer (the pre-check) is public; the second (the connection) is
  // loopback, as a rebinding DNS server would do.
  const rebinding = async () => (calls++ === 0 ? ["93.184.216.34"] : ["127.0.0.1"]);
  await assert.rejects(fetchFaqPage("https://camp.example/faq", { lookup: rebinding }), /Only public web pages/);
  assert.equal(calls, 2);
});

test("a stalled DNS lookup ends at the import deadline", async () => {
  // AbortSignal.timeout doesn't keep the test process alive on its own.
  const keepAlive = setTimeout(() => {}, 5000);
  const started = Date.now();
  await assert.rejects(
    fetchFaqPage("https://camp.example/faq", {
      lookup: () => new Promise(() => {}),
      transport: fakeFetch({}),
      timeoutMs: 50,
    }),
    /took too long/
  );
  assert.ok(Date.now() - started < 2000);
  clearTimeout(keepAlive);
});

test("extraction stays linear on hostile markup", () => {
  for (const hostile of [
    "<script>".repeat(60_000),
    "<nav>".repeat(100_000),
    "<h1".repeat(200_000),
    "<".repeat(1_000_000),
    "<main".repeat(100_000),
    "<!--".repeat(100_000),
    "&" + "a".repeat(500_000),
    `<script type="application/ld+json">`.repeat(20_000),
    "application/ld+json></script>".repeat(40_000) + "<main><h3>When is pickup?</h3><p>At 4.</p></main>",
    "<script>x</script>".repeat(60_000) + "<main><h3>When?</h3><p>Now.</p></main>",
  ]) {
    const started = Date.now();
    extractFaqEntries(hostile);
    assert.ok(Date.now() - started < 1500, `${hostile.slice(0, 20)}… took ${Date.now() - started} ms`);
  }
});

test("a transport that never answers ends at the import deadline", async () => {
  const keepAlive = setTimeout(() => {}, 5000);
  await assert.rejects(
    fetchFaqPage("https://camp.example/faq", {
      lookup: publicLookup,
      transport: () => new Promise<Response>(() => {}),
      timeoutMs: 50,
    }),
    /took too long/
  );
  clearTimeout(keepAlive);
});

// Research, 19 Dec: 4 of 18 lead sites answer a server with a bot-check page.
test("bot-check pages are recognised; real FAQ pages are not", () => {
  assert.ok(isVerificationPage(DEMO_VERIFICATION_HTML));
  assert.ok(isVerificationPage("<html><head><title>Just a moment...</title></head><body></body></html>"));
  assert.ok(
    isVerificationPage("<html><body><p>Checking your browser before accessing camp.example.</p></body></html>")
  );
  assert.equal(isVerificationPage(DEMO_FAQ_HTML), false);
  // A loading label on a real, full page doesn't count.
  const withLoader = DEMO_FAQ_HTML.replace("<main>", '<main><div class="loader">Just a moment...</div>');
  assert.equal(isVerificationPage(withLoader), false);
});

test("fetchFaqPage reports a security check instead of proposing junk", async () => {
  await assert.rejects(
    fetchFaqPage("https://camp.example/faq", {
      lookup: async () => ["93.184.216.34"],
      transport: fakeFetch({ "https://camp.example/faq": () => html(DEMO_VERIFICATION_HTML) }),
    }),
    ImportBlockedError
  );
  for (const status of [403, 429, 503]) {
    await assert.rejects(
      fetchFaqPage("https://camp.example/faq", {
        lookup: async () => ["93.184.216.34"],
        transport: fakeFetch({
          "https://camp.example/faq": () => new Response("blocked", { status, headers: { "content-type": "text/html" } }),
        }),
      }),
      ImportBlockedError,
      String(status)
    );
  }
});

test("pasted FAQ text: questions start entries, answers follow", () => {
  const entries = extractFaqEntriesFromText(
    [
      "Frequently Asked Questions",
      "What time is drop-off?",
      "Drop-off is between 2 and 4 pm on Sunday at the main lodge.",
      "",
      "• Can my child bring a phone?",
      "No. Campers leave phones at home.",
      "Parents can call the office any time.",
      "Do you offer financial assistance?",
      "Yes. Apply through the registration form before 1 April.",
      "What time is drop-off?",
      "Duplicate questions are skipped.",
    ].join("\r\n")
  );
  assert.deepEqual(
    entries.map((e) => e.title),
    ["What time is drop-off?", "Can my child bring a phone?", "Do you offer financial assistance?"]
  );
  assert.equal(entries[1].content, "No. Campers leave phones at home.\nParents can call the office any time.");
});

test("pasted text with headings but no questions uses the headings", () => {
  const entries = extractFaqEntriesFromText(
    [
      "Camper Demographics",
      "Campers are aged 7 to 16 and come from across Ontario and beyond.",
      "Meals",
      "Three meals and an evening snack are served in the dining hall every day.",
      "Transportation",
      "A bus leaves from Toronto on the first Sunday of each session.",
    ].join("\n")
  );
  assert.deepEqual(entries.map((e) => e.title), ["Camper Demographics", "Meals", "Transportation"]);
});

test("pasted text with nothing FAQ-like yields no entries", () => {
  assert.deepEqual(extractFaqEntriesFromText("Thanks for visiting our website."), []);
  assert.deepEqual(extractFaqEntriesFromText(""), []);
});

test("verification-page detection stays fast on hostile markup (Codex, PR #22)", () => {
  const hostile = "<p>Just a moment...</p>" + "<script>".repeat(60_000);
  const started = performance.now();
  isVerificationPage(hostile);
  assert.ok(performance.now() - started < 500, "took too long");
});

test("verification-title check stays fast on repeated unclosed <title (Codex, PR #22)", () => {
  const hostile = "<title".repeat(200_000);
  const started = performance.now();
  assert.equal(isVerificationPage(hostile), false);
  assert.ok(performance.now() - started < 500, "took too long");
});

// --- Issue #36: several addresses -----------------------------------------

test("several addresses: split and de-duplicated", () => {
  assert.deepEqual(splitUrls(" camp.example/faq\ncamp.example/health, camp.example/faq \n\n"), [
    "camp.example/faq",
    "camp.example/health",
  ]);
  // Paths can be case-sensitive, so /FAQ and /faq are both kept (Codex, #38).
  assert.deepEqual(splitUrls("https://camp.example/FAQ\nhttps://camp.example/faq?Session=A"), [
    "https://camp.example/FAQ",
    "https://camp.example/faq?Session=A",
  ]);
  // The same address on two lines is one address, not two glued together.
  assert.deepEqual(splitUrls("https://camp.example/faq\nhttps://camp.example/faq"), ["https://camp.example/faq"]);
  assert.deepEqual(splitUrls("camp.example/faq"), ["camp.example/faq"]);
  // A comma inside an address stays in it (Codex, #38); a trailing one separates.
  assert.deepEqual(splitUrls("https://camp.example/faq?topics=health,fees\ncamp.example/bus,"), [
    "https://camp.example/faq?topics=health,fees",
    "camp.example/bus",
  ]);
});

test("merging keeps the first page's answer and caps the total", () => {
  const merged = mergeEntries([
    [{ title: "What time is pickup?", content: "4:30", category: "pickup_times" }],
    [
      { title: "what time is pickup?", content: "5:00", category: "pickup_times" },
      { title: "Who is the nurse?", content: "Our RN.", category: "policy" },
    ],
  ]);
  assert.deepEqual(merged.map((e) => e.content), ["4:30", "Our RN."]);
  const many = Array.from({ length: 4 }, (_, p) =>
    Array.from({ length: 60 }, (_, i) => ({ title: `Q${p}-${i}?`, content: "A", category: "other" as const }))
  );
  assert.equal(mergeEntries(many).length, IMPORT_LIMITS.maxTotalEntries);
});

const page = (q: string, a: string) => `<h3>${q}</h3><p>${a}</p><h3>${q} again?</h3><p>${a}</p><h3>${q} once more?</h3><p>${a}</p>`;

test("importFromUrls: pages are tagged with their source, failures are listed, order is kept", async () => {
  const { entries, failures } = await importFromUrls(
    ["https://camp.example/faq", "https://camp.example/blocked", "https://camp.example/empty", "https://camp.example/health"],
    async (url) => {
      if (url.endsWith("/blocked")) throw new ImportBlockedError();
      if (url.endsWith("/empty")) return "<p>Nothing here.</p>";
      if (url.endsWith("/health")) return page("Who is the nurse?", "A registered nurse lives on site.");
      return page("What time is pickup?", "Pickup is at 4:30 PM.");
    }
  );
  assert.equal(entries.length, 6);
  assert.equal(entries[0].title, "What time is pickup?");
  assert.equal(entries[0].source, "https://camp.example/faq");
  assert.equal(entries[3].source, "https://camp.example/health");
  assert.deepEqual(
    failures.map((f) => [f.url, f.blocked]),
    [["https://camp.example/blocked", true], ["https://camp.example/empty", false]]
  );
});

test("importFromUrls: one slow page doesn't stall the rest, and the overall limit holds", async () => {
  const timeouts: number[] = [];
  const started = Date.now();
  const { entries, failures } = await importFromUrls(
    ["https://camp.example/slow", "https://camp.example/a", "https://camp.example/b", "https://camp.example/c"],
    (url, timeoutMs) => {
      timeouts.push(timeoutMs);
      if (url.endsWith("/slow")) {
        // Behaves like fetchFaqPage: gives up when its time runs out.
        return new Promise((_, reject) => setTimeout(() => reject(new ImportError("That page took too long to load.")), timeoutMs));
      }
      return Promise.resolve(page(`Is there question ${url.slice(-1)}?`, "An answer long enough to keep."));
    },
    { overallTimeoutMs: 400, concurrency: 2 }
  );
  assert.ok(Date.now() - started < 1_000, "finished within the overall limit");
  assert.equal(entries.length, 9, "the three quick pages all imported");
  assert.deepEqual(failures.map((f) => f.url), ["https://camp.example/slow"]);
  assert.ok(timeouts.every((t) => t <= 400), "no page is given more than the time left");
});

test("importFromUrls: pages not started before the deadline are reported, not fetched", async () => {
  let clock = 0;
  const fetched: string[] = [];
  const { failures } = await importFromUrls(
    ["https://camp.example/1", "https://camp.example/2"],
    async (url) => {
      fetched.push(url);
      clock += 30_000; // this page used up all the time
      return page("A question", "An answer.");
    },
    { overallTimeoutMs: 20_000, concurrency: 1, now: () => clock }
  );
  assert.deepEqual(fetched, ["https://camp.example/1"]);
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /ran out of time/);
});

test("the save step accepts every entry a multi-page preview can show (Codex, #38)", () => {
  assert.equal(reviewedCount("150"), IMPORT_LIMITS.maxTotalEntries);
  assert.equal(reviewedCount("90"), 90);
  assert.equal(reviewedCount("9999"), IMPORT_LIMITS.maxTotalEntries);
  assert.equal(reviewedCount("abc"), 0);
  assert.equal(reviewedCount("-3"), 0);
  assert.ok(IMPORT_LIMITS.maxTotalEntries > IMPORT_LIMITS.maxEntries);
});

// ---------------------------------------------------------------------------
// Heading-style pasted pages and several pages in one paste (issue #41).
// Fixtures are invented for these tests; none is copied from a camp's site.
// ---------------------------------------------------------------------------

const HEADED_TOPICS: Array<[string, string]> = [
  ["Sibling Discount", "Families registering two or more campers save 5% on each additional camper's fee."],
  ["Homesickness", "Counsellors check in with every camper daily and call home if a child is struggling."],
  ["Waiting List", "When a session is full, join the waiting list and we will email you if a spot opens."],
  ["Arrival Day", "Check-in runs from 2 to 4 pm at the main lodge on the first Sunday of each session."],
  ["Departure Day", "Pick-up is between 10 am and noon on the last Saturday, after the closing campfire."],
  ["Packing List", "A full packing list is sent with your confirmation; please label every item clearly."],
  ["Cabin Requests", "Each camper may request one friend of a similar age, and we try our best to honour it."],
  ["Medication", "All medication goes to the health centre on arrival in its original labelled container."],
  ["Food Allergies", "Our kitchen prepares separate meals for campers with allergies noted on their forms."],
  ["Swimming", "Every camper takes a swim test on the first day and wears a buddy tag at the waterfront."],
  ["Mail and Packages", "Letters are delivered daily; we ask families not to send food in care packages."],
  ["Phones and Devices", "Campers leave phones in the office; they are returned on the last day of the session."],
  ["Spending Money", "Campers don't need cash; tuck shop purchases are charged to a camp account."],
  ["Laundry", "Campers staying two weeks or longer have one load of laundry done in the middle week."],
  ["Visiting", "There is no visiting day during sessions, so campers can settle in without disruption."],
  ["Bus Service", "A supervised coach leaves the city on arrival day and returns on departure day."],
  ["Financial Help", "Our assistance fund covers part of the fee for families who apply before the spring."],
  ["Refund Policy", "Cancellations made more than thirty days before a session receive a full refund."],
  ["Staff Training", "Every counsellor completes a week of first aid, safety and leadership training in June."],
];

test("paste: a 19-heading page gives 19 entries titled by heading (#41)", () => {
  const text = HEADED_TOPICS.flatMap(([heading, answer]) => [heading, answer, ""]).join("\n");
  const entries = extractFaqEntriesFromText(text);
  assert.equal(entries.length, 19);
  assert.deepEqual(entries.map((e) => e.title), HEADED_TOPICS.map(([heading]) => heading));
  assert.equal(entries[1].content, HEADED_TOPICS[1][1]);
});

test("paste: a 12-topic page with a stray question inside an answer keeps its headings (#41)", () => {
  const topics = HEADED_TOPICS.slice(0, 12).map(([heading, answer]) => [heading, answer]);
  // A question written inside an answer, as camps often do.
  topics[3] = [
    "Arrival Day",
    "Check-in runs from 2 to 4 pm at the main lodge.\nRunning late?\nCall the office and we will hold your camper's spot.",
  ];
  const entries = extractFaqEntriesFromText(topics.flat().join("\n"));
  assert.equal(entries.length, 12);
  assert.deepEqual(entries.map((e) => e.title), topics.map(([heading]) => heading));
  assert.match(entries[3].content, /Running late\?\nCall the office/);
});

test("paste: a heading page with three stray questions still splits on its headings (#41)", () => {
  const topics = HEADED_TOPICS.map(([heading, answer]) => [heading, answer]);
  for (const i of [2, 8, 14]) topics[i][1] += "\nNot sure?\nAsk us any time by phone or email.";
  const entries = extractFaqEntriesFromText(topics.flat().join("\n"));
  assert.equal(entries.length, 19);
  assert.equal(entries[8].title, "Food Allergies");
});

test("paste: an 18-question FAQ still parses by question (#41)", () => {
  const questions = HEADED_TOPICS.slice(0, 18).map(([heading, answer]) => [
    `What should I know about ${heading.toLowerCase()}?`,
    answer,
  ]);
  const text = ["Frequently Asked Questions", ...questions.flat()].join("\n");
  const entries = extractFaqEntriesFromText(text);
  assert.equal(entries.length, 18);
  assert.ok(entries.every((e) => e.title.endsWith("?")));
});

test("paste: page markers label each entry with its page (#41)", () => {
  const text = [
    "--- page: Health and Safety ---",
    "Medication",
    HEADED_TOPICS[7][1],
    "Food Allergies",
    HEADED_TOPICS[8][1],
    "Swimming",
    HEADED_TOPICS[9][1],
    "",
    "=== PAGE: Fees ===",
    "Is there a sibling discount?",
    "Yes. Families registering two or more campers save 5% on each additional camper.",
    "Can we get help with fees?",
    "Yes. Apply to our assistance fund before the spring.",
    "What is the refund policy?",
    "Cancellations more than thirty days ahead receive a full refund.",
    "Medication",
    "A repeated title keeps the first page's wording.",
  ].join("\n");
  const entries = extractPastedPages(text);
  assert.deepEqual(
    entries.map((e) => [e.source, e.title]),
    [
      ["Health and Safety", "Medication"],
      ["Health and Safety", "Food Allergies"],
      ["Health and Safety", "Swimming"],
      ["Fees", "Is there a sibling discount?"],
      ["Fees", "Can we get help with fees?"],
      ["Fees", "What is the refund policy?"],
    ]
  );
  // The marker lines never become entries or answer text.
  assert.ok(entries.every((e) => !/page:/i.test(e.title + e.content)));
});

test("paste: without markers, several pages read as one and entries have no source (#41)", () => {
  const text = HEADED_TOPICS.slice(0, 4).flatMap(([h, a]) => [h, a]).join("\n");
  const entries = extractPastedPages(text);
  assert.equal(entries.length, 4);
  assert.ok(entries.every((e) => e.source === undefined));
  assert.deepEqual(entries, extractFaqEntriesFromText(text));
});

test("paste: text before the first marker is kept, and an unnamed marker gets a page number (#41)", () => {
  const block = (from: number) => HEADED_TOPICS.slice(from, from + 3).flatMap(([h, a]) => [h, a]);
  const text = [...block(0), "--- page: ---", ...block(3)].join("\n");
  const entries = extractPastedPages(text);
  assert.deepEqual(
    entries.map((e) => e.source),
    [undefined, undefined, undefined, "Page 1", "Page 1", "Page 1"]
  );
});

test("paste: several pages share the multi-page cap (#41)", () => {
  const page = (n: number) =>
    [`--- page: Page ${n} ---`, ...Array.from({ length: 60 }, (_, i) => [`Topic ${n}-${i}`, `Answer number ${i} for page ${n}, long enough.`]).flat()];
  const text = [1, 2, 3].flatMap(page).join("\n");
  assert.equal(extractPastedPages(text).length, IMPORT_LIMITS.maxTotalEntries);
});

// ---------------------------------------------------------------------------
// Website menu lines in pasted pages (Research 25 Dec). Fixtures are shaped
// like the January camps' copied pages but invented for these tests.
// ---------------------------------------------------------------------------

// About 30 short menu lines before any content, as a camp contact page copies.
const SITE_MENU = [
  "Skip to content", "Menu", "Home", "About", "Our Story", "Staff", "Kids", "Summer Camps",
  "Day Camp", "Overnight Camp", "Leaders in Training", "Families", "Family Camp", "Retreats",
  "Rentals", "Beds", "Meeting Rooms", "Outdoor Ed", "Schools", "Get Involved", "Volunteer",
  "Jobs", "Donate", "Events", "News", "Shop", "Contact", "Register", "Log In", "Close",
];

// A menu that lists a camp's retreats by name.
const RETREAT_MENU = [
  "Retreats", "Men's Retreat", "Women's Retreat", "Youth Retreat", "Family Weekend",
  "Seniors' Week", "Marriage Retreat", "Winter Getaway", "Spring Work Weekend",
  "Pastors' Retreat", "Quilting Weekend", "Fall Colours Retreat",
];

const FOOTER = ["Privacy Policy", "Contact", "Donate", "© 2026 Example Camp. All rights reserved."];

const headedText = (n: number) => HEADED_TOPICS.slice(0, n).flatMap(([h, a]) => [h, a]);

test("menu lines: a 30-line site menu before a heading page is skipped (Research 25 Dec)", () => {
  const read = readPastedText([...SITE_MENU, ...headedText(6), ...FOOTER].join("\n"));
  assert.deepEqual(read.entries, extractFaqEntriesFromText(headedText(6).join("\n")));
  assert.deepEqual(read.skippedMenuLines, [...SITE_MENU, ...FOOTER]);
});

test("menu lines: a retreat-list menu before a question FAQ is skipped (Research 25 Dec)", () => {
  const faq = HEADED_TOPICS.slice(0, 5).flatMap(([h, a]) => [`What about ${h.toLowerCase()}?`, a]);
  const read = readPastedText([...RETREAT_MENU, "Frequently Asked Questions", ...faq].join("\n"));
  assert.equal(read.entries.length, 5);
  assert.ok(read.entries.every((e) => e.title.startsWith("What about")));
  assert.ok(read.entries.every((e) => !/Retreat|Weekend/.test(e.content)));
  // The page title just before the first question is kept (it's no menu
  // item for sure), and the question parse ignores it anyway.
  assert.deepEqual(read.skippedMenuLines, RETREAT_MENU);
});

test("menu lines: the first heading right after the menu is kept (Research 25 Dec)", () => {
  // Without a page title the menu runs straight into "Sibling Discount".
  const read = readPastedText([...SITE_MENU, ...headedText(4)].join("\n"));
  assert.equal(read.entries[0].title, "Sibling Discount");
  assert.equal(read.entries.length, 4);
  // A page title between the menu and the first heading is skipped with the menu.
  const titled = readPastedText([...SITE_MENU, "Good to Know", ...headedText(4)].join("\n"));
  assert.deepEqual(titled.entries.map((e) => e.title), read.entries.map((e) => e.title));
  assert.equal(titled.skippedMenuLines.at(-1), "Good to Know");
});

test("menu lines: a packing list closing the last answer is kept; a footer is not", () => {
  const packing = ["What should my camper bring?", "Pack the following:", "Sleeping bag", "Pillow", "Flashlight", "Water bottle"];
  const kept = readPastedText(packing.join("\n"));
  assert.deepEqual(kept.skippedMenuLines, []);
  assert.match(kept.entries[0].content, /Sleeping bag\nPillow\nFlashlight\nWater bottle$/);

  // The footer goes; the short packing lines just before it stay.
  const withFooter = readPastedText([...packing, ...FOOTER].join("\n"));
  assert.deepEqual(withFooter.skippedMenuLines, FOOTER);
  assert.equal(withFooter.entries[0].content, kept.entries[0].content);
});

test("menu lines: stoplist lines are skipped mid-page unless a sentence follows", () => {
  const text = [
    ...headedText(3),
    "Back to top",
    "Menu",
    "Our cook plans three hot meals a day and posts the week's menu in the dining hall.",
    ...headedText(6).slice(6),
  ].join("\n");
  const read = readPastedText(text);
  assert.deepEqual(read.skippedMenuLines, ["Back to top"]);
  assert.deepEqual(read.entries.map((e) => e.title), ["Sibling Discount", "Homesickness", "Waiting List", "Menu", "Arrival Day", "Departure Day", "Packing List"]);
});

test("menu lines: 'Keep menu lines' reads the text exactly as before", () => {
  const text = [...SITE_MENU, ...headedText(4)].join("\n");
  const read = readPastedText(text, { keepMenuLines: true });
  assert.deepEqual(read.skippedMenuLines, []);
  assert.deepEqual(read.entries, extractFaqEntriesFromText(text));
});

test("menu lines: each pasted page loses its own menu (Research 25 Dec)", () => {
  const text = [
    "--- page: Good to know ---", ...SITE_MENU.slice(0, 8), ...headedText(3),
    "--- page: Health ---", ...RETREAT_MENU, ...HEADED_TOPICS.slice(7, 10).flatMap(([h, a]) => [h, a]),
  ].join("\n");
  const read = readPastedText(text);
  assert.deepEqual(read.entries.map((e) => [e.source, e.title]), [
    ["Good to know", "Sibling Discount"], ["Good to know", "Homesickness"], ["Good to know", "Waiting List"],
    ["Health", "Medication"], ["Health", "Food Allergies"], ["Health", "Swimming"],
  ]);
  assert.equal(read.skippedMenuLines.length, 8 + RETREAT_MENU.length);
});

test("menu lines: PR #46's 18-question and 19-heading pages parse the same", () => {
  const headings = HEADED_TOPICS.flatMap(([h, a]) => [h, a, ""]).join("\n");
  const questions = ["Frequently Asked Questions", ...HEADED_TOPICS.slice(0, 18).flatMap(([h, a]) => [`What should I know about ${h.toLowerCase()}?`, a])].join("\n");
  for (const text of [headings, questions]) {
    const read = readPastedText(text);
    assert.deepEqual(read.skippedMenuLines, []);
    assert.deepEqual(read.entries, extractFaqEntriesFromText(text));
  }
});

test("menu lines: a page that is only short lines keeps them all", () => {
  // Nothing follows the run, so there is no content to protect: leave it.
  assert.deepEqual(stripMenuLines(["Arrival", "Sunday", "Departure", "Saturday"]).skipped, []);
});

test("menu lines: a stoplist word heading the first section keeps its answer (Codex, PR #48)", () => {
  const read = readPastedText(
    ["Skip to content", "Home", "Menu", "Our cook prepares three hot meals every day for all campers.", ...headedText(3)].join("\n")
  );
  assert.deepEqual(read.skippedMenuLines, ["Skip to content", "Home"]);
  assert.deepEqual(read.entries.map((e) => e.title), ["Menu", "Sibling Discount", "Homesickness", "Waiting List"]);
  assert.match(read.entries[0].content, /three hot meals/);
});

// ---------------------------------------------------------------------------
// Mid-page and pre-footer clutter (Research 26 Dec). Fixtures are invented,
// shaped like Medeba's FAQ, Mini-Yo-We's health page and Kawartha's FAQ.
// ---------------------------------------------------------------------------

test("menu lines: 'Back to Top' between questions is always skipped (Research 26 Dec, Medeba)", () => {
  const faq = HEADED_TOPICS.slice(0, 5).flatMap(([h, a], i) => [
    `What should I know about ${h.toLowerCase()}?`,
    a,
    ...(i < 4 ? [i % 2 ? "Back to Top ↑" : "Back to Top"] : []),
  ]);
  const read = readPastedText(["Frequently Asked Questions", ...faq].join("\n"));
  assert.equal(read.entries.length, 5);
  assert.ok(read.entries.every((e) => e.title.startsWith("What should I know about")));
  assert.ok(read.entries.every((e) => !/Back to Top/i.test(e.content)));
  assert.deepEqual(read.skippedMenuLines, ["Back to Top", "Back to Top ↑", "Back to Top", "Back to Top ↑"]);
});

test("menu lines: 'Back to Top' with a », › or > suffix is still skipped before a heading (Codex, PR #52)", () => {
  for (const link of ["Back to Top »", "Back to top ›", "Back to Top >", "back to top |"]) {
    const read = readPastedText([...headedText(2), link, ...headedText(8).slice(14)].join("\n"));
    assert.deepEqual(read.skippedMenuLines, [link]);
    assert.deepEqual(read.entries.map((e) => e.title), ["Sibling Discount", "Homesickness", "Medication"]);
    assert.ok(read.entries.every((e) => !/back to top/i.test(e.content)));
  }
});

test("menu lines: a photo row and a '(opens in a new tab)' callout don't split an answer (Research 26 Dec, Mini-Yo-We)", () => {
  const before = "All medication goes to the health centre on arrival in its original labelled container.";
  const after = "Our nurse gives each dose at meal times and keeps a record that families can ask to see.";
  const text = [
    "Health Centre", "A registered nurse lives on site for every session and sees campers each morning.",
    "Medication", before,
    "Camp photo", "Camp photo", "Camp photo", "Camp photo", "Camp photo",
    "Camper Medication Resource PDF (opens in a new tab)",
    after,
    "Food Allergies", "Our kitchen prepares separate meals for campers with allergies noted on their forms.",
  ].join("\n");
  const read = readPastedText(text);
  assert.deepEqual(read.entries.map((e) => e.title), ["Health Centre", "Medication", "Food Allergies"]);
  assert.equal(read.entries[1].content, `${before}\n${after}`);
  assert.deepEqual(read.skippedMenuLines, [
    "Camp photo", "Camp photo", "Camp photo", "Camp photo", "Camp photo",
    "Camper Medication Resource PDF (opens in a new tab)",
  ]);
  // Single placeholders and image file names go too.
  assert.deepEqual(stripMenuLines(["Medication", before, "Photo", "image 2", "nurse-station.jpg", after]).kept, ["Medication", before, after]);
});

// About 15 link lines after the last answer and before the footer.
const LINK_BLOCK = [
  "For Parents", "Summer Camp Registration Portal", "Camper Forms", "Dates and Rates",
  "For Educators", "Outdoor Education", "School Programs",
  "For Visitors", "Directions", "Rentals",
  "For Our Supporters", "Ways to Give", "Annual Report", "Volunteer", "Careers",
];

test("menu lines: a link block after the last answer is skipped, footer or not (Research 26 Dec, Kawartha)", () => {
  const page = headedText(HEADED_TOPICS.length);
  for (const footer of [FOOTER, []]) {
    const read = readPastedText([...page, ...LINK_BLOCK, ...footer].join("\n"));
    assert.deepEqual(read.entries, extractFaqEntriesFromText(page.join("\n")));
    assert.equal(read.entries.at(-1)?.title, "Staff Training");
    assert.deepEqual(read.skippedMenuLines, [...LINK_BLOCK, ...footer]);
  }
});

test("menu lines: a list a question or colon leads into still stays before the footer", () => {
  const items = ["Sleeping bag", "Pillow", "Flashlight", "Water bottle"];
  const faq = [
    ...HEADED_TOPICS.slice(0, 3).flatMap(([h, a]) => [`What about ${h.toLowerCase()}?`, a]),
    "What should my camper bring?", ...items,
  ];
  const read = readPastedText([...faq, ...FOOTER].join("\n"));
  assert.deepEqual(read.skippedMenuLines, FOOTER);
  assert.equal(read.entries.at(-1)?.content, items.join("\n"));
  // A list after a sentence that ends in a full stop is read as a link block;
  // the director sees it under "Skipped" and can keep menu lines.
  const afterSentence = readPastedText(["Medication", HEADED_TOPICS[7][1], ...items, ...FOOTER].join("\n"));
  assert.deepEqual(afterSentence.skippedMenuLines, [...items, ...FOOTER]);
});

test("menu lines: a photo row whose alt texts paste glued on one line is skipped (#58, Research 27 Dec)", () => {
  const before = "Campers swim only when a lifeguard is on the dock, and every cabin has a swim buddy.";
  const after = "Swim tests take place on the first afternoon, so pack a swimsuit in the day bag.";
  const glued = [
    "Campers at the waterfrontCampers at the waterfront",
    "PlaceholderPlaceholderPlaceholderPlaceholderPlaceholder",
    "ImageImageImageImage",
    "Lakeside cabins at dusk Lakeside cabins at dusk Lakeside cabins at dusk",
  ];
  for (const row of glued) {
    const text = ["Health Centre", "A nurse is on site every week.", "Swimming", before, row, after].join("\n");
    const read = readPastedText(text);
    assert.deepEqual(read.skippedMenuLines, [row], row);
    assert.deepEqual(read.entries.map((e) => e.title), ["Health Centre", "Swimming"], row);
    assert.equal(read.entries[1].content, `${before}\n${after}`, row);
    // "Keep menu lines" still turns the filter off.
    assert.deepEqual(readPastedText(text, { keepMenuLines: true }).skippedMenuLines, [], row);
  }
  // A lone "Placeholder", "Image" or "Photo", any case, is always skipped.
  for (const word of ["Placeholder", "placeholder", "IMAGE", "photo"]) {
    assert.deepEqual(stripMenuLines(["Swimming", before, word, after]).skipped, [word]);
  }
});

test("menu lines: repeated words that are real text stay (#58)", () => {
  const keep = [
    "Walla Walla", // two copies with a space: a place name, not a photo row
    "Bye Bye", // phrase too short
    "Go! Go! Go!", // ends in punctuation
    "Swim Week", // not a repeat
    "Image gallery and photo policy",
    "Campers at the waterfront swim at the waterfront",
  ];
  for (const line of keep) {
    assert.deepEqual(stripMenuLines(["Swimming", "Every cabin swims each morning.", line, "Lifeguards watch every swim."]).skipped, [], line);
  }
  // A very long repeated line is left alone (and checked quickly).
  const long = "x".repeat(700);
  const started = Date.now();
  assert.deepEqual(stripMenuLines(["Swimming", "Every cabin swims each morning.", long]).skipped, []);
  assert.ok(Date.now() - started < 200);
});
