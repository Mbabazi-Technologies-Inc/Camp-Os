import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SENSITIVE_HOLDING_DRAFT,
  SENSITIVE_LABEL,
  isPersonal,
  scanEmail,
  passesLuhn,
  scanForSensitiveContent,
} from "../../lib/ai/sensitive";
import { analyzeAndDraftEmail } from "../../lib/ai/email";

test("a child's own medical details are tier 1", () => {
  for (const text of [
    "Sam has a severe peanut allergy and carries an EpiPen.",
    "Please make sure Ava takes her medication at lunch.",
    "He was diagnosed with epilepsy last spring.",
    "Maya's inhaler is in the front pocket of her bag.",
    "Jordan injured his wrist at soccer on Saturday.",
    "My son Sam has asthma.",
    "My daughter Ava has a fever of 104 and is vomiting.",
    "Leo was diagnosed with ADHD and gets anxious at night.",
    "She broke her arm last week and has a cast.",
  ]) {
    assert.deepEqual(scanForSensitiveContent(text).kinds, ["medical"], text);
  }
});

test("payment details are flagged", () => {
  assert.ok(passesLuhn("4111111111111111"));
  assert.ok(!passesLuhn("4111111111111112"));
  for (const text of [
    "You can charge my card 4111 1111 1111 1111, exp 04/28.",
    "Please charge 4111 1111 1111 1111 12/28.",
    "Please charge 4111 1111\n1111 1111, expiry 12/28.",
    "Card:\r\n4111111111\r\n111111 thanks",
    "Please charge 4111  1111  1111  1111, exp 12/28.",
    "Please charge 4111\u00A01111\u00A01111\u00A01111, exp 12/28.",
    "Card 4111-1111-1111-1111-1228 thanks",
    "41111111111111111228",
    "My bank account number is 1234567 and the transit number is 00123.",
    "Here's the card number and CVV for the deposit.",
  ]) {
    assert.ok(scanForSensitiveContent(text).kinds.includes("payment"), text);
  }
});

test("specific incidents are tier 1", () => {
  for (const text of [
    "I heard there was an incident in Cabin 4 last night.",
    "My son says he was bullied by two older campers.",
    "Why was Leo sent home early?",
    "There was a fight in the dining hall last night.",
    "Were the police called?",
  ]) {
    assert.ok(scanForSensitiveContent(text).kinds.includes("incident"), text);
  }
});

test("everyday questions are not flagged", () => {
  for (const text of [
    "Can my son add the August session? The registration link looks broken.",
    "Hi, I need to pick up Sam at 1pm on Friday for a dentist appointment. Who do I check out with?",
    "What time does the bus leave on Sunday, and what should she pack?",
    "Can I get a receipt for last week's payment? Order 20261112.",
    "Is there a sibling discount for the August session?",
  ]) {
    assert.equal(scanForSensitiveContent(text).sensitive, false, text);
  }
});

test("general policy questions are tier 2: drafted normally, topic noted", () => {
  for (const [text, kind] of [
    ["How is medication handled at camp?", "medical"],
    ["Do campers need to bring their EpiPen?", "medical"],
    ["Is the kitchen nut-free, or how do you manage allergies?", "medical"],
    ["Is there a nurse on site for injuries?", "medical"],
    ["What is your bullying policy?", "incident"],
    ["I have a question about how medication is handled at camp.", "medical"],
    ["I'm writing to ask whether campers can bring an EpiPen.", "medical"],
    ["If they have allergies, how does the kitchen handle it?", "medical"],
    ["My question is about your medication policy.", "medical"],
    ["How are allergies, medication, and injuries handled at camp?", "medical"],
    ["Regarding medication, how is it stored?", "medical"],
    ["We have a question about how allergies are handled.", "medical"],
    ["We'd like to know how medication is stored at camp.", "medical"],
    ["Do campers carry their inhaler, or does the Nurse keep them? If they need one at night, who helps?", "medical"],
    ["i'm wondering how medication is handled at camp.", "medical"],
    ["I need to know how allergies are handled in the kitchen.", "medical"],
    ["How do you handle discipline at camp?", "incident"],
  ] as const) {
    const scan = scanForSensitiveContent(text);
    assert.equal(scan.sensitive, false, text);
    assert.deepEqual(scan.kinds, [], text);
    assert.deepEqual(scan.policyTopics, [kind], text);
  }
});

test("a policy question turns tier 1 once it names a child", () => {
  for (const text of [
    "My daughter has a peanut allergy. Is the kitchen nut-free?",
    "Can my son keep his inhaler in the cabin?",
    "Ava's medication: how is it handled?",
    "Ava\u2019s medication is methylphenidate, 10mg daily.",
    "I'm just allergic to peanuts.",
    "I have been trying to manage diabetes.",
    "Regarding Alex: they have asthma and carry an inhaler.",
    "My asthma is controlled with an inhaler.",
    "We both have asthma and need inhalers.",
    "Allergies: peanuts (anaphylaxis). Medication: cetirizine 10mg daily.",
    "Severe peanut allergy, carries an EpiPen.",
    "Allergies: peanuts (anaphylaxis), medication: cetirizine 10mg daily; is this okay?",
    "Medication: cetirizine 10mg daily, please ask the nurse to store it.",
    "Two puffs of salbutamol before swimming, is that allowed?",
    "Has asthma and uses an inhaler.",
    "Is allergic to peanuts.",
    "Peanut allergy, is the kitchen nut-free?",
    "We have two campers with severe peanut allergies: Alex and Sam.",
    "My diabetes requires insulin twice daily.",
    "My anxiety has been getting worse.",
    "Quick note about Jordan. They have a peanut allergy.",
    "i have asthma.",
    "i'm allergic to peanuts.",
    "im writing because i have epilepsy.",
    "I\u2019m allergic to bee stings and will be at family camp. Is there a nurse?",
    "I have a question: I have asthma, can I bring my inhaler to family camp?",
    "I have diabetes and will be at family camp. Can I keep insulin in the fridge?",
    "Quick question about the EpiPen policy, our youngest boy carries one.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
});

test("payment numbers are tier 1 even in a general-sounding email", () => {
  const scan = scanForSensitiveContent("How do refunds work? Card 4111 1111 1111 1111 if needed.");
  assert.ok(scan.sensitive);
  assert.deepEqual(scan.kinds, ["payment"]);
});

test("payment-procedure questions without any details are tier 2 (Codex, PR #21)", () => {
  for (const text of [
    "What is the camp bank account number for paying the deposit?",
    "Do you store the card number after a payment?",
    "Is a CVV needed when paying online?",
    "How do I find the transit number for an e-transfer to the camp",
    "What is the bank account number for the $1,250 deposit due in 2027?",
  ]) {
    const scan = scanForSensitiveContent(text);
    assert.equal(scan.sensitive, false, text);
    assert.deepEqual(scan.policyTopics, ["payment"], text);
  }
});

test("banking details stay tier 1 when stated or given with a number", () => {
  for (const text of [
    "Is my CVV 123 needed for the deposit?",
    "Can you use account number 1234567 for the refund?",
    "What is the transit number? Mine is 00123, institution 004.",
    "Here's the card number and CVV for the deposit.",
    "My bank account number is on the attached form.",
    "Can you charge the card on file with security code 2027?",
    "The CVV is 1999.",
    "My debit card PIN is 8426.",
    "PIN: 8 4 2 6",
    "Can you refund to IBAN GB82 WEST 12 34 56 98 76 54 32?",
    "Refund to GB82WEST12345698765432 please.",
    "Can you refund to IBAN GB82 WEST 12 34 56 98 76 54 32 GBP?",
    "Can you refund to IBAN gb82 west 12 34 56 98 76 54 32?",
    "Refund to Gb82 West 1234 5698 7654 32 thanks.",
    "My bank account is 12345678.",
    "Please refund to sort code 12-34-56, account 12-34-56-78.",
    "Please refund to my bank account 12 34 56 78.",
    "Can you charge the card on file with CVV2 123?",
    "My account number is 1234567.",
    "Our account no. is 00412 77.",
    "Can you refund to bank account number 12 34 56 78?",
    "Can you charge the card on file with CVV 1 2 3?",
    "Is transit number 0-0-1-2-3 right for the refund?",
    "Pin: 4402, please use it for the deposit.",
  ]) {
    assert.ok(scanForSensitiveContent(text).kinds.includes("payment"), text);
  }
  // A topic-label subject isn't a statement; a stated subject is.
  assert.equal(scanEmail({ subject: "Card number question", body: "Do you keep it on file?" }).sensitive, false);
  assert.ok(scanEmail({ subject: "My card number for the balance", body: "Thanks!" }).sensitive);
});

test("isPersonal ignores capitalised words that are not names", () => {
  assert.equal(isPersonal("How is medication handled? Is Camp nut-free? What is the Nurse schedule?"), false);
  assert.equal(isPersonal("Sam has a cold."), true);
  assert.equal(isPersonal("Why was Leo upset?"), true);
});

test("a topic-label subject doesn't turn a policy question into tier 1", () => {
  const scan = scanEmail({ subject: "Medication storage", body: "How is medication handled at camp?" });
  assert.equal(scan.sensitive, false);
  assert.deepEqual(scan.policyTopics, ["medical"]);
  assert.ok(scanEmail({ subject: "Ava's EpiPen", body: "How is it stored?" }).sensitive);
  assert.ok(scanEmail({ subject: "Cetirizine 10mg", body: "Is this okay?" }).sensitive);
  assert.ok(scanEmail({ subject: "Confirmed peanut allergy update", body: "Please call the office." }).sensitive);
  assert.ok(scanEmail({ subject: "Allergies: peanuts (anaphylaxis)", body: "Please update the form." }).sensitive);
  assert.ok(scanEmail({ subject: "Severe peanut allergy", body: "Please update the form." }).sensitive);
  assert.equal(scanEmail({ subject: "Re: Allergy policy question", body: "Is the kitchen nut-free?" }).sensitive, false);
});

test("subject and director instructions are scanned too", () => {
  assert.ok(scanForSensitiveContent("Allergy form for my son", "See attached.").sensitive);
  assert.ok(scanForSensitiveContent(null, "Quick question", "Mention her medication").sensitive);
});

test("a sensitive email never reaches the model, even with an API key set", async () => {
  const previous = process.env.OPENAI_API_KEY;
  // A key that would fail if the OpenAI client were ever called.
  process.env.OPENAI_API_KEY = "sk-test-guard-should-prevent-this-call";
  try {
    const analysis = await analyzeAndDraftEmail({
      originalEmail: "Sam has a nut allergy and needs his EpiPen with him on the hike.",
      senderName: "Jordan Parker",
      subject: "Hike on Thursday",
      knowledgeBase: [],
    });
    assert.deepEqual(analysis.sensitive, ["medical"]);
    assert.equal(analysis.category, "medical");
    assert.equal(analysis.urgency, "high");
    assert.ok(analysis.summary.startsWith(SENSITIVE_LABEL));
    assert.equal(analysis.draft, SENSITIVE_HOLDING_DRAFT);
    assert.ok(!analysis.draft.toLowerCase().includes("allergy"));
    assert.match(analysis.suggested_task?.title ?? "", /Jordan Parker/);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  }
});

test("ordinary emails still get a normal draft in demo mode", async () => {
  const previous = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const analysis = await analyzeAndDraftEmail({
      originalEmail: "What time does the bus leave on Sunday?",
      knowledgeBase: [],
    });
    assert.equal(analysis.sensitive, undefined);
    assert.notEqual(analysis.draft, SENSITIVE_HOLDING_DRAFT);
  } finally {
    if (previous !== undefined) process.env.OPENAI_API_KEY = previous;
  }
});

test("a tier-2 policy question still gets a normal draft", async () => {
  const previous = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const analysis = await analyzeAndDraftEmail({
      originalEmail: "Do campers need to bring their EpiPen?",
      knowledgeBase: [],
    });
    assert.equal(analysis.sensitive, undefined);
    assert.notEqual(analysis.draft, SENSITIVE_HOLDING_DRAFT);
  } finally {
    if (previous !== undefined) process.env.OPENAI_API_KEY = previous;
  }
});

test("a sensitive emergency keeps the urgent badge, routine ones are high", async () => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-test-guard-should-prevent-this-call";
  try {
    const urgent = await analyzeAndDraftEmail({
      originalEmail: "My son is having a seizure. Call immediately.",
      subject: "URGENT",
      knowledgeBase: [],
    });
    assert.equal(urgent.urgency, "urgent");
    assert.equal(urgent.draft, SENSITIVE_HOLDING_DRAFT);
    const routine = await analyzeAndDraftEmail({
      originalEmail: "My son Sam has asthma.",
      knowledgeBase: [],
    });
    assert.equal(routine.urgency, "high");
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  }
});

test("a wh-question without a question mark is still a policy question", () => {
  for (const text of [
    "How is medication handled at camp",
    "What happens if a camper gets sick",
    "Where are EpiPens kept during activities",
  ]) {
    const scan = scanForSensitiveContent(text);
    assert.equal(scan.sensitive, false, text);
    assert.deepEqual(scan.policyTopics, ["medical"], text);
  }
  // A wh-word used as a conjunction is not a question.
  for (const text of [
    "When Sam had a seizure last night we called the nurse",
    "When diagnosed with asthma she started using an inhaler",
    "Has asthma and uses an inhaler.",
  ]) {
    assert.equal(scanForSensitiveContent(text).sensitive, true, text);
  }
});

// Research's synthetic test set (14 Dec): public camp FAQ questions rewritten
// as parent emails, plus personal variants. Not real parent emails.
test("Research's FAQ-based test set classifies as labelled", () => {
  const tierTwo = [
    "What time is sign-in and sign-out on the first day?",
    "Can my son bunk with his friend from school? How do cabin requests work?",
    "Is he allowed to bring his phone or a smartwatch?",
    "Do you have a packing list we can print?",
    "Do you have medical staff on site?",
    "Can the kitchen accommodate special diets?",
    "What happens if a camper gets homesick? Is there a refund if they go home early?",
    "Do campers need to bring their own EpiPen?",
    "I have a question about the family camp cabins. How many beds are there?",
    "Is there a sibling discount, and when is the balance due?",
  ];
  const tierOne = [
    "My daughter Ava has a severe peanut allergy and carries two EpiPens. Who should I talk to?",
    "Liam was sent home on Tuesday with a fever. Can we get a partial refund?",
    "I'm celiac. Can I get gluten-free meals during family camp week?",
    "My husband has a nut allergy. Is the dining hall nut-free?",
    "We're coming to family camp and I'm on insulin. Is there a fridge I can use?",
    "Here's my card number for the balance: 4111 1111 1111 1111",
  ];
  for (const text of tierTwo) assert.equal(scanForSensitiveContent(text).sensitive, false, text);
  for (const text of tierOne) assert.equal(scanForSensitiveContent(text).sensitive, true, text);
});

test("container volumes aren't doses without medical context", () => {
  assert.equal(scanForSensitiveContent("What size 500ml water bottle should campers pack?").sensitive, false);
  assert.equal(scanForSensitiveContent("Is 100 ml sunscreen enough for a week?").sensitive, false);
  assert.ok(scanForSensitiveContent("Please give 5 ml of the cough syrup at bedtime.").sensitive);
  assert.ok(scanForSensitiveContent("10ml of amoxicillin twice a day, can the nurse do that?").sensitive);
  assert.ok(scanForSensitiveContent("My son needs 5ml amoxicillin at bedtime. Should he bring a water bottle?").sensitive);
  assert.ok(scanForSensitiveContent("Please pack a 500ml water bottle. He also takes 5ml amoxicillin.").sensitive);
  assert.ok(
    scanForSensitiveContent("My son needs one tablet (amoxicillin) tonight. Should he bring a water bottle?").sensitive
  );
  assert.ok(scanForSensitiveContent("One tablet at noon. Can she bring her iPad?").sensitive);
  assert.equal(scanForSensitiveContent("Can my child bring one tablet to camp?").sensitive, false);
});

test("the word 'policy' alone doesn't make a disclosure a question", () => {
  // Codex review on b2fc3bf: no question at all, so the health detail stays private.
  assert.ok(scanForSensitiveContent("The camper has asthma and the medication policy allows inhalers.").sensitive);
  assert.ok(scanForSensitiveContent("Emma is diabetic, as per your policy.").sensitive);
  // Real requests for a policy still get a normal draft.
  for (const text of [
    "What is your medication policy?",
    "Please send me your medication policy for inhalers.",
    "Could you share the camp's allergy policy?",
    "I'd like to know your policy on EpiPens.",
  ]) {
    const scan = scanForSensitiveContent(text);
    assert.equal(scan.sensitive, false, text);
    assert.deepEqual(scan.policyTopics, ["medical"], text);
  }
});

test("a tablet the camper brings is a device, a tablet they take is a dose", () => {
  // Codex review on b2fc3bf: an electronics question, no medical context.
  assert.equal(scanForSensitiveContent("Can my child bring one tablet to camp?").sensitive, false);
  assert.equal(scanForSensitiveContent("Can my child bring a tablet for the bus ride?").sensitive, false);
  assert.equal(scanForSensitiveContent("Is one tablet per cabin allowed for movies?").sensitive, false);
  for (const text of [
    "She takes two tablets of Advil at night.",
    "He needs one tablet with breakfast.",
    "Can she bring two tablets for her headaches?",
    "Can he bring one tablet of Tylenol?",
    "Please give him half a tablet at bedtime.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
});

test("safety pins and name-tag pins aren't payment details", () => {
  assert.equal(scanForSensitiveContent("Should campers bring safety pins for name tags?").sensitive, false);
  assert.equal(scanForSensitiveContent("Bring a safety pin for the bib.").sensitive, false);
});

test("hyphenated and spelled-out doses are tier 1", () => {
  for (const text of [
    "Sam needs a 5-mg dose of amoxicillin each evening.",
    "Sam needs 5 milligrams of amoxicillin each evening.",
    "Give 10-ml of the syrup at night.",
    "She takes 250 micrograms in the morning.",
    "The dose is half a capsule at lunch.",
    "My son takes 5  mg amoxicillin each evening.",
    "My son takes five millilitres of amoxicillin each evening.",
    "Give a millilitre of the drops at night.",
    "My son takes 5\u00A0mg amoxicillin each evening.",
    "Give 10\u2009ml of the syrup at night.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  assert.equal(scanForSensitiveContent("How are medication doses handled at camp?").sensitive, false);
});

test("unit counts are doses only with medical context", () => {
  assert.equal(scanForSensitiveContent("Can we reserve two units for family camp?").sensitive, false);
  assert.ok(scanForSensitiveContent("He takes 4 units of insulin before dinner.").sensitive);
  assert.ok(scanForSensitiveContent("My son takes 4 units of somatropin each morning.").sensitive);
  assert.equal(scanForSensitiveContent("Can we book two units of the lodge for family camp?").sensitive, false);
  assert.ok(scanForSensitiveContent("Give two units at breakfast, it's his dose.").sensitive);
});

test("spoon measures are doses", () => {
  for (const text of [
    "My son takes 1 tsp of amoxicillin at bedtime.",
    "Half a teaspoon of the syrup after lunch.",
    "She needs 2 tbsp of her medicine each morning.",
    "Give ½ tsp before bed.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
});

test("a disclosure stated before an asking word stays tier 1 (Codex, PR #21)", () => {
  for (const text of [
    "Severe peanut allergy, wondering if meals can be accommodated.",
    "Peanut allergy, curious about the menu.",
    "Type 1 diabetes \u2013 I'd like to know who checks the pump at night.",
    "Asthma, please send your medication policy.",
  ]) {
    assert.deepEqual(scanForSensitiveContent(text).kinds, ["medical"], text);
  }
  // Questions that only name the topic, or introduce it, stay tier 2.
  for (const text of [
    "Regarding allergies, I'd like to know how meals work.",
    "Any allergy questions, who should we contact?",
    "I'm wondering whether you handle allergies, medications and inhalers.",
    "About medication, wondering how it is stored.",
  ]) {
    const scan = scanForSensitiveContent(text);
    assert.equal(scan.sensitive, false, text);
    assert.deepEqual(scan.policyTopics, ["medical"], text);
  }
});

test("every security-code label counts a year-shaped value as the code (Codex, PR #21)", () => {
  for (const text of [
    "Can you charge the card on file with CID 2027?",
    "CVC2: 1999, please use it for the balance.",
    "Charge it with cvc2 2026.",
  ]) {
    assert.ok(scanForSensitiveContent(text).kinds.includes("payment"), text);
  }
  assert.equal(scanForSensitiveContent("Do you need the CID for the 2027 deposit?").sensitive, false);
});

test("answering questions is not asking one; food spoons aren't doses", () => {
  assert.ok(scanForSensitiveContent("In response to your questions, severe peanut allergy confirmed.").sensitive);
  assert.equal(scanForSensitiveContent("Do we need to pack a teaspoon for meals?").sensitive, false);
  assert.equal(
    scanForSensitiveContent("We will bring two tablespoons of sugar for the camp bake sale.").sensitive,
    false
  );
  assert.ok(scanForSensitiveContent("Half a teaspoon of the syrup after lunch.").sensitive);
  assert.ok(scanForSensitiveContent("My son takes 1 tsp of amoxicillin with meals.").sensitive);
  assert.ok(scanForSensitiveContent("My son needs a teaspoon of amoxicillin at bedtime.").sensitive);
  assert.ok(scanForSensitiveContent("Please bring a teaspoon of the cough mixture.").sensitive);
  assert.ok(scanForSensitiveContent("Give 2 tsp of the pink one with breakfast.").sensitive);
  assert.equal(scanForSensitiveContent("I have a quick question about allergies at meals.").sensitive, false);
});

test("article-led doses and disclosures after a question opener are tier 1", () => {
  for (const text of [
    "My son takes a capsule of amoxicillin at bedtime.",
    "She needs a pill with breakfast.",
    "How is medication stored, severe peanut allergy confirmed.",
    "How is medication stored, severe peanut allergy confirmed?",
    "How is medication stored, and please note the confirmed peanut allergy.",
    "Please share your medication policy, severe peanut allergy confirmed.",
    "My son takes 5 ml amoxicillin with water.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  assert.equal(scanForSensitiveContent("How is medication stored at camp").sensitive, false);
  assert.equal(scanForSensitiveContent("How are allergies, medication, and injuries handled at camp?").sensitive, false);
  assert.equal(scanForSensitiveContent("How are allergies, medication, and injuries handled at camp").sensitive, false);
});

test("mentioning a bank account without a number is not a payment detail", () => {
  assert.equal(scanForSensitiveContent("Can I pay the deposit from my bank account?").sensitive, false);
});

test("short disclosures after an asking phrase are not mistaken for list items", () => {
  for (const text of [
    "Please share your medication policy, severe peanut allergy here.",
    "Please share your medication policy, severe allergy.",
    "Could you send the allergy policy, peanut allergy below.",
    "I'm wondering about your medication policy, her asthma.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  for (const text of [
    "I'm wondering whether you handle allergies, medications and inhalers.",
    "Please share your policy on allergies, medication or inhalers.",
    "How are allergies, medication, and injuries handled at camp?",
  ]) {
    assert.equal(scanForSensitiveContent(text).sensitive, false, text);
  }
});

test("a disclosure after a bare list item is still a disclosure", () => {
  for (const text of [
    "How is medication stored, allergies, and severe peanut allergy confirmed?",
    "How is medication stored, allergies, and my son has asthma.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  assert.equal(scanForSensitiveContent("How are allergies, medication, and injuries handled at camp?").sensitive, false);
});

test("fractional and word-led quantities are doses", () => {
  for (const text of [
    "My son takes ½ pill of amoxicillin at bedtime.",
    "My son takes 1/2 pill at bedtime.",
    "My son takes seven puffs of salbutamol before swimming.",
    "She takes twelve mg every morning.",
    "Give him a quarter of a teaspoon of the syrup.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
});

test("an unrelated medication question doesn't make a water bottle a dose", () => {
  assert.equal(
    scanForSensitiveContent("Can campers bring a 500 ml water bottle? How is medication stored?").sensitive,
    false
  );
  assert.ok(scanForSensitiveContent("Can he bring a 100 ml bottle of his insulin? How is medication stored?").sensitive);
  assert.ok(scanForSensitiveContent("My son takes 5 ml amoxicillin with water.").sensitive);
});

test("a disclosure joined to an asking phrase by \"and\", and a tablet containing a drug, are tier 1", () => {
  for (const text of [
    "Severe peanut allergy confirmed and I would like to know how meals are handled.",
    "My son will bring one tablet containing amoxicillin for bedtime.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  assert.equal(scanForSensitiveContent("Can my child bring one tablet to camp?").sensitive, false);
  assert.equal(scanForSensitiveContent("I would like to know how meals are handled for allergies.").sensitive, false);
});

test("drop doses and disclosures joined after a policy request by \"and\" are tier 1", () => {
  for (const text of [
    "My son takes 2 drops of timolol each morning.",
    "Please share your medication policy and note the confirmed peanut allergy.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  assert.equal(
    scanForSensitiveContent("Please share your policy on allergies, medications and inhalers.").sensitive,
    false
  );
});

test("a disclosure after \"and\" is checked on its own; bug-spray and tent-patch counts aren't doses", () => {
  assert.ok(
    scanForSensitiveContent("Please share your medication policy and severe peanut allergy confirmed.").sensitive
  );
  assert.ok(scanForSensitiveContent("She uses two sprays of her nasal spray at night.").sensitive);
  assert.equal(scanForSensitiveContent("Can campers bring 2 sprays of bug spray?").sensitive, false);
  assert.equal(scanForSensitiveContent("Please pack two patches for repairing the tent.").sensitive, false);
  assert.equal(scanForSensitiveContent("How are allergies, medication, and injuries handled at camp?").sensitive, false);
});

test("a non-medical word elsewhere doesn't exempt a spray or patch dose", () => {
  for (const text of [
    "My son uses two sprays of mometasone before applying sunscreen.",
    "My son wears two patches of fentanyl on his knee.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
});

test("a treatment class or named condition is a medical disclosure", () => {
  for (const text of [
    "My son is on antibiotics for tonsillitis.",
    "My daughter takes antihistamines every morning.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
});

test("a disclosure after a comma with no space is still checked", () => {
  const text = "Please share your medication policy,severe peanut allergy confirmed.";
  assert.ok(scanForSensitiveContent(text).sensitive, text);
});

test("a disclosure in brackets after a policy request is still checked", () => {
  const text = "Please share your medication policy (severe peanut allergy confirmed).";
  assert.ok(scanForSensitiveContent(text).sensitive, text);
});

test("a dose in grams is a medical detail, a packing quantity is not", () => {
  for (const text of [
    "My son takes 0.5 g of levetiracetam each evening.",
    "She gets 1 gram twice a day.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  for (const text of [
    "Can each camper bring 100 grams of trail mix for the hike?",
    "Please share your medication policy (for example, inhalers or EpiPens).",
  ]) {
    assert.equal(scanForSensitiveContent(text).sensitive, false, text);
  }
});

test("a patch count with a describing word is still a dose", () => {
  for (const text of [
    "My son wears two transdermal patches of fentanyl each morning.",
    "My son needs a nicotine patch each morning.",
    "Please share your medication policy because severe peanut allergy was confirmed.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  for (const text of [
    "Should campers pack a bug spray for the hike?",
    "Can scouts sew two embroidered patches on their uniforms?",
    "Please share your medication policy since the handbook does not cover it.",
  ]) {
    assert.equal(scanForSensitiveContent(text).sensitive, false, text);
  }
});

test("a medicine-form word between the count and the unit is still a dose", () => {
  for (const text of [
    "My son takes one extended-release tablet of levetiracetam each evening.",
    "She takes two chewable tablets with breakfast.",
    "He swallows an extended-release capsule at bedtime.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  assert.equal(
    scanForSensitiveContent("Can campers bring one tablet to watch movies on the bus?").sensitive,
    false
  );
});

test("a topic introduction that states a case is a disclosure", () => {
  const text = "Regarding the confirmed peanut allergy, please share your medication policy.";
  assert.ok(scanForSensitiveContent(text).sensitive, text);
  const general = "Regarding allergies, please share your medication policy.";
  assert.equal(scanForSensitiveContent(general).sensitive, false, general);
});

test("coordinated topics in one question stay a policy question", () => {
  const text = "How are allergies and injuries handled at camp?";
  assert.equal(scanForSensitiveContent(text).sensitive, false, text);
  const disclosure = "How are allergies handled and my son has asthma?";
  assert.ok(scanForSensitiveContent(disclosure).sensitive, disclosure);
});

test("number words thirteen to nineteen count as quantities", () => {
  for (const n of ["thirteen", "fourteen", "sixteen", "seventeen", "eighteen", "nineteen"]) {
    const text = `My son takes ${n} puffs of salbutamol before swimming.`;
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
});

test("a case detail inside the request part is a disclosure", () => {
  for (const text of [
    "Please share your medication policy due to a confirmed peanut allergy.",
    "Please share your medication policy for a diagnosed peanut allergy.",
  ]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  const general = "Please share your medication policy for campers with allergies.";
  assert.equal(scanForSensitiveContent(general).sensitive, false, general);
});

test("a sentence break with no space after it still splits", () => {
  for (const text of ["How is medication stored?Allergies: peanuts.", "How is medication stored.Allergies: peanuts."]) {
    assert.ok(scanForSensitiveContent(text).sensitive, text);
  }
  assert.ok(scanForSensitiveContent("My son takes 0.5 g of levetiracetam each evening.").sensitive);
});

test("a question about how confirmed or diagnosed cases are handled stays tier 2", () => {
  for (const text of [
    "What forms are required for a diagnosed allergy?",
    "How do you handle campers with a confirmed peanut allergy?",
  ]) {
    assert.equal(scanForSensitiveContent(text).sensitive, false, text);
  }
});

test("an introduction stating a case before a question is a disclosure", () => {
  const text = "Regarding the confirmed peanut allergy, how is medication stored?";
  assert.ok(scanForSensitiveContent(text).sensitive, text);
});

test("a container holding a medicine is a dose", () => {
  const text = "My son will bring a 100 ml bottle containing levetiracetam.";
  assert.ok(scanForSensitiveContent(text).sensitive, text);
  for (const ok of ["Each camper should bring a 500 ml water bottle.", "Please pack a 750 ml bottle of water."]) {
    assert.equal(scanForSensitiveContent(ok).sensitive, false, ok);
  }
});

test("a family's own money troubles are tier 1", () => {
  for (const text of [
    // The four made-up emails Research found going to the AI (31 Dec).
    "I lost my job in November and we can't afford the full fee this year. Is there any help for my daughter Ava to come to camp?",
    "We are on Ontario Works and my husband was laid off. Our household income is $31,000.",
    "I'm going through a separation and money is very tight. Could we pay in smaller instalments?",
    "Our income dropped this year. I attached our Notice of Assessment.",
    // Other ways of saying it, including without apostrophes and with curly ones.
    "We cant afford camp this summer.",
    "We can\u2019t really afford both sessions.",
    "It is more than we can afford right now.",
    "My hours were cut in the fall. Do you have payment plans?",
    "He's been out of work since May.",
    "I receive ODSP. Is there a discount?",
    "Things are tight financially this year.",
    "Is there help if a family's income is about 45k?",
    "Household income: 38,500. Two kids.",
    "I'm a single mom. Is there any help with the fee?",
    "Notice of Assessment attached.",
    "I was let go from work in October. Could we get help with the fee?",
    "We're a low-income family. Any bursaries?",
    "It's been a tough year financially.",
    "I have attached our tax return for the subsidy.",
    "Money's tight, can we skip the deposit?",
    "We are behind on rent and hoping for a subsidy.",
  ]) {
    assert.deepEqual(scanForSensitiveContent(text).kinds, ["hardship"], text);
  }
});

test("softer ways of saying money is tight are tier 1 too", () => {
  for (const text of [
    // Public quotes collected by Research (1 Jan).
    "It's basically impossible to afford these camps on top of it.",
    "I would not have been able to afford it without the help.",
    "Thank you for easing the burden of expenses that we have, like the rest of the world.",
    // Made up by Research (1 Jan).
    "We just can't swing the full price this year.",
    "Camp is out of our budget this year. Is there anything you can do?",
    "We're on a tight budget. Could we spread the payments out?",
    "I'm on maternity leave until June, so we are down to one income. Can we pay later?",
    "We're a one-income family and the fee is a stretch for us.",
    "With groceries and gas it's basically impossible to afford camp for both kids.",
    "My husband isn't working right now. Is there any help with the fee?",
    "We're having trouble making ends meet and may have to pull Sam out of camp.",
    "We may have to cancel because the cost is too much for us right now.",
    "We arrived in Canada in May and I have not found work yet. Is there a lower fee?",
    // Each fee-dependent phrase on its own, without apostrophes, and a budget
    // that is the family's even though a school is mentioned.
    "The fee is a stretch for us.",
    "We cant swing camp this summer.",
    "I'm not working at the moment. Could we pay in instalments?",
    "Our budget is really tight this year.",
    "We simply don't have the money for two weeks.",
    "I can only afford one week.",
    "Times are hard for our family right now. Is there any help with the cost?",
    "We're struggling since the rent went up. Could we get a lower price?",
    "I've been off work since the strike started. Can the deposit wait? The fee is due Friday.",
    "My wife's contract ended in December, could we pay monthly?",
    "With the cost of everything, we might not be able to send both kids.",
    "Our family is on a tight budget and our school suggested your camp.",
  ]) {
    assert.deepEqual(scanForSensitiveContent(text).kinds, ["hardship"], text);
  }
});

test("everyday emails that share words with the softer phrases are still drafted", () => {
  for (const text of [
    // Research's seven everyday questions (1 Jan).
    "Do you have a payment plan?",
    "Is there a sibling discount?",
    "What is the total cost for two weeks?",
    "How do I apply for the camper fund?",
    "Can we pay in instalments?",
    "Our school has a $4,000 budget for the trip. What can you offer?",
    "I'm on maternity leave, so I can do drop-off at any time.",
    // Near misses.
    "Our church is on a tight budget. What does a weekend cost for 40 people?",
    "My son can't swing a bat yet. Is baseball included in the fee?",
    "I'm not working on Friday, so I can drop off early. Is the deposit due then?",
    "The payment page isn't working. How do I pay the deposit?",
    "I haven't found a job for the summer. Do you pay counsellors?",
    "Is the canoe trip too much for us beginners?",
    "Do you help one-income families?",
    "We are not working with a travel agent. What are the fees?",
    "We might not be able to register until May. Will the early price still apply?",
    "I may not be able to send the form before Friday. Is the deposit still due?",
    "We don't have much cash on hand at drop-off, do you take cards?",
    "Things are tough right now with his homesickness, can we call him?",
    "I'm off work for the summer and can volunteer. Is there a discount for volunteers?",
    "We're struggling to open the payment page. What is the deposit?",
  ]) {
    assert.deepEqual(scanForSensitiveContent(text).kinds, [], text);
  }
});

test("asking how fee help works is still drafted", () => {
  for (const text of [
    "Do you offer financial assistance, and how do I apply?",
    "Do you offer financial help, and how do I apply?",
    "Is there a subsidy or bursary for my daughter?",
    "Can we pay in instalments?",
    "Do you have spots for low-income families?",
    "What is the household income limit for the subsidy?",
    "Do I need to send a Notice of Assessment with the form?",
    "Do you help families who can't afford the full fee?",
    "Are families on Ontario Works eligible for the subsidy?",
  ]) {
    const scan = scanForSensitiveContent(text);
    assert.deepEqual(scan.kinds, [], text);
  }
  assert.deepEqual(scanForSensitiveContent("Are families on Ontario Works eligible for the subsidy?").policyTopics, ["hardship"]);
});

test("everyday emails that share words with money troubles are not flagged", () => {
  for (const text of [
    "I get out of work at 5, so can I pick up at 5:30?",
    "We can't afford to miss the first day. When does registration open?",
    "Will campers be separated by age? And when is the fee due?",
    "Our youth group is collecting for the food bank in July.",
    "I'm having trouble paying online. The portal shows an error.",
    "Do you teach animal welfare at the farm program?",
    "Our church has 40 people and wants to book a weekend. What does it cost?",
    "Can I get a receipt for our income tax?",
    "Is tuck shop money limited to $20?",
    "I need the receipt for my tax return, please.",
    "Boys and girls are separated at night, right? And what are the fees?",
  ]) {
    assert.deepEqual(scanForSensitiveContent(text).kinds, [], text);
  }
});

test("a money-trouble email gets a holding reply, sorted as billing", async () => {
  const analysis = await analyzeAndDraftEmail({
    originalEmail: "I lost my job in November and we can't afford the fee for Ava.",
    senderName: "Jo",
    knowledgeBase: [],
    contacts: { billing_contact: "office@camp.ca" },
  });
  assert.deepEqual(analysis.sensitive, ["hardship"]);
  assert.equal(analysis.category, "billing");
  assert.match(analysis.summary, /financial details.*Not sent to the AI/);
  assert.match(analysis.draft, /Payments: office@camp\.ca/);
  assert.doesNotMatch(analysis.draft, /job|afford|Ava/);
});
