const P = {
  cursor: '<path d="M5 3.5 19 10l-6.2 1.8L10 18.5z" fill="currentColor"/>',
};

function svg(name, cls = "") {
  const d = P[name] || "";
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
}
