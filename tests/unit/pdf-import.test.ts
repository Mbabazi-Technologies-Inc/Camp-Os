import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ImportError } from "../../lib/kb-import";
import { entriesFromPdfLines, readPdfLines } from "../../lib/pdf-import";

const pdf = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}.pdf`, import.meta.url)));

test("a handbook becomes answers by heading, with the packing list kept whole", async () => {
  const entries = entriesFromPdfLines(await readPdfLines(pdf("handbook")));
  assert.deepEqual(entries, [
    { title: "Drop-off and pickup", category: "pickup_times", content: "Drop-off is from 2 to 4 pm on Sunday at the main lodge. Pickup is at 10 am on Saturday. Please bring photo ID." },
    { title: "What to pack", category: "packing_list", content: "Please label everything.\nClothing:\n- Rain jacket\n- Closed-toe shoes\nBedding:\n- Sleeping bag\n- Pillow" },
    { title: "Refunds", category: "policy", content: "Cancel 30 days before your session for a full refund, less the $50 deposit. After that, fees are not refunded." },
  ]);
});

test("scans, other files and oversized files explain themselves", async () => {
  await assert.rejects(readPdfLines(pdf("scan")), (e) => e instanceof ImportError && /scan/.test(e.message));
  await assert.rejects(readPdfLines(new TextEncoder().encode("hello there")), /isn't a PDF/);
  await assert.rejects(readPdfLines(new Uint8Array(4_000_001)), /over 4 MB/);
  await assert.rejects(readPdfLines(new TextEncoder().encode("%PDF-1.7 broken")), ImportError);
});

test("a long section is split, never cut", () => {
  const long = Array.from({ length: 200 }, (_, i) => `Sentence number ${i} about the rules at camp.`);
  const entries = entriesFromPdfLines([
    { text: "Rules", size: 16, page: 1 }, ...long.map((text) => ({ text, size: 11, page: 1 })),
    { text: "Phones", size: 16, page: 1 }, { text: "Phones stay at home, please.", size: 11, page: 1 },
  ]);
  assert.match(entries[0].title, /part 1/);
  assert.ok(entries.every((e) => e.content.length <= 5000));
  assert.match(entries.map((e) => e.content).join(" "), /number 199 about/);
});
