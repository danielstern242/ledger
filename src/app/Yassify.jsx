// ─── Yassify: the moving parts of the "Dream House" theme ──────────────────────
// A full-screen canvas (clicks pass through it) for sparkles, hearts and confetti,
// plus pop-up messages and banners. Mounted only while the theme is on.
//
// Anything in the app can ask for an effect with yass("confetti") etc.; App does
// this for toasts (refresh, sync, import, save) and the switch itself.
import { useEffect, useRef } from "react";
import { money, pct } from "./ui.jsx";
import { yass } from "./yass.js";


const pick = (a) => a[Math.floor(Math.random() * a.length)];
const SPARKS = ["✨", "💖", "💕", "⭐", "💗", "🌸", "✦"];
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ── Lines ──
const GENERIC = [
  "Slay, bestie 💅", "That click? Iconic.", "She's clicking with intention ✨", "Main character energy",
  "Obsessed with this for you", "Not you being financially literate 😍", "The budget? Gorgeous.", "Ate. Left no crumbs.",
  "Manifesting a 20% return", "Diversify your portfolio, not your ex's", "Mother is monitoring her money", "It's giving fiduciary",
  "Compound interest is my love language", "Hot girls check their net worth", "Rich auntie behavior 💸", "Period. 💖",
  "Wealth? We love to see it.", "Spreadsheet couture", "The market is your runway", "Very demure, very mindful, very invested",
];
const NAV = {
  overview: ["The overview is serving looks", "Big picture, big energy"],
  holdings: ["Let's meet the girls (your stocks)", "Roll call for the portfolio princesses"],
  expenses: ["Let's see where the money went 👀", "Receipts, darling. Receipts."],
  analysis: ["Analysis? I'm a genius actually", "Charts but make it couture"],
  research: ["Doing my research 💅", "Reading the market tea ☕"],
};
const BUTTONS = ["Button pressed. Slay.", "That button never stood a chance", "Click delivered with grace", "Tapping like a CEO"];

function holdingLine(h, hidden) {
  const up = (h.gainPct ?? 0) >= 0, day = h.dayChangePct;
  const lines = up ? [
    `${h.ticker} is THRIVING ${hidden ? "" : `(${pct(h.gainPct, { digits: 0 })})`} 💖`,
    `${h.ticker} said "I'm that girl"`,
    `${h.ticker}: main character energy`,
    `${h.ticker} is up and booked and busy`,
  ] : [
    `${h.ticker} is in her flop era 😩`,
    `${h.ticker} is having a moment (a bad one)`,
    `${h.ticker}: it's a rebuilding year, sweetie`,
    `Don't worry ${h.ticker}, we still love you`,
  ];
  if (day != null && Math.abs(day) >= 2) lines.push(day > 0 ? `${h.ticker} up ${pct(day, { digits: 1 })} today? Stop it 😍` : `${h.ticker} down ${pct(Math.abs(day), { digits: 1, signed: false })} today. Hydrate and hold.`);
  return pick(lines);
}

function moneyLine(text, totals, hidden) {
  const neg = /[-−]|\(/.test(text);
  if (hidden) return pick(["Numbers so hot they're blurred 🔥", "Privacy is a luxury, babe"]);
  return neg ? pick([`${text}? We don't claim her`, `${text}... it's giving correction`, "A loss is just a discount on the future 💅"])
    : pick([`${text}? Oh she's RICH rich`, `${text}, let's gooo 💸`, `Not ${text} looking this good`, `${totals?.value ? `Total ${money(totals.value, { digits: 0 })}. Ate.` : "Rich. Period."}`]);
}

export function Yassify({ holdings = [], totals, hidden, view, loaded }) {
  const canvas = useRef(null);
  const parts = useRef([]);
  const data = useRef({ holdings, totals, hidden });
  useEffect(() => { data.current = { holdings, totals, hidden }; }, [holdings, totals, hidden]);

  // ── Particle engine ──
  useEffect(() => {
    const c = canvas.current, ctx = c.getContext("2d");
    let raf, w = 0, h = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => { w = window.innerWidth; h = window.innerHeight; c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    resize(); window.addEventListener("resize", resize);
    const tick = () => {
      ctx.clearRect(0, 0, w, h);
      const ps = parts.current;
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.life -= 1; p.x += p.vx; p.y += p.vy; p.vy += p.g; p.vx *= 0.99; p.rot += p.vr;
        if (p.sway) p.x += Math.sin((p.life + p.seed) / 18) * p.sway;
        if (p.life <= 0 || p.y > h + 40 || p.y < -60) { ps.splice(i, 1); continue; }
        const a = Math.min(1, p.life / 25) * (p.alpha ?? 1);
        ctx.save(); ctx.globalAlpha = a; ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        if (p.kind === "rect") { ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
        else if (p.kind === "dot") { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2); ctx.fill(); }
        else { ctx.font = `${p.size}px serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(p.glyph, 0, 0); }
        ctx.restore();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); };
  }, []);

  // ── Effects API ──
  useEffect(() => {
    const add = (p) => { if (parts.current.length < 600) parts.current.push({ rot: 0, vr: 0, g: 0, life: 60, seed: Math.random() * 100, ...p }); };
    const COLORS = ["#ff2d95", "#ff8fc8", "#ffd1e8", "#c13584", "#ffffff", "#ffb347", "#b388ff"];
    const burst = (x, y, n = 18, glyphs = SPARKS) => {
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 5;
        add(Math.random() < 0.55
          ? { kind: "glyph", glyph: pick(glyphs), size: 12 + Math.random() * 14, x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 2, g: 0.18, vr: (Math.random() - 0.5) * 0.2, life: 50 + Math.random() * 30 }
          : { kind: "dot", color: pick(COLORS), size: 3 + Math.random() * 4, x, y, vx: Math.cos(ang) * sp * 1.2, vy: Math.sin(ang) * sp * 1.2 - 2, g: 0.16, life: 40 + Math.random() * 30 });
      }
    };
    const confetti = (n = 160) => {
      const W = window.innerWidth;
      for (let i = 0; i < n; i++) {
        const fromLeft = i % 2 === 0;
        add({ kind: Math.random() < 0.35 ? "glyph" : "rect", glyph: pick(["💖", "💕", "✨", "👑", "💸"]), color: pick(COLORS), size: 8 + Math.random() * 12,
          x: fromLeft ? -10 : W + 10, y: window.innerHeight * (0.55 + Math.random() * 0.4),
          vx: (fromLeft ? 1 : -1) * (5 + Math.random() * 9), vy: -(8 + Math.random() * 9), g: 0.25, vr: (Math.random() - 0.5) * 0.4, life: 120 + Math.random() * 60 });
      }
    };
    const rain = (glyphs = ["💧", "✨", "🥲", "💔"], n = 70) => {
      const W = window.innerWidth;
      for (let i = 0; i < n; i++) add({ kind: Math.random() < 0.5 ? "glyph" : "dot", glyph: pick(glyphs), color: pick(["#b388ff", "#ff8fc8", "#fff"]), size: 10 + Math.random() * 12,
        x: Math.random() * W, y: -20 - Math.random() * 300, vx: 0, vy: 1.5 + Math.random() * 2.5, g: 0.03, sway: 0.6, life: 260 });
    };
    const pop = (x, y, text) => {
      const el = document.createElement("div");
      el.className = "yas-pop"; el.textContent = text;
      el.style.left = `${Math.min(window.innerWidth - 140, Math.max(140, x))}px`; el.style.top = `${Math.max(56, y - 12)}px`;
      document.body.appendChild(el);
      // Keep the whole message on screen (it's centered on x)
      const half = el.offsetWidth / 2 + 12;
      el.style.left = `${Math.min(window.innerWidth - half, Math.max(half, x))}px`;
      setTimeout(() => el.remove(), 2700);
    };
    const banner = (text) => {
      const f = document.createElement("div"); f.className = "yas-flash"; document.body.appendChild(f); setTimeout(() => f.remove(), 950);
      const b = document.createElement("div"); b.className = "yas-banner"; b.textContent = text; document.body.appendChild(b); setTimeout(() => b.remove(), 2500);
    };

    const motion = !reduced();
    const on = (e) => {
      const d = e.detail || {}, cx = window.innerWidth / 2;
      if (d.type === "enter") { banner("Yassified ✨"); if (motion) { confetti(220); burst(cx, window.innerHeight * 0.42, 50); } }
      else if (d.type === "confetti") { if (motion) confetti(d.n || 140); }
      else if (d.type === "toast") { if (motion) { burst(cx, window.innerHeight - 40, 26); confetti(60); } if (d.text) setTimeout(() => pop(cx, window.innerHeight - 70, d.text), 300); }
      else if (d.type === "up-day") { if (motion) confetti(180); pop(cx, 150, d.text); }
      else if (d.type === "down-day") { if (motion) rain(); pop(cx, 150, d.text); }
      else if (d.type === "nav") { if (motion) for (let i = 0; i < 10; i++) setTimeout(() => burst(80 + (i / 9) * (window.innerWidth - 160), 58, 4), i * 35); }
      else if (d.type === "pop") pop(d.x ?? cx, d.y ?? 150, d.text);
    };
    window.addEventListener("ledger:yass", on);

    // Sparkle trail behind the cursor
    let last = 0;
    const move = (e) => {
      if (!motion || e.timeStamp - last < 28) return; last = e.timeStamp;
      add({ kind: Math.random() < 0.5 ? "glyph" : "dot", glyph: pick(["✨", "✦", "💗"]), color: pick(COLORS), size: 7 + Math.random() * 8,
        x: e.clientX + (Math.random() - 0.5) * 8, y: e.clientY + (Math.random() - 0.5) * 8, vx: (Math.random() - 0.5) * 1.2, vy: 0.4 + Math.random() * 0.8, g: 0.02, life: 32 });
    };
    window.addEventListener("mousemove", move, { passive: true });

    // Hearts and sparkles drifting up the page
    const drift = setInterval(() => {
      if (!motion || document.hidden) return;
      add({ kind: "glyph", glyph: pick(["💖", "✨", "🌸", "💕", "🦋"]), size: 14 + Math.random() * 14, alpha: 0.55,
        x: Math.random() * window.innerWidth, y: window.innerHeight + 20, vx: 0, vy: -(0.6 + Math.random() * 0.9), sway: 0.7, life: 900 });
    }, 900);

    // Every click: a burst, and (not too often) something to say about what you clicked
    let lastMsg = 0;
    const click = (e) => {
      if (e.target.closest?.("input, select, textarea, .yas-skip")) return;
      if (motion) burst(e.clientX, e.clientY, 16);
      if (e.timeStamp - lastMsg < 700) return; lastMsg = e.timeStamp;
      const { holdings: hs, totals: t, hidden: hid } = data.current;
      const el = e.target;
      const rowText = el.closest?.("tr, [role='row'], li")?.textContent || "";
      const tickers = hs.map((h) => h.ticker).sort((a, b) => b.length - a.length);
      const tk = tickers.find((t) => new RegExp(`(^|[^A-Z])${t}(?![A-Z]{2})`).test(rowText || el.textContent || ""));
      const numText = (el.closest?.(".fig, .num, .mono, [class*='fig']") || (/[$%]\s?-?[\d,.]+|[\d,.]+%/.test(el.textContent || "") && (el.textContent || "").length < 24 ? el : null))?.textContent?.trim();
      const nav = el.closest?.(".v2-nav button");
      let text;
      if (nav) text = pick(NAV[nav.textContent.trim().toLowerCase()] || GENERIC);
      else if (tk) text = holdingLine(hs.find((h) => h.ticker === tk), hid);
      else if (numText) text = moneyLine(numText, t, hid);
      else if (el.closest?.("button")) text = Math.random() < 0.5 ? pick(BUTTONS) : pick(GENERIC);
      else if (Math.random() < 0.6) text = pick(GENERIC);
      if (text) pop(e.clientX, e.clientY, text);
    };
    document.addEventListener("click", click);

    return () => {
      window.removeEventListener("ledger:yass", on); window.removeEventListener("mousemove", move);
      document.removeEventListener("click", click); clearInterval(drift); parts.current = [];
    };
  }, []);

  // React to the day once prices are in (once per session)
  useEffect(() => {
    if (!loaded || !totals?.value || sessionStorage.getItem("yas-day")) return;
    sessionStorage.setItem("yas-day", "1");
    const d = totals.dayChange || 0, amt = hidden ? "" : ` ${money(Math.abs(d), { digits: 0 })}`;
    const t = setTimeout(() => {
      if (d > 0) yass("up-day", { text: pick([`We're up${amt} today, slay 💖`, `Portfolio is glowing${amt} 💅`, `Up${amt}! Treat yourself (modestly)`]) });
      else if (d < 0) yass("down-day", { text: pick([`Down${amt} today. It's a vibe shift, not a breakup 💔`, `The market is being dramatic${amt ? ` (${amt.trim()})` : ""}`, "Red day. Lip gloss on, hands off the sell button."]) });
    }, 1200);
    return () => clearTimeout(t);
  }, [loaded, totals?.value, totals?.dayChange, hidden]);

  // Sparkle sweep across the top when you switch pages
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } yass("nav"); }, [view]);

  return <canvas ref={canvas} className="yas-layer" aria-hidden="true" />;
}
