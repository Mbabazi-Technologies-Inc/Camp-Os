// Knowledge-base import from a camp's public FAQ web page (issue #13).
//
// A director pastes one URL. The server fetches the page (public internet
// only, with size and time limits), pulls out question-and-answer pairs and
// shows them as proposed entries. Nothing is saved until the director reviews
// them. This module has no Next or Supabase imports so it can be unit-tested.

import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import type { KnowledgeCategory } from "@/lib/supabase/database.types";

export interface ImportedEntry {
  title: string;
  content: string;
  category: KnowledgeCategory;
  /** The page it came from, when the import read more than one. */
  source?: string;
}

export const IMPORT_LIMITS = {
  /** Largest page we'll read, in bytes. A long FAQ page is 100-300 KB. */
  maxBytes: 1_500_000,
  /** Whole fetch, including redirects. */
  timeoutMs: 8_000,
  maxRedirects: 3,
  maxEntries: 60,
  maxTitleChars: 160,
  maxContentChars: 1_500,
  /** Addresses in one import: camps often split answers over several pages. */
  maxUrls: 10,
  /** Pages fetched at the same time. */
  concurrency: 3,
  /** Whole multi-page import. Each page still has its own 8-second limit. */
  overallTimeoutMs: 20_000,
  /** Entries in one import across all its pages. */
  maxTotalEntries: 150,
} as const;

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string };

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".corp", ".intranet"];

/**
 * Checks a pasted URL before anything is fetched: http(s) only, no user
 * name or password, the usual ports, and not a private or local host.
 * A bare domain ("campbigcanoe.ca/faq") is read as https.
 */
export function checkImportUrl(raw: string): UrlCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Paste the address of your FAQ page." };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, error: "That doesn't look like a web address." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "Only http and https web pages can be imported." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Web addresses with a user name or password can't be imported." };
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    return { ok: false, error: "Only pages on the standard web ports can be imported." };
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    host === "localhost" ||
    (!host.includes(".") && !isIP(host)) ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    return { ok: false, error: "Only public web pages can be imported." };
  }
  if (isIP(host) && isPrivateAddress(host)) {
    return { ok: false, error: "Only public web pages can be imported." };
  }
  return { ok: true, url };
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const PRIVATE_V4: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3], // multicast and reserved, through 255.255.255.255
];

/** The 16 bytes of an IPv6 address, or null if it can't be read. */
function ipv6Bytes(ip: string): number[] | null {
  let text = ip.toLowerCase().split("%")[0];
  const v4 = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const n = ipv4ToInt(v4[1]);
    text = text.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  const bytes: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    const value = parseInt(group, 16);
    bytes.push(value >> 8, value & 0xff);
  }
  return bytes;
}

/** True for loopback, private, link-local, carrier-grade NAT and reserved addresses. */
export function isPrivateAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const n = ipv4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (version === 6) {
    const bytes = ipv6Bytes(ip);
    if (!bytes) return true;
    const zeros = (from: number, to: number) => bytes.slice(from, to).every((b) => b === 0);
    const embeddedV4 = bytes.slice(12).join(".");
    // ::ffff:a.b.c.d, however it is written ("::ffff:7f00:1" is 127.0.0.1).
    if (zeros(0, 10) && bytes[10] === 0xff && bytes[11] === 0xff) return isPrivateAddress(embeddedV4);
    // ::, ::1 and the old IPv4-compatible ::a.b.c.d form.
    if (zeros(0, 12)) return true;
    // 64:ff9b::/96, the NAT64 prefix, reaches the embedded IPv4 address.
    if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b && zeros(4, 12)) {
      return isPrivateAddress(embeddedV4);
    }
    // fc00::/7 unique local, fe80::/10 link-local, ff00::/8 multicast.
    return (bytes[0] & 0xfe) === 0xfc || (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) || bytes[0] === 0xff;
  }
  return true; // not an IP at all: refuse rather than guess
}

export type LookupFn = (host: string) => Promise<string[]>;

const defaultLookup: LookupFn = async (host) =>
  (await dnsLookup(host, { all: true, verbatim: true })).map((a) => a.address);

export class ImportError extends Error {}

/**
 * The website answered with a security check ("One moment, please...",
 * "Checking your browser") instead of the page, or refused a server visit.
 * That's the camp's own security setting: we don't try to get past it, we
 * offer "paste your FAQ text" instead.
 */
export class ImportBlockedError extends ImportError {
  constructor() {
    super(
      "Your website's security check stopped us from reading this page. Copy the FAQ text from your browser and paste it below instead."
    );
  }
}

const PRIVATE_HOST_MESSAGE = "Only public web pages can be imported.";

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address?: string | Array<{ address: string; family: number }>,
  family?: number
) => void;

/**
 * A `lookup` for Node's http/https that resolves the host itself and refuses
 * the connection if any address is private. Because the socket connects to
 * the address this returns, a DNS answer can't change between the check and
 * the connection (DNS rebinding).
 */
export function createSafeLookup(resolve: LookupFn = defaultLookup) {
  return (hostname: string, options: unknown, callback: LookupCallback) => {
    const wantsAll = typeof options === "object" && options !== null && (options as { all?: boolean }).all;
    resolve(hostname).then(
      (addresses) => {
        if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
          callback(new ImportError(PRIVATE_HOST_MESSAGE));
        } else if (wantsAll) {
          callback(null, addresses.map((address) => ({ address, family: isIP(address) })));
        } else {
          callback(null, addresses[0], isIP(addresses[0]));
        }
      },
      (error: NodeJS.ErrnoException) => callback(error)
    );
  };
}

export type Transport = (
  url: string,
  init: { signal: AbortSignal; headers: Record<string, string> }
) => Promise<Response>;

/** GET over Node's http/https, connecting only to addresses the safe lookup allowed. */
export function createSafeTransport(resolve: LookupFn = defaultLookup): Transport {
  const lookup = createSafeLookup(resolve);
  return (url, init) =>
    new Promise((resolvePromise, reject) => {
      const target = new URL(url);
      const client = target.protocol === "https:" ? https : http;
      const request = client.request(
        target,
        { method: "GET", headers: init.headers, signal: init.signal, lookup: lookup as never },
        (res) => {
          const status = res.statusCode ?? 0;
          // Response only accepts 200-599; anything else is a broken server.
          if (status < 100 || status > 599) {
            res.resume();
            reject(new ImportError(`That page didn't load (the website answered ${status}).`));
            return;
          }
          try {
            const headers = new Headers();
            for (const [key, value] of Object.entries(res.headers)) {
              if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
            }
            const noBody = status < 200 || status === 204 || status === 205 || status === 304 || (status >= 300 && status < 400);
            if (noBody) res.resume();
            resolvePromise(
              new Response(noBody ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), {
                status: Math.max(status, 200),
                headers,
              })
            );
          } catch {
            res.destroy();
            reject(new ImportError("We couldn't read that page. Try again, or add entries by hand."));
          }
        }
      );
      request.on("error", reject);
      // A "101 Switching Protocols" answer skips the response callback; refuse it.
      request.on("upgrade", (_res, socket) => {
        socket.destroy();
        reject(new ImportError("That address isn't a web page."));
      });
      // Anything else that closes the connection without a response.
      request.on("close", () => reject(new ImportError("We couldn't load that page. Check the address and try again.")));
      request.end();
    });
}

/**
 * Fetches a public web page as text. Every hop (including redirects) is
 * checked again, every address the host resolves to must be public, and the
 * connection itself goes only to a checked address.
 */
export async function fetchFaqPage(
  rawUrl: string,
  options: { transport?: Transport; lookup?: LookupFn; timeoutMs?: number } = {}
): Promise<{ html: string; finalUrl: string }> {
  const lookup = options.lookup ?? defaultLookup;
  const transport = options.transport ?? createSafeTransport(lookup);
  const signal = AbortSignal.timeout(options.timeoutMs ?? IMPORT_LIMITS.timeoutMs);

  let current = rawUrl;
  for (let hop = 0; hop <= IMPORT_LIMITS.maxRedirects; hop++) {
    const check = checkImportUrl(current);
    if (!check.ok) throw new ImportError(check.error);
    const host = check.url.hostname.replace(/^\[|\]$/g, "");
    if (!isIP(host)) {
      let addresses: string[];
      try {
        addresses = await withDeadline(lookup(host), signal);
      } catch (error) {
        if (error instanceof ImportError) throw error;
        throw new ImportError("We couldn't find that website. Check the address and try again.");
      }
      if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
        throw new ImportError(PRIVATE_HOST_MESSAGE);
      }
    }

    let response: Response;
    try {
      // Raced against the deadline too, so no transport can outlive it.
      response = await withDeadline(transport(check.url.toString(), {
        signal,
        headers: { accept: "text/html,application/xhtml+xml", "accept-encoding": "identity" },
      }), signal);
    } catch (error) {
      if (error instanceof ImportError) throw error;
      if ((error as Error)?.name === "TimeoutError" || (error as Error)?.name === "AbortError") {
        throw new ImportError(TIMEOUT_MESSAGE);
      }
      throw new ImportError("We couldn't load that page. Check the address and try again.");
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new ImportError("That page redirects somewhere we can't follow.");
      current = new URL(location, check.url).toString();
      continue;
    }
    if ([401, 403, 429, 503].includes(response.status)) {
      // Bot protection usually answers servers with one of these.
      await response.body?.cancel().catch(() => {});
      throw new ImportBlockedError();
    }
    if (!response.ok) {
      throw new ImportError(`That page didn't load (the website answered ${response.status}).`);
    }
    const type = response.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml\+xml/i.test(type)) {
      throw new ImportError("That address isn't a web page. If it's a PDF handbook, download it and add it below.");
    }
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > IMPORT_LIMITS.maxBytes) throw new ImportError("That page is too large to import.");
    const html = await readLimited(response, IMPORT_LIMITS.maxBytes);
    if (isVerificationPage(html)) throw new ImportBlockedError();
    return { html, finalUrl: check.url.toString() };
  }
  throw new ImportError("That page redirects too many times.");
}

const TIMEOUT_MESSAGE = "That page took too long to load. Try again, or add entries by hand.";

/** Settles with the promise, or rejects once the import's overall deadline passes. */
function withDeadline<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new ImportError(TIMEOUT_MESSAGE));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new ImportError(TIMEOUT_MESSAGE));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ImportError("That page is too large to import.");
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'",
  rdquo: '"', ldquo: '"', ndash: "–", mdash: "—", hellip: "…", eacute: "é", egrave: "è",
  agrave: "à", ccedil: "ç", copy: "©", reg: "®", trade: "™", bull: "•", middot: "·",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{1,10});/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Plain text of a small HTML fragment (a JSON-LD answer). */
function stripTags(html: string): string {
  return decodeEntities(scanPage(html).marked.replace(/[\u0001-\u0003]H?\d?/g, " ")).replace(/\s+/g, " ").trim();
}

const CATEGORY_RULES: Array<[KnowledgeCategory, RegExp]> = [
  ["pickup_times", /\b(pick ?-?up|drop ?-?off|sign[- ]?(in|out)|check[- ]?(in|out)|arriv\w*|depart\w*|bus(es)?|transportation|shuttle|what time)\b/i],
  ["rules", /\b(phones?|devices?|technology|electronics?|smartwatch\w*|rules?|behaviou?r|visit\w*|mail|letters?|care packages?|candy|cabin requests?|bunk\w*|homesick\w*)\b/i],
  ["packing_list", /\b(pack(ing)?|bring|luggage|clothing|clothes|what to wear|sleeping bag|label)\b/i],
  ["policy", /\b(refunds?|cancel\w*|payments?|fees?|cost|price|discounts?|deposits?|balance|medic\w*|nurse|doctor|allerg\w*|epipen|diet\w*|insurance|subsid\w*|bursar\w*|scholarships?|financial|policy|policies|tax receipts?)\b/i],
];

/** A best guess; the director can change it before saving. */
export function guessCategory(title: string, content = ""): KnowledgeCategory {
  for (const [category, re] of CATEGORY_RULES) if (re.test(title)) return category;
  for (const [category, re] of CATEGORY_RULES) if (re.test(content)) return category;
  return "other";
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const sentenceEnd = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return (sentenceEnd > max * 0.5 ? cut.slice(0, sentenceEnd + 1) : cut.replace(/\s+\S*$/, "")) + " …";
}

/** schema.org FAQPage markup, which many CMS FAQ plugins add. */
function extractJsonLd(blocks: string[]): Array<{ title: string; content: string }> {
  const pairs: Array<{ title: string; content: string }> = [];
  const visit = (node: unknown, depth: number): void => {
    if (depth > 20) return;
    if (Array.isArray(node)) return node.forEach((child) => visit(child, depth + 1));
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const type = obj["@type"];
    const isQuestion = type === "Question" || (Array.isArray(type) && type.includes("Question"));
    if (isQuestion && typeof obj.name === "string") {
      const answer = obj.acceptedAnswer as Record<string, unknown> | Array<Record<string, unknown>> | undefined;
      const first = Array.isArray(answer) ? answer[0] : answer;
      const text = typeof first?.text === "string" ? first.text : "";
      if (text) pairs.push({ title: stripTags(obj.name), content: stripTags(text) });
      return;
    }
    for (const value of Object.values(obj)) if (value && typeof value === "object") visit(value, depth + 1);
  };
  for (const json of blocks) {
    try {
      visit(JSON.parse(json), 0);
    } catch {
      // Malformed JSON-LD is common; fall back to the page text.
    }
  }
  return pairs;
}

const HEADING = "\u0001H";
const QUESTION = "\u0001Q";
const BOLD_END = "\u0003";

/** Opening words of a question written without a heading or label. */
const QUESTION_START =
  /^(how|what|when|where|why|who|which|whom|whose|do|does|did|is|are|was|were|can|could|will|would|should|may|might|if|any|has|have|am)\b/i;

/** Elements whose whole content is dropped: code, chrome and controls. */
const SKIPPED = new Set([
  "script", "style", "noscript", "svg", "template", "iframe", "nav", "header", "footer", "form", "aside", "select", "button",
]);
/** Elements whose content is raw text, not markup, so it ends only at the closing tag. */
const RAW_TEXT = new Set(["script", "style", "noscript", "template", "iframe"]);
const BLOCKS = new Set([
  "p", "div", "li", "ul", "ol", "dd", "dl", "section", "article", "details", "tr", "td", "th", "table",
  "tbody", "thead", "main", "blockquote", "figure", "figcaption", "hr",
]);
const TAG_NAME = /^\/?\s*([a-z][a-z0-9-]{0,30})/i;

/**
 * One left-to-right pass over the page (linear time, whatever the markup):
 * collects JSON-LD blocks, drops skipped elements, and turns the rest into
 * text with line breaks for blocks and markers for headings, question labels
 * and the end of bold text. A page is untrusted, so no regular expression
 * here scans the rest of the document more than once.
 */
function scanPage(html: string): { jsonLd: string[]; marked: string } {
  // ASCII-only case folding keeps every offset in step with the original
  // (toLowerCase turns "İ" into two code units).
  const lower = html.replace(/[A-Z]+/g, (run) => run.toLowerCase());
  const jsonLd: string[] = [];
  const out: string[] = [];
  // The next closing tag of each skipped element, cached so an unclosed
  // element is searched for once, not once per opening tag.
  const nextClose = new Map<string, number>();
  const findClose = (name: string, from: number) => {
    const cached = nextClose.get(name);
    if (cached !== undefined && (cached === -1 || cached >= from)) return cached;
    const found = lower.indexOf(`</${name}`, from);
    nextClose.set(name, found);
    return found;
  };

  let gtCache = -2;
  // Tokenize html[from, to). With emit false, only JSON-LD is collected (the
  // <head> before <main>). Both caches only move forward, so walking the
  // ranges in order keeps the whole scan linear.
  const walk = (from: number, to: number, emit: boolean) => {
    const push = (text: string) => {
      if (emit) out.push(text);
    };
    let i = from;
    while (i < to) {
      const lt = html.indexOf("<", i);
      if (lt === -1 || lt >= to) {
        push(html.slice(i, to));
        return;
      }
      if (lt > i) push(html.slice(i, lt));
      if (html.startsWith("<!--", lt)) {
        const close = html.indexOf("-->", lt + 4);
        i = close === -1 ? to : close + 3;
        continue;
      }
      if (gtCache !== -1 && gtCache <= lt) gtCache = html.indexOf(">", lt + 1);
      const gt = gtCache;
      const tag = gt === -1 || gt >= to ? null : TAG_NAME.exec(html.slice(lt + 1, Math.min(gt, lt + 40)));
      if (!tag) {
        // A "<" that doesn't start a tag is text.
        push("<");
        i = lt + 1;
        continue;
      }
      const closing = html[lt + 1] === "/";
      const name = tag[1].toLowerCase();
      const attrs = lower.slice(lt + 1, gt);
      i = gt + 1;

      if (!closing && SKIPPED.has(name) && !(name === "button" && attrs.includes("aria-expanded")) && !attrs.endsWith("/")) {
        const close = findClose(name, i);
        if (name === "script" && attrs.includes("application/ld+json") && close !== -1) jsonLd.push(html.slice(i, close));
        if (close === -1) {
          if (RAW_TEXT.has(name)) return; // an unclosed script swallows the rest
          continue; // an unclosed <nav> just loses its tag
        }
        const closeGt = html.indexOf(">", close);
        i = closeGt === -1 ? to : closeGt + 1;
        push(" ");
        continue;
      }

      if (!emit) continue;
      const heading = /^h([1-6])$/.exec(name);
      if (heading) out.push(closing ? "\n" : `\n${HEADING}${heading[1]} `);
      else if (name === "dt" || name === "summary" || name === "button") out.push(closing ? "\n" : `\n${QUESTION} `);
      else if ((name === "strong" || name === "b") && closing) out.push(BOLD_END);
      else if (name === "br" || BLOCKS.has(name)) out.push("\n");
      else out.push(" ");
    }
  };

  // Prefer <main> when the page marks its main content; JSON-LD before or
  // after it (in <head>, or at the end of <body>) is still collected.
  const mainOpen = lower.indexOf("<main");
  const mainClose = mainOpen === -1 ? -1 : lower.indexOf("</main", mainOpen);
  if (mainClose !== -1) {
    walk(0, mainOpen, false);
    walk(mainOpen, mainClose, true);
    walk(mainClose, html.length, false);
  } else {
    walk(0, html.length, true);
  }
  return { jsonLd, marked: out.join("") };
}

/** The page's readable text as lines, with headings and question labels marked. */
function pageLines(marked: string): string[] {
  return decodeEntities(marked)
    .split("\n")
    .flatMap((line) => {
      // "<p><strong>What time is pickup?</strong> Pickup is at 4.</p>"
      const inline = line.match(/^([^\u0001\u0003]{3,200}\?)\s*\u0003\s*(\S[\s\S]*)$/);
      if (inline) return [`${QUESTION} ${inline[1]}`, inline[2]];
      return [line];
    })
    .map((line) => line.replace(/\u0003/g, " ").replace(/[ \t\u00a0]+/g, " ").trim())
    .filter((line) => line.replace(/^\u0001[HQ]\d?\s*/, "").length > 0);
}

const VERIFICATION_PHRASES =
  /one moment,? please|please wait while your request is being verified|checking (if the site connection is secure|your browser)|just a moment\.\.\.|verify(ing)? you are (a )?human|are you a robot|attention required|enable javascript and cookies to continue|ddos protection by|sgcaptcha|cf-chl-|captcha-delivery/i;

/**
 * True when a fetched page is a bot-check or "please wait" page rather than
 * the camp's content: a verification phrase in the title, or on a page with
 * almost no other text.
 * (A page with no FAQ at all is handled by the "nothing found" message, which
 * also offers the paste box.)
 */
export function isVerificationPage(html: string): boolean {
  // indexOf rather than a regex, so repeated unclosed "<title" fragments
  // can't make this scan quadratic. The title is read from the first 20 KB.
  const top = html.slice(0, 20_000);
  const folded = top.replace(/[A-Z]+/g, (m) => m.toLowerCase());
  const open = folded.indexOf("<title");
  const gt = open < 0 ? -1 : folded.indexOf(">", open);
  const close = gt < 0 ? -1 : folded.indexOf("</title", gt);
  const title = close < 0 ? "" : top.slice(gt + 1, Math.min(close, gt + 301));
  if (VERIFICATION_PHRASES.test(title)) return true;
  if (!VERIFICATION_PHRASES.test(html.slice(0, 20_000))) return false;
  // A phrase in the body only counts on a near-empty page, so a real FAQ
  // with a "Just a moment..." loading label isn't mistaken for a check.
  // The same single-pass scanner the extractor uses, so hostile markup (many
  // unclosed <script> tags) can't make this slow.
  const text = pageLines(scanPage(html).marked)
    .join(" ")
    .replace(/[\u0001-\u0003]H?\d?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length < 600;
}

/** Longest text a director can paste (about 50 pages of FAQ). */
export const MAX_PASTED_CHARS = 200_000;

/**
 * A line that starts a new page in pasted text, so a director can paste
 * several pages one after another and see where each entry came from:
 * "--- page: Health and Safety ---". Dashes or equals signs, any case.
 */
const PAGE_MARKER = /^\s*(?:-{3,}|={3,})\s*page\s*:\s*(.*?)\s*(?:-{3,}|={3,})?\s*$/i;

/** Longest page name kept from a marker line. */
const MAX_PAGE_NAME_CHARS = 80;

/**
 * Pulls entries from pasted text that may hold several pages. Without a
 * "--- page: <name> ---" line it is the same as extractFaqEntriesFromText.
 * With one, each page is read on its own (so one page's style doesn't decide
 * another's) and its entries are labelled "From <name>". Text before the first
 * marker is read too, unlabelled. Pages keep the order they were pasted in;
 * the first page's wording wins a repeated title, and the total is capped as
 * for several addresses.
 */
export function extractPastedPages(raw: string): ImportedEntry[] {
  return readPastedText(raw).entries;
}

/** What reading pasted text found, and the website menu lines it left out. */
export interface PastedRead {
  entries: ImportedEntry[];
  /** Lines skipped as website menus, in the order they were pasted. */
  skippedMenuLines: string[];
}

/**
 * Reads pasted text that may hold several pages (see extractPastedPages) and,
 * unless keepMenuLines is set, first drops each page's website menu lines
 * (stripMenuLines), so a copied page's navigation doesn't become entries.
 */
export function readPastedText(raw: string, options: { keepMenuLines?: boolean } = {}): PastedRead {
  const lines = raw.slice(0, MAX_PASTED_CHARS).replace(/\r\n?/g, "\n").split("\n");
  const pages: Array<{ name?: string; lines: string[] }> = [{ lines: [] }];
  for (const line of lines) {
    const marker = line.match(PAGE_MARKER);
    if (marker) {
      const name = marker[1].replace(/\s+/g, " ").trim().slice(0, MAX_PAGE_NAME_CHARS);
      pages.push({ name: name || `Page ${pages.length}`, lines: [] });
    } else {
      pages[pages.length - 1].lines.push(line);
    }
  }
  const skippedMenuLines: string[] = [];
  const entries = mergeEntries(
    pages.map((page) => {
      let text = page.lines.join("\n");
      if (!options.keepMenuLines) {
        const stripped = stripMenuLines(page.lines);
        skippedMenuLines.push(...stripped.skipped);
        text = stripped.kept.join("\n");
      }
      return extractFaqEntriesFromText(text).map((entry) =>
        page.name ? { ...entry, source: page.name } : entry
      );
    })
  );
  return { entries, skippedMenuLines };
}

/** A pasted line as the parser sees it: spaces squeezed, bullets removed. */
function cleanPastedLine(line: string): string {
  return line.replace(/[ \t\u00a0]+/g, " ").replace(/^[\s\-\u2022*\u25b8\u25ba+]+/, "").trim();
}

/**
 * Website navigation that is never an answer on its own (Research 25 Dec):
 * matched as a whole line, any case.
 */
const MENU_STOPLIST = new Set(
  [
    "skip to content",
    "skip to main content",
    "menu",
    "main menu",
    "open menu",
    "close menu",
    "toggle navigation",
    "home",
    "contact",
    "contact us",
    "donate",
    "register",
    "close",
    "search",
  ]
);

/** Image file names longer than this are left alone. */
const MAX_FILE_NAME_CHARS = 80;

/**
 * Lines that are never content, whatever follows them (Research 26 Dec): a
 * "Back to Top" link between FAQ questions (Medeba repeats it 4 times), a
 * link callout ending "(opens in a new tab)" (Mini-Yo-We's medication PDF),
 * image placeholders ("Photo", "image 3", "Placeholder", "cabin.jpg"), and
 * a photo row whose alt texts paste glued on one line (isGluedRepeat).
 */
const isAlwaysSkipped = (line: string) =>
  /^(back to( the)? top|return to top|scroll to top|top)$/i.test(line.replace(/[\s\u2191^\u25b2\u2b06»›>|]+$/u, "")) ||
  /\((opens|open) in (a )?new (tab|window)\)$/i.test(line) ||
  /^(image|photo|picture|photograph|img|gallery image|placeholder)( \d+)?$/i.test(line) ||
  (line.length < MAX_FILE_NAME_CHARS && /^[\w.-]+\.(jpe?g|png|gif|webp|svg|avif)$/i.test(line)) ||
  isGluedRepeat(line);

/** A glued photo row repeats a phrase of this many characters at most... */
const MAX_ALT_TEXT_CHARS = 60;
/** ...at least this many, so "Bye Bye" or "Ha ha" stays... */
const MIN_ALT_TEXT_CHARS = 5;
/** ...and is this long at most, which keeps the backreference check cheap. */
const MAX_GLUED_ROW_CHARS = 600;

/**
 * Images side by side in one line copy as their alt texts with nothing
 * between (Research 27 Dec, Chromium): "Campers at the waterfrontCampers at
 * the waterfront", "ImageImageImageImage". A line that is one short phrase
 * repeated, exactly and in the same case, with nothing between, is that,
 * never an answer. With spaces between, it takes 3 copies, so a place name
 * like "Walla Walla" stays. A phrase ending in sentence punctuation is left
 * alone ("Go! Go! Go!").
 */
function isGluedRepeat(line: string): boolean {
  if (line.length > MAX_GLUED_ROW_CHARS) return false;
  const phrase = `(.{${MIN_ALT_TEXT_CHARS},${MAX_ALT_TEXT_CHARS}}?)`;
  const match =
    new RegExp(`^${phrase}\\1+$`, "su").exec(line) ?? new RegExp(`^${phrase}(?:\\s+\\1){2,}$`, "su").exec(line);
  return match !== null && !/[.?!:;,]["')\]]*$/.test(match[1].trim());
}

/** Menu items are shorter than this. */
const MAX_MENU_LINE_CHARS = 30;

/** A run of at least this many menu-like lines at a page's edge is a menu. */
const MIN_MENU_RUN = 3;

const isStoplisted = (line: string) =>
  isAlwaysSkipped(line) || MENU_STOPLIST.has(line.toLowerCase().replace(/[\s»›>|]+$/, ""));

/** Short, and no sentence punctuation: "Kids", "Summer Camps", "Men's Retreat". */
const isMenuLike = (line: string) =>
  isStoplisted(line) ||
  (line.length < MAX_MENU_LINE_CHARS && !/[.?!:;,]["')\]]*$/.test(line) && !/[.?!]\s/.test(line));

/** Link lines in a block after the last answer are at most this long. */
const MAX_LINK_LINE_CHARS = 60;

/**
 * A link line in a block after the last answer: like a menu item, but link
 * text there runs longer ("Summer Camp Registration Portal", Research 26 Dec).
 */
const isLinkLike = (line: string) =>
  isMenuLike(line) ||
  (line.length <= MAX_LINK_LINE_CHARS &&
    line.split(" ").length <= 8 &&
    !/[.?!:;,]["')\]]*$/.test(line) &&
    !/[.?!]\s/.test(line));

/** A footer line: copyright or policy links, which close a page's menu. */
const isFooterLine = (line: string) => /©|\bcopyright\b|all rights reserved|privacy policy/i.test(line);

/** A full sentence, as an answer starts: long, or ending in . ? or !. */
const isSentence = (line: string) => line.length >= 40 || /[.?!]["')\]]*$/.test(line);

/**
 * Drops a copied web page's menu lines before parsing (Research 25 Dec: camp
 * pages pasted as text start with up to 30 lines like "Kids", "Donate",
 * "Beds"). Three rules, all conservative, because a director reviews every
 * entry and can paste again with menu lines kept:
 *
 * 1. A run of 3 or more menu-like lines at the start of the page is skipped,
 *    except its last line when a sentence follows it, since that line may be
 *    the first heading ("Sibling Discount" or "Menu" before its paragraph).
 * 2. In a run of 3 or more menu-like or footer lines at the end of the page,
 *    lines from the first stoplist or footer line ("Privacy Policy",
 *    "Contact", "©") on are skipped, so a packing list closing the last
 *    answer ("Sleeping bag", "Pillow", "Flashlight") stays.
 *    The short lines before that footer are skipped too when they don't
 *    belong to a list: the line before them doesn't introduce one (end in
 *    ":" or "?"). That catches link blocks after the last answer, like
 *    "For Parents" / "Summer Camp Registration Portal" (Research 26 Dec).
 * 3. A stoplist line anywhere ("Menu", "Contact") is skipped, unless a
 *    sentence follows it, when it is a heading ("Menu" before the meals).
 * 4. Some lines are skipped anywhere, whatever follows (isAlwaysSkipped):
 *    "Back to Top", "(opens in a new tab)" callouts, image placeholders, and
 *    a photo row's alt texts glued on one line. So is a row of 3 or more
 *    identical short lines (a photo row's alt text, one image per line).
 */
export function stripMenuLines(rawLines: string[]): { kept: string[]; skipped: string[] } {
  const lines = rawLines.map(cleanPastedLine).filter(Boolean);
  const skip = new Array<boolean>(lines.length).fill(false);

  let lead = 0;
  while (lead < lines.length && isMenuLike(lines[lead])) lead++;
  if (lead >= MIN_MENU_RUN && lead < lines.length) {
    // The run's last line is kept when a sentence follows it: it may be the
    // first heading, even a stoplist word like "Menu" (Codex, PR #48).
    const keepLast = isSentence(lines[lead]);
    for (let i = 0; i < (keepLast ? lead - 1 : lead); i++) skip[i] = true;
  }

  let tail = lines.length;
  while (tail > lead && (isLinkLike(lines[tail - 1]) || isFooterLine(lines[tail - 1]))) tail--;
  if (lines.length - tail >= MIN_MENU_RUN) {
    // Skip from the first stoplist or footer line on, so short answer lines
    // just before the footer stay with their answer.
    let cut = lines.findIndex((l, i) => i >= tail && (isStoplisted(l) || isFooterLine(l)));
    // Short lines before the footer (or the page end) that no list intro
    // leads into are a link block, not the end of the last answer
    // (Research 26 Dec, Kawartha).
    const blockEnd = cut === -1 ? lines.length : cut;
    const introducesList = /[:?]["')\]]*$/.test(lines[tail - 1] ?? "");
    if (blockEnd - tail >= MIN_MENU_RUN && tail > lead && !introducesList) cut = tail;
    if (cut !== -1) for (let i = cut; i < lines.length; i++) skip[i] = true;
  }

  // A row of identical short lines: repeated image alt text, never an answer.
  for (let i = 0; i < lines.length; ) {
    let j = i;
    while (j < lines.length && lines[j] === lines[i]) j++;
    if (j - i >= MIN_MENU_RUN && isMenuLike(lines[i])) for (let k = i; k < j; k++) skip[k] = true;
    i = j;
  }

  lines.forEach((line, i) => {
    if (isAlwaysSkipped(line)) skip[i] = true;
    else if (isStoplisted(line) && !(lines[i + 1] && isSentence(lines[i + 1]) && !isStoplisted(lines[i + 1]))) skip[i] = true;
  });

  return {
    kept: lines.filter((_, i) => !skip[i]),
    skipped: lines.filter((_, i) => skip[i]),
  };
}

/**
 * Pulls question-and-answer pairs from FAQ text a director copied from their
 * own website. Two layouts are recognised:
 *
 * - Question style: a line ending in "?" starts a question; the lines after
 *   it are the answer.
 * - Heading style (issue #41): a short title-like line ("Sibling Discount",
 *   "Health Care") followed by a longer paragraph starts a section.
 *
 * The layout is chosen by which kind of title the text has more of, not by
 * whether any "?" appears, so a heading-style page with a question or two
 * inside its answers still splits on its headings. When the two are close,
 * both kinds of line start entries.
 */
export function extractFaqEntriesFromText(raw: string): ImportedEntry[] {
  const lines = raw
    .slice(0, MAX_PASTED_CHARS)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(cleanPastedLine)
    .filter(Boolean);

  const collect = (isTitle: (line: string, next?: string) => boolean) => {
    const items: Array<{ title: string; content: string[] }> = [];
    let open: { title: string; content: string[] } | null = null;
    lines.forEach((line, i) => {
      if (isTitle(line, lines[i + 1])) {
        open = { title: line, content: [] };
        items.push(open);
      } else if (open) {
        open.content.push(line);
      }
    });
    return items.map((item) => ({ title: item.title, content: item.content.join("\n").trim() }));
  };

  const isQuestion = (line: string) => /\?["')\]]*$/.test(line) && line.length <= 200;
  // A heading: short, no closing punctuation, not a question, and followed by
  // a longer line.
  const isHeading = (line: string, next?: string) =>
    !isQuestion(line) &&
    line.length <= 60 &&
    !/[.,;:!]$/.test(line) &&
    line.split(" ").length <= 8 &&
    (next?.length ?? 0) > line.length;

  const questions = collect(isQuestion).filter((p) => p.content.length > 0);
  const headings = collect(isHeading).filter((p) => p.content.length >= 20);

  let pairs: Array<{ title: string; content: string }>;
  if (questions.length >= 3 && questions.length >= headings.length) {
    pairs = questions;
  } else if (headings.length >= 3 && headings.length > questions.length * 2) {
    // Mostly headings: a question line is part of the answer it sits in.
    pairs = headings;
  } else {
    // Few of either, or a real mix: both kinds of line start entries.
    const mixed = collect((line, next) => isQuestion(line) || isHeading(line, next)).filter(
      (p) => p.content.length >= 20
    );
    pairs = mixed.length > questions.length ? mixed : questions;
  }
  return finishEntries(pairs);
}

/** Cleans, clips, de-duplicates and categorises extracted pairs. */
function finishEntries(pairs: Array<{ title: string; content: string }>): ImportedEntry[] {
  const seen = new Set<string>();
  const entries: ImportedEntry[] = [];
  for (const pair of pairs) {
    const title = clip(pair.title.replace(/^(q|question)\s*[:.)-]\s*/i, ""), IMPORT_LIMITS.maxTitleChars);
    const content = clip(pair.content.replace(/^(a|answer)\s*[:.)-]\s*/i, ""), IMPORT_LIMITS.maxContentChars);
    const key = title.toLowerCase();
    if (!title || !content || seen.has(key)) continue;
    seen.add(key);
    entries.push({ title, content, category: guessCategory(title, content) });
    if (entries.length >= IMPORT_LIMITS.maxEntries) break;
  }
  return entries;
}

/**
 * Pulls question-and-answer pairs from a FAQ page. Uses schema.org FAQPage
 * markup when present; otherwise questions are headings, <dt>/<summary>
 * labels, bold lead-ins or short lines ending in "?", and the answer is the
 * text up to the next question or heading. When a page has fewer than three
 * questions, its headed sections are offered instead (an info page laid out
 * as "Pickup" / "What to bring" rather than as questions).
 */
export function extractFaqEntries(html: string): ImportedEntry[] {
  const page = scanPage(html);
  let pairs = extractJsonLd(page.jsonLd);

  if (pairs.length < 3) {
    const questions: Array<{ title: string; content: string[] }> = [];
    const sections: Array<{ title: string; level: number; content: string[] }> = [];
    let open: { content: string[] } | null = null;

    for (const raw of pageLines(page.marked)) {
      const heading = raw.match(/^\u0001H([1-6])\s*(.*)$/);
      const label = raw.match(/^\u0001Q\s*(.*)$/);
      const text = (heading?.[2] ?? label?.[1] ?? raw).trim();
      const looksLikeQuestion = text.endsWith("?") && text.length <= 200 && QUESTION_START.test(text);

      if ((heading && text.endsWith("?")) || label || (!heading && looksLikeQuestion)) {
        const q = { title: text, content: [] as string[] };
        questions.push(q);
        open = q;
      } else if (heading) {
        const s = { title: text, level: Number(heading[1]), content: [] as string[] };
        sections.push(s);
        open = Number(heading[1]) >= 2 ? s : null;
      } else if (open) {
        open.content.push(text);
      }
    }

    const asPairs = (items: Array<{ title: string; content: string[] }>) =>
      items
        .map((item) => ({ title: item.title, content: item.content.join("\n").trim() }))
        .filter((p) => p.content.length > 0);

    const fromQuestions = asPairs(questions);
    pairs = fromQuestions.length >= Math.max(3, pairs.length)
      ? fromQuestions
      : pairs.length > 0
        ? pairs
        : [...fromQuestions, ...asPairs(sections.filter((s) => s.level >= 2 && s.level <= 4)).filter((p) => p.content.length >= 40)];
  }

  return finishEntries(pairs);
}

// ---------------------------------------------------------------------------
// Several addresses (issue #36)
// ---------------------------------------------------------------------------

/**
 * Splits the address box into addresses: one per line (spaces, or a comma
 * followed by a space, work too). Exact repeats are dropped; case is kept, because paths and queries can
 * be case-sensitive ("/FAQ" and "/faq" may be different pages).
 */
export function splitUrls(raw: string): string[] {
  // Split on whitespace only: a comma can be part of an address
  // ("faq?topics=health,fees"). A comma or semicolon left at the end of a part
  // ("camp.example/health, camp.example/faq") is a list separator and dropped.
  return [
    ...new Set(
      raw
        .split(/\s+/)
        .map((part) => part.replace(/[,;]+$/, "").trim())
        .filter(Boolean)
    ),
  ];
}

/**
 * Joins entries from several pages in the order the director listed them:
 * the first page's wording wins when two pages answer the same question, and
 * the total is capped.
 */
export function mergeEntries(lists: ImportedEntry[][]): ImportedEntry[] {
  const seen = new Set<string>();
  const merged: ImportedEntry[] = [];
  for (const list of lists) {
    for (const entry of list) {
      const key = entry.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(entry);
      if (merged.length >= IMPORT_LIMITS.maxTotalEntries) return merged;
    }
  }
  return merged;
}

export interface PageFailure {
  url: string;
  error: string;
  blocked: boolean;
}

const OVERALL_TIMEOUT_MESSAGE = "Not read: the import ran out of time. Try this address on its own.";
const NO_ENTRIES_MESSAGE = "No questions and answers found on this page.";

/**
 * Reads several pages, a few at a time, within one overall deadline. Each page
 * gets the time that's left (at most its usual limit), so one slow page can't
 * stall the rest, and a page that fails doesn't stop the others. `readPage`
 * returns a page's HTML; it is fetchFaqPage in production and a sample page in
 * demo mode.
 */
export async function importFromUrls(
  urls: string[],
  readPage: (url: string, timeoutMs: number) => Promise<string>,
  options: { overallTimeoutMs?: number; concurrency?: number; now?: () => number } = {}
): Promise<{ entries: ImportedEntry[]; failures: PageFailure[] }> {
  const now = options.now ?? Date.now;
  const deadline = now() + (options.overallTimeoutMs ?? IMPORT_LIMITS.overallTimeoutMs);
  const results: Array<ImportedEntry[] | PageFailure> = new Array(urls.length);
  let next = 0;

  const worker = async () => {
    while (next < urls.length) {
      const index = next++;
      const url = urls[index];
      const left = deadline - now();
      if (left <= 250) {
        results[index] = { url, error: OVERALL_TIMEOUT_MESSAGE, blocked: false };
        continue;
      }
      try {
        const html = await readPage(url, Math.min(IMPORT_LIMITS.timeoutMs, left));
        const entries = extractFaqEntries(html).map((entry) => ({ ...entry, source: url }));
        results[index] = entries.length > 0 ? entries : { url, error: NO_ENTRIES_MESSAGE, blocked: false };
      } catch (error) {
        results[index] = {
          url,
          error: error instanceof ImportError ? error.message : "We couldn't load that page.",
          blocked: error instanceof ImportBlockedError,
        };
      }
    }
  };
  const workers = Math.max(1, Math.min(options.concurrency ?? IMPORT_LIMITS.concurrency, urls.length));
  await Promise.all(Array.from({ length: workers }, worker));

  const failures = results.filter((r): r is PageFailure => !Array.isArray(r));
  const entries = mergeEntries(results.filter((r): r is ImportedEntry[] => Array.isArray(r)));
  return { entries, failures };
}

/**
 * How many reviewed entries the save step reads back from the form. It must
 * allow everything a multi-page preview can show (Codex review on #38).
 */
export function reviewedCount(raw: string): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? Math.min(n, IMPORT_LIMITS.maxTotalEntries) : 0;
}
