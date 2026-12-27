import { test } from "node:test";
import assert from "node:assert/strict";
import {
  KB_PROMPT_BUDGET,
  formatEntry,
  resolveSources,
  scoreEntries,
  selectKnowledge,
  type RankableEntry,
} from "../../lib/ai/kb-select";
import { analyzeAndDraftEmail } from "../../lib/ai/email";
import { analyzeOffline } from "../../lib/ai/offline";

// Synthetic FAQ entries, shaped like the camp FAQs Research checked on 21 Dec
// (question titles, answers of a few sentences). None of this is real camp text.
const PADDING =
  " If anything is unclear, the office team is happy to help by email or phone during office hours, and the parent handbook has more detail." +
  " Answers are reviewed each spring, so check back before your session for the latest information from our team.";

const FILLER: [string, string][] = [
  ["What are the session dates?", "Sessions run from early July to late August. Each one starts on a Sunday afternoon and ends the following Saturday morning."],
  ["How much does it cost?", "Fees depend on the length of the session. Rates for the season are posted on the registration page, and a deposit holds the space."],
  ["What should my camper pack?", "Bring a sleeping bag, pillow, flashlight, sunscreen, a refillable water bottle, rain gear and sturdy shoes for the trails."],
  ["Is there a bus to camp?", "A coach leaves from the city at 9 a.m. on the first day and returns on the last day at noon. Seats are booked in advance."],
  ["What time is drop-off?", "Drop-off is between 2 and 4 p.m. on the first day at the main lodge, where a counsellor greets each family."],
  ["What time is pick-up?", "Pick-up is between 9 and 11 a.m. on the last day. Only adults on the authorized list may take a camper home."],
  ["What will my camper eat?", "Three meals and two snacks are served each day in the dining hall, with a salad bar and a vegetarian choice at every meal."],
  ["Can you handle food allergies?", "The kitchen is nut-aware and prepares separate meals for common allergies when the health form lists them."],
  ["Who is the camp nurse?", "A registered nurse lives on site for the whole season and runs the health centre, which is open around the clock."],
  ["How is medication handled?", "All medication is handed to the nurse at drop-off in its original packaging and given at the times on the health form."],
  ["Can I send mail?", "Letters and postcards are delivered at lunch. Please write the camper's name and session on the envelope."],
  ["Can I send a care package?", "Small packages are welcome, but food is kept out of the sleeping areas because of animals."],
  ["What activities are offered?", "Canoeing, archery, climbing, arts and crafts, swimming, drama and nature hikes, with free choice in the afternoon."],
  ["Is swimming supervised?", "Every swim is watched by certified lifeguards, and each swimmer takes a test on the first day to set their area."],
  ["What happens if it rains?", "Most programs continue in light rain. In storms, groups move to the lodge and the craft barn for indoor games."],
  ["Is there a store?", "The tuck shop opens after dinner. Families can add spending money to an account when they register."],
  ["Do you offer financial assistance?", "Bursaries are available for families who need help with fees. Apply with the form on our website before May."],
  ["What is the refund policy?", "Deposits are non-refundable. Fees are refunded, less the deposit, for cancellations made at least 30 days before the session."],
  ["Can my camper attend for more than one session?", "Yes, many campers stay for two sessions. The weekend between sessions is supervised and includes a trip to town."],
  ["What age groups do you serve?", "Overnight programs are for ages 7 to 16. Our leadership program is for teens aged 16 and 17."],
  ["Do you have a leadership program?", "The leadership program teaches teens to plan activities, lead games and look after younger groups."],
  ["Are there day camp options?", "Day camp runs on weekdays in July for ages 5 to 10, with a bus from two locations in town."],
  ["Is camp accessible?", "Most buildings have ramps, and we work with families before the season to plan for any accessibility needs."],
  ["What about homesickness?", "Feeling homesick is normal. Counsellors keep campers busy and check in privately, and we call home if it does not settle."],
  ["Can I call my camper?", "Campers do not take calls during their stay, but the office will pass on an urgent message the same day."],
  ["Will you post photos?", "Photos are shared in a private online gallery a few times a week. Ask the office for the gallery password."],
  ["What is the faith component?", "Each day includes an optional chapel time with songs and a short story in the outdoor amphitheatre."],
  ["Are there trips out of camp?", "Older campers can join a canoe trip of two or three nights with trained trip leaders and satellite contact."],
  ["What is the staff-to-camper ratio?", "We keep one adult for every six younger campers and one for every eight older campers."],
  ["How are staff hired?", "All staff have a police check, references and a week of training in safety, first aid and child protection."],
  ["Do you have family camp?", "Family camp runs on the Labour Day weekend, with meals, lodging and activities for all ages."],
  ["Can we rent the site?", "Groups can book the site in spring and fall for retreats. Contact the office for availability and rates."],
  ["What is the address?", "Camp is on the north shore of the lake, about two hours from the city. Directions are on the website."],
  ["Is there Wi-Fi?", "There is no guest Wi-Fi. The office has a connection for emergencies and for staff to share photos."],
  ["Do campers need a swim test?", "Yes. The swim test on day one decides which areas of the waterfront a camper may use."],
  ["What is your sun safety plan?", "Campers wear hats and sunscreen during outdoor programs and rest in the shade after lunch."],
  ["How do I update my contact details?", "Log in to your family account and update the emergency contact section at any time before the session."],
  ["Can my camper bring a friend?", "Friends who register for the same session may meet at activities, though groups are formed by age."],
  ["Do you provide bedding?", "No. Campers bring their own sleeping bag and pillow; beds have mattresses with waterproof covers."],
  ["What forms are required?", "A health form, an emergency contact form and a signed waiver are due two weeks before the session."],
];

function faq(targets: [string, string][], at: number): RankableEntry[] {
  const entries: RankableEntry[] = FILLER.map(([title, content], i) => ({
    id: `filler-${i}`,
    category: "faq",
    title,
    content: content + PADDING,
  }));
  // Targets go in the back half, where the old 12,000-character cut dropped them.
  entries.splice(at, 0, ...targets.map(([title, content], i) => ({ id: `target-${i}`, category: "faq", title, content: content + PADDING })));
  return entries;
}

const CAMPS: { name: string; targets: [string, string][] }[] = [
  {
    name: "Beacon-like",
    targets: [
      ["Can my camper do laundry?", "Campers staying two weeks or longer have one load of laundry washed mid-session. Pack clothes for at least a week and label every item."],
      ["Can my camper bring a cell phone to camp?", "Cell phones stay at home. Campers travelling alone may hand a phone to staff at check-in and get it back at the end."],
      ["Does Beacon have rules about camp life?", "Yes. Every camper agrees to our code of conduct: respect for others, staying with your group and following staff directions."],
    ],
  },
  {
    name: "Mini-Yo-We-like",
    targets: [
      ["Can I register for next summer?", "Registration for next summer opens each fall. You can sign up online as soon as the new dates are posted, and returning families get early access."],
      ["How do I make a cabin request?", "Campers may request one cabin mate within a year of their age. Add the request when you register; we do our best but can't promise it."],
      ["What is your electronics policy?", "Phones, tablets, game consoles and other electronics stay at home. Campers on the bus may bring a music player, which staff collect on arrival."],
    ],
  },
  {
    name: "Kawartha-like",
    targets: [
      ["Sibling Discount", "Families registering two or more children receive 10% off the fee for each additional camper."],
      ["Waiting List", "When a session is full you can join the waiting list online. We call families in order as spots open."],
    ],
  },
  {
    name: "Kwasind-like",
    targets: [["Staff Supervision", "Each cabin has two counsellors who sleep in the cabin overnight. All counsellors are at least 17 and trained in first aid."]],
  },
  {
    name: "IAWAH-like",
    targets: [["Do we need to visit a Doctor before camp?", "No visit is needed unless your camper has a new condition. The health form asks for the date of the last check-up."]],
  },
];

// Research, 21 Dec, section 4: each email rewrites a published question.
const RANKING_CASES: [string, string, string][] = [
  ["Beacon-like", "Hi, will my daughter be able to wash clothes during her two weeks?", "Can my camper do laundry?"],
  ["Beacon-like", "Is my son allowed to keep his phone with him at camp?", "Can my camper bring a cell phone to camp?"],
  ["Beacon-like", "Are there rules the kids have to follow, like a code of conduct?", "Does Beacon have rules about camp life?"],
  ["Mini-Yo-We-like", "We're already thinking about 2027. Can we sign up yet?", "Can I register for next summer?"],
  ["Mini-Yo-We-like", "My twins want to be in the same cabin as their cousin. How do we ask?", "How do I make a cabin request?"],
  ["Mini-Yo-We-like", "Can he bring his tablet for the bus ride?", "What is your electronics policy?"],
  ["Kawartha-like", "We're sending two kids. Is there any discount?", "Sibling Discount"],
  ["Kawartha-like", "The session is full. Can we go on a list in case a spot opens?", "Waiting List"],
  ["Kwasind-like", "Who is with the campers overnight, and how old are the counsellors?", "Staff Supervision"],
  ["IAWAH-like", "Do we need a doctor's visit before she comes?", "Do we need to visit a Doctor before camp?"],
];

function rankOf(email: string, entries: RankableEntry[], title: string): number {
  const scores = scoreEntries(email, entries);
  const order = entries.map((e, i) => ({ e, i, s: scores[i] })).sort((a, b) => b.s - a.s || a.i - b.i);
  return order.findIndex(({ e }) => e.title === title) + 1;
}

test("a small knowledge base is sent whole, in its usual order", () => {
  const entries = FILLER.slice(0, 5).map(([title, content]) => ({ category: "faq", title, content }));
  const { sent, text } = selectKnowledge("Is there a bus?", entries);
  assert.deepEqual(sent, entries);
  assert.equal(text, entries.map((e, i) => formatEntry(`K${i + 1}`, e)).join("\n\n"));
});

test("over the budget, the entry the email asks about is sent and nothing is cut mid-answer (#39)", () => {
  // 80 entries, well over 12,000 characters; the email is about the last one added.
  const entries: RankableEntry[] = [...FILLER, ...FILLER].map(([title, content], i) => ({
    id: `e${i}`,
    category: "faq",
    title: `${title} (${i})`,
    content: content + PADDING,
  }));
  entries.push({
    id: "last",
    category: "rentals",
    title: "Rental rates for retreat groups",
    content: "Retreat groups pay $45 per person per night, with a minimum of 20 guests and a $500 deposit." + PADDING,
  });
  const total = entries.map((e) => e.content.length + e.title.length).reduce((a, b) => a + b, 0);
  assert.ok(total > KB_PROMPT_BUDGET * 2, "fixture should be well over the budget");

  const { sent, text } = selectKnowledge("What are your rental rates for a retreat group of 30?", entries);
  assert.equal(sent[0].id, "last", "the matching entry comes first");
  assert.ok(text.length <= KB_PROMPT_BUDGET);
  sent.forEach((entry, i) => assert.ok(text.includes(formatEntry(`K${i + 1}`, entry)), `K${i + 1} is whole`));
  assert.ok(sent.length < entries.length);
});

test("Research's ranking cases: the camp's own answer ranks in the top 3 and reaches the prompt", () => {
  for (const [camp, email, title] of RANKING_CASES) {
    const { targets } = CAMPS.find((c) => c.name === camp)!;
    const entries = faq(targets, 30);
    assert.ok(entries.map((e) => e.content).join("").length > KB_PROMPT_BUDGET, `${camp} fixture is over budget`);
    const rank = rankOf(email, entries, title);
    assert.ok(rank >= 1 && rank <= 3, `${email} → "${title}" ranked ${rank}`);
    const { sent } = selectKnowledge(email, entries);
    assert.ok(sent.some((e) => e.title === title), `${title} was sent`);
  }
});

test("sources only name entries that were sent", () => {
  const sent = [
    { id: "a", category: "faq", title: "Waiting List", content: "x" },
    { id: null, category: "faq", title: "Sibling Discount", content: "y" },
  ];
  assert.deepEqual(resolveSources(["K2", "[K1]", "K1", "K9", "Waiting List", 3, "k2"], sent), [
    { id: null, title: "Sibling Discount" },
    { id: "a", title: "Waiting List" },
  ]);
  assert.deepEqual(resolveSources(undefined, sent), []);
  assert.deepEqual(resolveSources("K1", sent), []);
});

test("the offline writer reports the entries it drafted from", () => {
  const knowledgeBase = [
    { id: "kb-1", category: "pickup", title: "Early pickup procedure", content: "For an early pickup, sign out at the office and show photo ID. Tell us the time in advance." },
    { id: "kb-2", category: "billing", title: "Refunds", content: "Refunds are issued within 30 days." },
  ];
  const matched = analyzeOffline({
    originalEmail: "I need to pickup Jamie early on Friday. Do I sign out at the office?",
    knowledgeBase,
  });
  assert.deepEqual(matched.sources, [{ id: "kb-1", title: "Early pickup procedure" }]);
  const none = analyzeOffline({ originalEmail: "Do you sell hoodies with the logo?", knowledgeBase });
  assert.deepEqual(none.sources, []);
});

test("with OpenAI configured, the prompt carries the relevant entry and sources are checked", async () => {
  const entries = faq(CAMPS[2].targets, 30);
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  const realKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-test-not-real";
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const prompt: string = body.messages[1].content;
    calls.push(prompt);
    const label = /\[(K\d+)\] \[faq\] Sibling Discount/.exec(prompt)?.[1] ?? "K99";
    const content = JSON.stringify({
      category: "billing",
      urgency: "low",
      summary: "Asks about a sibling discount.",
      draft: "Hello, families with two or more campers get 10% off.",
      suggested_task: null,
      sources: [label, "K999", "Sibling Discount"],
    });
    return new Response(
      JSON.stringify({
        id: "x",
        object: "chat.completion",
        created: 0,
        model: "test",
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  }) as typeof fetch;
  try {
    const analysis = await analyzeAndDraftEmail({
      originalEmail: "We're sending two kids. Is there any discount?",
      knowledgeBase: entries,
    });
    assert.equal(calls.length, 1);
    assert.match(calls[0], /Sibling Discount/);
    // The knowledge base was trimmed to the budget (plus the email and headings).
    assert.ok(calls[0].length < KB_PROMPT_BUDGET + 1000, `prompt is ${calls[0].length} characters`);
    assert.deepEqual(analysis.sources, [{ id: "target-0", title: "Sibling Discount" }]);
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = realKey;
  }
});
