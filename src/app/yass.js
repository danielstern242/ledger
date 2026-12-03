// Ask the Yassify effects layer (Yassify.jsx) for an effect: "enter", "confetti", "toast",
// "up-day", "down-day", "nav" or "pop". Does nothing while the theme is off.
export const yass = (type, detail = {}) => window.dispatchEvent(new CustomEvent("ledger:yass", { detail: { type, ...detail } }));
