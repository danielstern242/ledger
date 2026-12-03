// ─── Expense engine ───────────────────────────────────────────────────────────
// Categorization, merchant cleanup and transaction typing, ported from the Money
// Quest dashboard so existing data categorizes exactly as before.
//
// Stored transaction shape (data/expenses/transactions.json):
//   { id, date: "YYYY-MM-DD", month?: "YYYY-MM" (shown in another month),
//     description, amount (negative = money out), source: "checking"|"credit"|"savings",
//     account?, category, locked?: true (set by you, rules don't change it),
//     needsReview?: true, notes?, splits?: [{ category, amount }] }
// Type (expense / income / investment / reimbursement) is derived, never stored.

// Category order matters: the first eight get the fixed chart colors.
export const CATEGORIES = [
  "Rent", "Groceries", "Dining", "Transport", "Shopping", "Subscriptions", "Entertainment", "Health",
  "Travel", "Utilities", "Insurance", "Fitness", "Personal Care", "Cash/ATM", "Peer Payments", "Other",
  "Investments", "Income", "Reimbursement",
];
// Categories that count as spending
export const SPEND_CATEGORIES = CATEGORIES.filter((c) => !["Investments", "Income", "Reimbursement"].includes(c));
// Colors follow your own spending: your eight biggest categories (all time) get the
// eight chart colors, the rest share a neutral. Set once per data change, so a
// category keeps its color in every view.
let ranking = null;
export const setCategoryRanking = (list) => { ranking = list; };
export const categoryColor = (c) => {
  if (c === "Investments") return "var(--accent)";
  if (c === "Income") return "var(--up)";
  const i = (ranking || CATEGORIES).indexOf(c);
  return i >= 0 && i < 8 ? `var(--cat-${i + 1})` : "var(--cat-other)";
};

export const RULES = [
  { cat:'TRANSFER', p:['ONLINE BANKING PAYMENT TO CRD','MOBILE BANKING PAYMENT TO CRD','PAYMENT FROM CHK','PAYMENT FROM SAV','ONLINE PAYMENT FROM CHK','ONLINE PAYMENT FROM SAV','ONLINE BANKING TRANSFER FROM CHK','ONLINE BANKING TRANSFER FROM SAV','ONLINE BANKING TRANSFER TO CHK','ONLINE BANKING TRANSFER TO SAV','BANKCARD PAYMENT','CREDIT CARD PAYMENT','CREDIT CARD BILL PAYMENT','BANK OF AMERICA PAYMENT','AUTOPAY PAYMENT','ONLINE BILL PAYMENT','BANK DEBIT CARD PAYMENT'] },
  { cat:'Income', p:['DES:PAYROLL','PAYROLL','DIRECT DEP','DIR DEP','BKOFAMERICA MOBILE','PREFERRED REWARDS-ATM OPER REBATE'] },
  // Venmo cash-out: money friends sent you, mostly paying you back, so it offsets spending
  { cat:'Reimbursement', p:['VENMO DES:CASHOUT'] },
  { cat:'Fitness', p:['EQUINOX','VOLO*','VOLOSPORTS','SPORTS BASEMENT','BIG 5 SPORTING','BEAR VALLEY','BEAR VALLEY - RETAIL'] },
  // Hair, brows, nails, waxing, beauty products
  { cat:'Personal Care', p:['SPORT CLIPS','SUPERCUTS','GREAT CLIPS','BARBER','SALON','EYEBROW','BROW BEAUTY','BROW BAR','WAXING','WAX CENTER','EUROPEAN WAX','NAIL SPA','NAILS','ULTA BEAUTY','SEPHORA','DRYBAR'] },
  { cat:'Groceries', p:["TRADER JOE","NICK'S SUPER MARKET","NICK S SUPER MARKET","WHOLE FOODS","WHOLEFDS","SAFEWAY","SPROUTS","GROCERY","SUPERMARKET","SMART & FINAL","COSTCO WHSE","LUCKY STORES","POLK STREET MARKET","UNION STREET PRODUCE","FALLETTI FOODS","SIERRA HILLS MARKET","EDDYS MARKET","LUKE'S LOCAL","COIT LIQUORS","7-ELEVEN"] },
  { cat:'Dining', p:['DD *DOORDASH','DOORDASH','UBER EATS','UBEREATS','GRUBHUB','SHAKE SHACK','MCDONALD','CHIPOTLE','STARBUCKS','SAN TUNG','CRUMBS','CILANTRO SF','KATSUYA','KINGBOB','BIRD HAYES','YO TAMBIEN','CAFFE CAPRICCIO','ARMK ','TST* ','IN-N-OUT','IN-N-OUTFISHERMAN','IT\'SUGAR','PRIMOS PIZZERIA','ZUNI CAFE','LEOS TACOS','POKE ORIGIN','ALIMENTO','ALAMO DRAFTHOUSE','DANNY COYLE','BUS STOP','LSU SWEETIES','NORTH BEACH CANTINA','FIDDLE FIG','FIOR DITALIA','PAULAS CAFE','GIOVANNI ITALIAN','MARA\'S ITALIAN','BOARDROOM','FLYWHEEL COFFEE','TRAD\'R SAM','PROTOCOL SF','DISPATCHING IT','RESTAURANT','TAQUERIA','CANTINA','RAMEN','SUSHI','PIZZA','COFFEE','CAFFE','CAFE ','KITCHEN','GRILL','DINER','BRUNCH','EATERY','BAKERY','BURGER','TACOS','STEAKHOUSE','BREWERY','TAVERN','BOBA','PUB '] },
  { cat:'Travel', p:['DELTA AIR','UNITED AIRLINES','UNITED 0','AMERICAN AIR','ALASKA AIR','SOUTHWEST AIR','JETBLUE','FRONTIER AI','SPIRIT AIRL','HAWAIIAN AIR','AIR CANADA','BRITISH AIRWAYS','LUFTHANSA','AIR FRANCE','RYANAIR','EASYJET','AIRBNB','VRBO','MARRIOTT','HILTON','HYATT','IHG','HOLIDAY INN','EXPEDIA','BOOKING.COM','HOTELS.COM','HOTEL ','PRICELINE','KAYAK','HERTZ','AVIS ','ENTERPRISE RENT','BUDGET RENT','NATIONAL CAR','TSA PRECHECK','GLOBAL ENTRY','FOREIGN TRANSACTION FEE'] },
  { cat:'Transport', p:['76 - ','COSTCO GAS',' GAS INC','FAST N ESY','VALERO','MOBIL ','SHELL ','LYFT *','PAYPAL *UBER','CLIPPER TRANSIT','SFMTA','TCB*MTA','SF MTA','ARCO#','ARCO #','SHELL OIL','CHEVRON','EXXON','BART ','CALTRAIN','PARKING','METER','LAZ PARKING','METROPOLIS PARKING','76 - FISHERMANS','COLE HARDWARE'] },
  { cat:'Entertainment', p:['PLAYSTATION','XBOX','MICROSOFT*REALMS','STEAM ','NETFLIX','SPOTIFY','HULU','DISNEY+','PRIME VIDEO','ORACLE PARK','TICKETMASTER','STUBHUB','AMC ','FANDANGO','GAMING','TWITCH','SF BALLET','CHASE CENTER','FS *SUPERCELLSTORE','NINTENDO'] },
  { cat:'Subscriptions', p:['APPLE.COM/BILL','CLAUDE.AI','ANTHROPIC','AMAZON PRIME','MICROSOFT*','GOOGLE ONE','DROPBOX','ADOBE','NOTION','SLACK ','OPENAI','CHATGPT','SHOTGUN*'] },
  { cat:'Shopping', p:['AMAZON','AMZN.COM','WALMART','TARGET','BEST BUY','PAYRANGE','EBAY','ETSY','HOMEDEPOT','HOME DEPOT','RUGS.COM','DOLCEVITA','MARINE LAYER','LISA SAYS GAH','NIKE','FLAX ART','ABLE SCREENING'] },
  { cat:'Health', p:['WALGREENS','CVS ','PHARMACY','MEDICAL','DOCTOR','DENTAL','CLINIC','HOSPITAL','OPTOMETRY','VISION'] },
  { cat:'Utilities', p:['PG&E','PG&E/EZ-PAY','COMCAST','XFINITY','CABLE SVCS','AT&T','VERIZON','SPECTRUM','WATER DEPT','GARBAGE'] },
  { cat:'Insurance', p:['GEICO','ALLSTATE','STATE FARM','PROGRESSIVE','INSURANCE'] },
  { cat:'Investments', p:['ONLINE BANKING TRANSFER TO BRK','ONLINE BANKING TRANSFER FROM BRK','AMERICAN FUNDS','DES:INVESTMENT','FIDELITY','VANGUARD','SCHWAB','CHARLES SCHWAB','TD AMERITRADE','AMERITRADE','ETRADE','E*TRADE','BETTERMENT','WEALTHFRONT','ACORNS','STASH ','M1 FINANCE','WEBULL','ROBINHOOD','COINBASE','KRAKEN','GEMINI ','BINANCE','BROKERAGE','INVESTMENT TRANSFER','GOLDMAN SACHS BA'] },
  { cat:'Cash/ATM', p:['WITHDRWL','NW40659','PAI ATM'] },
  { cat:'Peer Payments', p:['VENMO *','ZELLE PAYMENT TO','CASHAPP'] },
];

// Money Quest called this category "Rent Reimbursement"; Ledger generalizes it.
export const LEGACY_CATEGORY = { "Rent Reimbursement": "Reimbursement", Transfer: null };

export const normDesc = (desc) => (desc || "").trim().toUpperCase().replace(/\s+/g, " ");

const US_STATES = new Set(['AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC']);
// Multi-word city helpers: after dropping the city's last word, keep dropping while the
// trailing token is a common city first-word, or the word we just dropped is a common
// city second-word (CITY/PARK/VALLEY…).
const CITY_PREFIX = new Set(['SAN','LOS','NEW','EL','LA','SANTA','SOUTH','NORTH','EAST','WEST','FORT','SAINT','ST','MOUNT','LAKE','DALY','REDWOOD','MENLO','BEAR','WALNUT']);
const CITY_SUFFIX = new Set(['CITY','PARK','BEACH','VALLEY','HILLS','HEIGHTS','CREEK','RANCH','GROVE','SPRINGS']);
// High-variance brands whose descriptions differ per order/ride — collapse to one merchant.
// Checked in order; more specific entries first (UBER EATS before PAYPAL *UBER).
const BRAND_COLLAPSE = [
  ['UBER EATS','UBER EATS'],['UBEREATS','UBER EATS'],['DOORDASH','DOORDASH'],['GRUBHUB','GRUBHUB'],
  ['PAYPAL *UBER','UBER'],['LYFT','LYFT'],['VENMO','VENMO'],
  ['AMAZON PRIME','AMAZON PRIME'],['AMZN.COM','AMAZON'],
  ['APPLE.COM/BILL','APPLE.COM/BILL'],['PLAYSTATION','PLAYSTATION'],
  ['CLAUDE.AI','ANTHROPIC'],['ANTHROPIC','ANTHROPIC'],['OPENAI','OPENAI'],
  ['CLIPPER TRANSIT','CLIPPER TRANSIT'],['GEICO','GEICO'],
];
// Payment-processor / storefront prefixes that precede the real merchant name.
const PROCESSOR_PREFIXES = ['TST* ','TST*','SQ *','SQU*','SP ','DD *','PAYPAL *','PP*','FS *','EB *','GOOGLE *','APF*','REC* ','REC*','ARMK '];

const _merchantCache = new Map();
export function normalizeMerchant(desc){
  if (_merchantCache.has(desc)) return _merchantCache.get(desc);
  let s = normDesc(desc);
  const original = s;
  // Zelle: keep direction + counterparty, drop the free-text memo and confirmation code
  if (s.startsWith('ZELLE PAYMENT')) {
    s = s.replace(/ CONF#.*$/,'').replace(/ FOR .*$/,'');
  }
  // Structural cuts — ACH metadata, confirmation codes, checking-account purchase suffixes
  s = s.replace(/ DES:.*$/,'')
       .replace(/ CONFIRMATION#.*$/,'')
       .replace(/ CONF#.*$/,'')
       .replace(/ \d{2}\/\d{2} (PURCHASE|PMNT SENT|PMNT RCVD|RECURRING|DEPOSIT).*$/,'');
  // Brand collapse (checked against the structurally-cut string)
  for (const [pat, name] of BRAND_COLLAPSE) {
    if (s.includes(pat)) { _merchantCache.set(desc, name); return name; }
  }
  // Processor prefixes
  for (const p of PROCESSOR_PREFIXES) {
    if (s.startsWith(p)) { s = s.slice(p.length).trim(); break; }
  }
  // Token pass: drop phone numbers, dates, store numbers, masked IDs, long digit runs
  let phoneSeen = false;
  let tokens = s.split(' ').filter(tok => {
    if (/^[\dX]{3}-[\dX-]{4,}$/.test(tok)) { phoneSeen = true; return false; } // 800-555-0100, XXX-XX12345
    if (/^\d{2}\/\d{2}(\/\d{2,4})?$/.test(tok)) return false;                  // dates: 04/17
    if (/^#?[X\d]*\d{3,}[X\d]*[A-Z]?$/.test(tok)) return false;                // store/ref nums: #019, 00009498, 1260A
    return tok !== '';
  });
  // Domain tokens are location-independent noise unless they ARE the merchant (first token)
  tokens = tokens.filter((tok, i) => i === 0 || !/\.(COM|NET|IO|US|LIVE|ORG)\b/.test(tok));
  // Trailing state + city strip. When a phone number preceded the state there is usually NO
  // city in the description ("LISA SAYS GAH 141-5757… CA") — dropping a "city word" there
  // would eat part of the brand, so city removal is skipped in that case.
  if (tokens.length > 1) {
    const last = tokens[tokens.length - 1];
    let droppedCityWord = null;
    if (US_STATES.has(last)) {                       // "… DUBLIN CA"
      tokens.pop();
      if (!phoneSeen && tokens.length > 1) droppedCityWord = tokens.pop(); // drop city's last word
    } else if (/^[A-Z.]{3,}[A-Z]{2}$/.test(last) && US_STATES.has(last.slice(-2)) && last.length >= 5) {
      tokens.pop();                                   // glued "FRANCISCOCA" → city word + state
      droppedCityWord = last.slice(0, -2);
    }
    let guard = 0;
    while (droppedCityWord && tokens.length > 1 && guard++ < 3) {
      const t = tokens[tokens.length - 1];
      if (CITY_PREFIX.has(t) || CITY_SUFFIX.has(droppedCityWord)) { droppedCityWord = tokens.pop(); }
      else break;
    }
  }
  // Cleanup: strip leftover separators, drop a bare .COM/.NET suffix so "TARGET.COM"
  // groups with "TARGET" (paths like APPLE.COM/BILL are left intact), collapse, cap length
  let out = tokens.join(' ').replace(/[\s\-*,]+$/,'').replace(/^[\s\-*,]+/,'').trim().slice(0, 40).trim();
  if (/\.(COM|NET|ORG|IO|US|LIVE)$/.test(out) && out.replace(/\.(COM|NET|ORG|IO|US|LIVE)$/,'').length >= 3) {
    out = out.replace(/\.(COM|NET|ORG|IO|US|LIVE)$/,'');
  }
  if (out.length < 3) out = original.slice(0, 40).trim(); // fallback: never return an empty/degenerate merchant
  _merchantCache.set(desc, out);
  return out;
}
// Canonical merchant for a transaction (computed once, persisted with the txn).

// Your rules (data/expenses/rules.json): [{ p, cat, exact?, enabled? }].
// Exact rules match the cleaned-up merchant; others match a substring of the description.
export function matchUserRule(desc, rules) {
  let merch = null;
  for (const r of rules || []) {
    if (!r.p || r.enabled === false) continue;
    if (r.exact) {
      if (merch === null) merch = normalizeMerchant(desc);
      if (merch === r.p) return r.cat;
    } else if (normDesc(desc).includes(r.p)) return r.cat;
  }
  return null;
}

// ─── Plaid's category (synced transactions only) ──────────────────────────────
// Plaid tags each transaction with a detailed category and a confidence level.
// Mapped to Ledger's categories; checked first by exact code, then by prefix.
// Unmapped codes (bank fees, government, most personal care) fall through to Other.
const PFC_MAP = [
  ["LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "TRANSFER"],
  ["TRANSFER_IN_SAVINGS", "TRANSFER"], ["TRANSFER_OUT_SAVINGS", "TRANSFER"],
  ["TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS", "Investments"], ["TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS", "Investments"],
  ["TRANSFER_OUT_WITHDRAWAL", "Cash/ATM"], ["BANK_FEES_ATM_FEES", "Cash/ATM"], ["BANK_FEES_FOREIGN_TRANSACTION_FEES", "Travel"],
  ["INCOME_", "Income"],
  ["FOOD_AND_DRINK_GROCERIES", "Groceries"], ["FOOD_AND_DRINK_BEER_WINE_AND_LIQUOR", "Groceries"], ["FOOD_AND_DRINK_", "Dining"],
  ["ENTERTAINMENT_", "Entertainment"],
  ["GENERAL_MERCHANDISE_", "Shopping"], ["HOME_IMPROVEMENT_", "Shopping"],
  ["MEDICAL_", "Health"], ["PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS", "Fitness"], ["PERSONAL_CARE_", "Personal Care"],
  ["GENERAL_SERVICES_INSURANCE", "Insurance"], ["GENERAL_SERVICES_AUTOMOTIVE", "Transport"],
  ["TRANSPORTATION_", "Transport"], ["TRAVEL_", "Travel"],
  ["RENT_AND_UTILITIES_RENT", "Rent"], ["RENT_AND_UTILITIES_", "Utilities"],
];
export const plaidCategory = (pfc) => (pfc && PFC_MAP.find(([k]) => k.endsWith("_") ? pfc.startsWith(k) : pfc === k)?.[1]) || null;
// Plaid's category is applied on its own only when Plaid is confident; otherwise it's a suggestion
export const plaidConfident = (t) => t?.pfcConf === "VERY_HIGH" || t?.pfcConf === "HIGH";

// Category for a description. Order: transfers (always excluded), your rules,
// built-in rules, the rent / reimbursement keywords from your profile, then (for
// synced transactions) Plaid's category when it's confident. hint = the transaction.
export function categorize(desc, rules, profile = {}, hint = null) {
  const up = (desc || "").toUpperCase();
  const transfer = RULES.find((r) => r.cat === "TRANSFER");
  if (transfer.p.some((p) => up.includes(p.toUpperCase()))) return "TRANSFER";
  const mine = matchUserRule(desc, rules);
  if (mine) return LEGACY_CATEGORY[mine] === undefined ? mine : LEGACY_CATEGORY[mine] || "Other";
  for (const r of RULES) if (r.cat !== "TRANSFER" && r.p.some((p) => up.includes(p.toUpperCase()))) return r.cat;
  const kw = (k) => (k || "").trim().toUpperCase();
  if (kw(profile.reimbursementKeyword) && up.includes(kw(profile.reimbursementKeyword))) return "Reimbursement";
  if (kw(profile.rentKeyword) && up.includes(kw(profile.rentKeyword))) return "Rent";
  if (hint?.pfc && plaidConfident(hint)) return plaidCategory(hint.pfc) || "Other";
  return "Other";
}

const incomeKeywords = (profile) =>
  (profile.incomeKeywords || "").split(",").map((k) => k.trim().toUpperCase()).filter(Boolean);

// expense | income | investment | reimbursement | refund | inflow
//   refund: money back on a card; reduces that category's spending
//   inflow: other deposits (Zelle from friends, rebates); neither income nor spending
export function txnType(t, profile = {}) {
  const c = t.category;
  if (c === "Investments") return "investment";
  if (c === "Reimbursement") return "reimbursement";
  if (c === "Income") return "income";
  if (t.amount < 0) return "expense";
  if (t.source === "credit") return "refund";
  const up = (t.description || "").toUpperCase();
  return incomeKeywords(profile).some((k) => up.includes(k)) ? "income" : "inflow";
}

// Card payments and account-to-account moves are left out entirely at import.
export const isTransfer = (desc, amount, source, rules, profile, hint = null) =>
  categorize(desc, rules, profile, hint) === "TRANSFER" || (source === "credit" && amount > 0 && /PAYMENT|THANK YOU/i.test(desc || ""));

// Re-run categorization on everything you haven't set by hand. Returns a new array.
export function recategorize(txns, rules, profile) {
  return txns.map((t) => {
    if (t.locked) return t;
    const cat = categorize(t.description, rules, profile, t);
    if (cat === "TRANSFER" || cat === t.category) return t;
    return { ...t, category: cat, needsReview: cat === "Other" ? t.needsReview : undefined };
  });
}

// When Ledger's built-in rules change, bring existing transactions in line (only ones you
// didn't set by hand and your own rules don't cover): card payments that slipped through
// are removed, and rows move to categories the built-in rules now pick (Personal Care,
// Reimbursement for Venmo cash-outs, Investments for transfers back from a brokerage). Returns { txns, removed, moved }.
const MIGRATE_TO = new Set(["Personal Care", "Reimbursement", "Investments"]);
export function migrateBuiltIns(txns, rules, profile) {
  let removed = 0, moved = 0;
  const out = [];
  for (const t of txns) {
    if (t.locked) { out.push(t); continue; }
    const cat = categorize(t.description, rules, profile, t);
    if (cat === "TRANSFER") { removed++; continue; }
    if (MIGRATE_TO.has(cat) && cat !== t.category && !matchUserRule(t.description, rules)) {
      moved++; const u = { ...t, category: cat }; delete u.needsReview; out.push(u); continue;
    }
    out.push(t);
  }
  return { txns: out, removed, moved };
}

// Net money into investments: transfers to a brokerage count up, money taken back out
// (a transfer from the brokerage to checking) counts down.
export const investedOf = (rows) => rows.filter((r) => r.type === "investment").reduce((s, r) => s + (r.t.amount < 0 ? r.amount : -r.amount), 0);

// Pair reimbursements with the charges they pay back. A reimbursement you matched by
// hand (pairWith) applies to that charge whatever the dates or amounts, and several can
// pay back the same charge (friends each sending their share of one dinner); together
// they reduce it to your share, never below zero. On top of that, a roommate's rent is
// paired automatically with a nearby rent payment (within 21 days, 20–99% of it).
// A payback bigger than what's left of the charge takes it to zero, and the rest counts
// as general (it reduces the month's total).
// Returns { share: Map id → your share, absorbed: Set of fully used reimbursement ids,
//           leftover: Map reimbursement id → amount beyond its charge }.
const PAIR_WINDOW_DAYS = 21;
export function pairReimbursements(txns, typed) {
  const share = new Map(), absorbed = new Set(), leftover = new Map();
  const day = (d) => new Date(d + "T12:00:00").getTime() / 86400000;
  const byId = new Map(typed.map((x) => [x.t.id, x]));
  const reimbs = typed.filter((x) => x.type === "reimbursement").sort((a, b) => a.t.date.localeCompare(b.t.date));
  const left = (e) => (share.has(e.t.id) ? share.get(e.t.id) : Math.abs(e.t.amount));
  // Matched by hand
  for (const r of reimbs) {
    const e = r.t.pairWith && byId.get(r.t.pairWith);
    if (!e || e.type !== "expense" || r.t.general) continue;
    const need = left(e), amt = Math.abs(r.t.amount);
    share.set(e.t.id, +Math.max(0, need - amt).toFixed(2));
    if (amt > need + 0.005) leftover.set(r.t.id, +(amt - need).toFixed(2));
    else absorbed.add(r.t.id);
  }
  // Rent from a roommate, automatically
  const rent = typed.filter((x) => x.type === "expense" && x.t.category === "Rent" && !share.has(x.t.id)).sort((a, b) => a.t.date.localeCompare(b.t.date));
  for (const r of reimbs) {
    if (absorbed.has(r.t.id) || leftover.has(r.t.id) || r.t.pairWith || r.t.general || r.t.offsets) continue;
    const amt = Math.abs(r.t.amount);
    let best = null, bestDiff = Infinity;
    for (const e of rent) {
      if (share.has(e.t.id)) continue;
      const gross = Math.abs(e.t.amount);
      if (amt >= gross || amt < gross * 0.2) continue;
      const diff = Math.abs(day(r.t.date) - day(e.t.date));
      if (diff <= PAIR_WINDOW_DAYS && diff < bestDiff) { best = e; bestDiff = diff; }
    }
    if (best) { share.set(best.t.id, +(Math.abs(best.t.amount) - amt).toFixed(2)); absorbed.add(r.t.id); }
  }
  return { share, absorbed, leftover };
}

// Where each reimbursement stands: "matched" (to a charge, by hand or automatically for
// rent), "general" (reduces the month's total), "category" (reduces one category),
// "rent" (a roommate's rent with no rent charge nearby: reduces Rent), or "open" (still
// to match; meanwhile it reduces the month's spending across categories).
const RENT_WORD = /\bRENT\b/i;
export function reimbursementStatus(txns, profile = {}) {
  const typed = txns.map((t) => ({ t, type: txnType(t, profile) }));
  const { absorbed, leftover } = pairReimbursements(txns, typed);
  const reimbs = typed.filter((x) => x.type === "reimbursement");
  const rentSenders = new Set(reimbs.filter((x) => RENT_WORD.test(x.t.description)).map((x) => normalizeMerchant(x.t.description)));
  const out = new Map();
  for (const { t } of reimbs) {
    out.set(t.id, absorbed.has(t.id) || leftover.has(t.id) ? "matched" : t.general ? "general" : SPEND_CATEGORIES.includes(t.offsets) ? "category"
      : RENT_WORD.test(t.description) || rentSenders.has(normalizeMerchant(t.description)) ? "rent" : "open");
  }
  return out;
}

// Display month for a transaction (respects "show in another month")
export const monthOf = (t) => t.month || t.date.slice(0, 7);

// Everything the views need, computed once per change:
// [{ t, type, amount (positive spend/income), month, merchant, category }]
// Splits become one row per part. Absorbed reimbursements disappear.
export function analyze(txns, profile, merchantNames = {}) {
  const typed = txns.map((t) => ({ t, type: txnType(t, profile) }));
  const { share, absorbed, leftover } = pairReimbursements(txns, typed);
  const fromPlaid = plaidMerchants(txns);
  const rows = [];
  for (const { t, type } of typed) {
    if (absorbed.has(t.id)) continue;
    const merchant = normalizeMerchant(t.description);
    const plaid = fromPlaid.get(merchant);
    // Your name for the merchant wins, then Plaid's, then the cleaned-up description
    const name = merchantNames[merchant] || merchantNames[normDesc(t.description).slice(0, 60)] || plaid?.name || prettyMerchant(merchant);
    const base = { t, type, month: monthOf(t), merchant, name, logo: t.logo || plaid?.logo || null };
    const gross = Math.abs(t.amount);
    // Matched payback bigger than its charge: what's left over counts as general
    if (leftover.has(t.id)) { rows.push({ ...base, key: t.id, category: t.category, amount: leftover.get(t.id), general: true, leftoverOf: gross }); continue; }
    const amount = share.has(t.id) ? share.get(t.id) : gross;
    if (t.splits?.length && type === "expense") {
      const rest = +(amount - t.splits.reduce((s, x) => s + Number(x.amount || 0), 0)).toFixed(2);
      t.splits.forEach((s, i) => rows.push({ ...base, key: `${t.id}~${i}`, category: s.category, amount: Number(s.amount) }));
      if (rest > 0.004) rows.push({ ...base, key: `${t.id}~r`, category: t.category, amount: rest });
    } else {
      rows.push({ ...base, key: t.id, category: t.category, amount, shared: share.has(t.id) ? { gross, yours: amount } : null });
    }
  }
  return rows;
}

// Plaid's merchant name and logo per cleaned-up merchant, so older imported charges
// from the same merchant pick them up too. The most recent synced charge wins.
function plaidMerchants(txns) {
  const out = new Map();
  for (const t of txns) {
    if (!t.merchantName && !t.logo) continue;
    const m = normalizeMerchant(t.description), prev = out.get(m);
    if (!prev || t.date >= prev.date) out.set(m, { name: t.merchantName || prev?.name, logo: t.logo || prev?.logo, date: t.date });
  }
  return out;
}

const SMALL = new Set(["OF", "AND", "THE", "A", "AT", "IN", "FOR", "ON", "TO"]);
export function prettyMerchant(m) {
  return (m || "").toLowerCase().split(" ").map((w, i) =>
    i > 0 && SMALL.has(w.toUpperCase()) ? w : w.replace(/^[a-z]/, (c) => c.toUpperCase())
  ).join(" ").replace(/'S\b/gi, "'s");
}
