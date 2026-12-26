// Pure: turn an order email into safe text for the AI, and compare what it finds with the closet. Plain Node can test it.
import { guessCategory } from "../closet/guess.ts";
import { cleanLink } from "../retail/link.ts";

export type Found = { name: string; brand: string | null; color: string | null; size: string | null; price: number | null; quantity: number; url: string | null };
export type Owned = { name: string | null; brand: string | null; colors: Array<{ name: string }> | null; source_page_url: string | null };

type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };

/** The message's HTML body, or its plain text when there is none. */
export function bodyOf(payload: Part | undefined): string {
  const find = (p: Part | undefined, type: string): string => {
    if (!p) return "";
    if (p.mimeType === type && p.body?.data) return Buffer.from(p.body.data, "base64url").toString("utf8");
    for (const c of p.parts ?? []) {
      const hit = find(c, type);
      if (hit) return hit;
    }
    return "";
  };
  return find(payload, "text/html") || find(payload, "text/plain");
}

/** The store's own product page inside a link, including one wrapped by an email click tracker. Never opens the link. */
export function productLink(href: string): string | null {
  let s = href.replace(/&amp;/g, "&");
  for (let i = 0; i < 3; i++) {
    const m = s.match(/https?:\/\/[\w.-]+\/(?:[\w-]+\/)*products?\/[\w%.-]+/gi)?.at(-1);
    if (m) return cleanLink(m);
    try {
      const next = decodeURIComponent(s);
      if (next === s) break;
      s = next;
    } catch {
      break;
    }
  }
  return null;
}

const PRICE = /[$£€]\s?\d/;
const RECOMMENDED = /you (?:might|may) also (?:like|love)|recommended for you|complete the look|add to (?:cart|bag)|people also bought/i;
const CUSTOMER = /customer information|(?:shipping|billing|delivery) (?:address|information|details)|(?:ship(?:ping|ped)?|deliver(?:ing)?|billing|bill) ?to\b|shipping: ?$|billing: ?$/im;

/**
 * The email as short text with everything personal removed: links become [L1], and addresses, emails, phone
 * and card numbers are dropped. `links` maps each marker to the store's product page.
 */
export function orderText(raw: string): { text: string; links: string[] } {
  const links: string[] = [];
  const mark = (href: string) => {
    const url = productLink(href);
    if (!url) return " ";
    if (!links.includes(url)) links.push(url);
    return ` [L${links.indexOf(url) + 1}] `;
  };
  let t = raw
    .replace(/<!--[\s\S]*?-->/g, "") // Outlook-only copies of buttons and text live in comments.
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>/gi, (_, href: string) => mark(href))
    .replace(/<br\s*\/?>|<\/(?:p|div|tr|li|h\d|table)>/gi, "\n")
    .replace(/<\/td>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/https?:\/\/[^\s<>"')\]]+/gi, (u) => mark(u))
    .replace(/&nbsp;|&#160;|[\u200b-\u200f\u034f\ufeff]/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&rsquo;/gi, "'")
    .replace(/&reg;|&trade;/gi, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n[ \n]*/g, "\n")
    .trim();
  // Everything after the recommendations is not part of the order.
  let rec = t.search(RECOMMENDED);
  // An "Add to cart" button comes after its advert, so cut from where that product's own link first showed.
  const button = rec > 0 && t.slice(0, rec).match(/\[L\d+\]\s*$/);
  if (button) {
    const advert = t.lastIndexOf(button[0].trim(), button.index! - 1);
    rec = advert >= 0 ? advert : button.index!;
  }
  if (rec > 0 && PRICE.test(t.slice(0, rec))) t = t.slice(0, rec);
  // The address block: cut from it when the items came first, otherwise drop the lines it takes up.
  for (let i = 0; i < 6; i++) {
    const at = t.search(CUSTOMER);
    if (at < 0) break;
    if (PRICE.test(t.slice(0, at))) {
      t = t.slice(0, at);
      break;
    }
    t = t.slice(0, at) + t.slice(at).split("\n").slice(7).join("\n");
  }
  t = t
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, " ")
    // Phone and card numbers go; an order number that looks like one stays, so repeat emails can be matched.
    .replace(/(\border(?: number| no\.?| id)?[\s:#]*)?\+?\d[\d ().-]{8,}\d/gi, (all, order?: string) => (order ? all : " "))
    .replace(/^(?:hi|hello|hey|dear|thanks|thank you)\b.*$/gim, (line) => line.match(/\border[\s:#]*[\w-]*\d[\w-]*/i)?.[0] ?? " ")
    .replace(/(?:ending (?:in|with)|\*{2,}|•{2,})\s*\d{2,4}/gi, " ");
  return { text: t.slice(0, 6000), links };
}

/** Worth an AI call: mentions an order, a price and some kind of clothing. */
export const looksLikeClothingOrder = (subject: string, text: string) => /order|purchase|receipt/i.test(`${subject}\n${text}`) && PRICE.test(text) && text.split("\n").some((l) => guessCategory(l) !== null);

/** Gmail says "slow down" with a 429, or a 403 that names a rate limit. Any other 403 is a real refusal. */
export const tooFast = (status: number, reason: unknown) => status === 429 || (status === 403 && /rateLimitExceeded$/i.test(String(reason)));

const ADD_ON = /\b(?:protection|insurance|gift card|e-?gift|gift wrap|shipping|donation|warranty|free returns?|boost)\b/i;
export const isAddOn = (name: string) => ADD_ON.test(name);

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().normalize("NFKD").replace(/t-?shirts?\b/g, "tee").replace(/crew ?neck/g, "crew").replace(/[^a-z0-9]+/g, " ").trim();
const FILLER = new Set(["the", "fit", "classic", "signature", "relaxed", "slim", "regular", "mens", "womens", "men", "women", "s", "bundle", "pack", "of", "2", "3", "4", "5", "6"]);
const tokens = (name: string, drop: string) => new Set(norm(name).split(" ").filter((w) => w && !FILLER.has(w) && !norm(drop).split(" ").includes(w)));
const partsOf = (u: string | null) => {
  try {
    const { hostname, pathname } = new URL(u!);
    return { host: hostname.replace(/[^a-z0-9]/g, ""), page: pathname.replace(/\/$/, "").split("/").at(-1)! };
  } catch {
    return null;
  }
};

/** Same brand (or the store it came from), colour and style as something already in the closet. */
export function alreadyOwned(f: Pick<Found, "name" | "brand" | "color" | "url">, closet: Owned[], store = ""): boolean {
  const brand = norm(f.brand).replace(/ /g, "");
  const labels = [brand, norm(store).replace(/ /g, "")].filter((x) => x);
  const link = partsOf(f.url);
  return closet.some((c) => {
    const cb = norm(c.brand).replace(/ /g, "");
    const page = partsOf(c.source_page_url);
    // Same product page at the closet brand's own shop, even when the email names a product line as the brand.
    if (link?.page && cb && link.host.includes(cb) && link.page === page?.page) return true;
    // The closet may use a short brand (TS36) while its shop address spells it out.
    const same = !!cb && labels.some((x) => x.includes(cb) || cb.includes(x) || (x.length > 3 && !!page?.host.includes(x)));
    if (!same && brand) return false;
    if (same && link?.page && link.page === page?.page) return true;
    const color = norm(f.color) || norm(f.name); // Some names carry the colour: "Black Outs".
    const theirs = (c.colors ?? []).map((x) => norm(x.name));
    if (!color || !theirs.some((x) => x && (x === color || ` ${color} `.includes(` ${x} `) || ` ${x} `.includes(` ${color} `)))) return false;
    const drop = `${f.brand ?? ""} ${f.color ?? ""} ${c.brand ?? ""}`;
    const a = tokens(f.name, drop);
    const b = tokens(c.name ?? "", drop);
    // No brand to go on: only a distinctive name that matches word for word counts.
    if (!same) return a.size > 2 && a.size === b.size && [...a].every((w) => b.has(w));
    const [small, big] = a.size <= b.size ? [a, b] : [b, a];
    return small.size > 0 && [...small].every((w) => big.has(w)) && (small.size > 1 || big.size === 1);
  });
}

/** One entry per order, style, colour and size, however many emails the store sends about it. No brand: it isn't read the same way every time. */
export const dedupeKey = (order: string | null, f: Pick<Found, "name" | "color" | "size">, day: string) =>
  [norm(order).replace(/ /g, "") || day, norm(f.name), norm(f.color), norm(f.size)].join("|").slice(0, 400);
