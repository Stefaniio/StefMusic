/* 线性图标集：统一 24x24、stroke=currentColor */
const svg = (body, extra = "") =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
        stroke-linecap="round" stroke-linejoin="round" ${extra}>${body}</svg>`;

export const icons = {
  list: svg(`<path d="M4 7h16M4 12h16M4 17h10"/><circle cx="20" cy="17" r="1.3" fill="currentColor" stroke="none"/>`),
  search: svg(`<circle cx="10.5" cy="10.5" r="6.2"/><path d="M15.2 15.2L21 21"/>`),
  user: svg(`<circle cx="12" cy="8.5" r="3.4"/><path d="M4.8 19.6c1.3-3.4 4-5 7.2-5s5.9 1.6 7.2 5"/>`),
  expand: svg(`<path d="M9 4H4v5M15 4h5v5M15 20h5v-5M9 20H4v-5"/>`),
  repeat: svg(`<path d="M17 3l3 3-3 3"/><path d="M20 6H8a4 4 0 0 0-4 4v1"/><path d="M7 21l-3-3 3-3"/><path d="M4 18h12a4 4 0 0 0 4-4v-1"/>`),
  shuffle: svg(`<path d="M16 4l4 3-4 3"/><path d="M20 7H17c-2.5 0-4 1.3-5.4 3.4L9.4 13.6C8 15.7 6.5 17 4 17"/><path d="M16 14l4 3-4 3"/><path d="M20 17h-3c-2.5 0-4-1.3-5.4-3.4"/><path d="M4 7h3"/>`),
  lyrics: svg(`<path d="M5 6h9M5 11h12M5 16h7"/><path d="M18 15v3.2a1.8 1.8 0 1 1-1.8-1.8"/>`),
  prev: svg(`<path d="M18.5 5.5v13L9 12z" fill="currentColor" stroke="none"/><rect x="5" y="5.5" width="2.2" height="13" rx="1" fill="currentColor" stroke="none"/>`),
  next: svg(`<path d="M5.5 5.5v13L15 12z" fill="currentColor" stroke="none"/><rect x="16.8" y="5.5" width="2.2" height="13" rx="1" fill="currentColor" stroke="none"/>`),
  play: svg(`<path d="M7.5 4.8v14.4a1 1 0 0 0 1.53.85l11-7.2a1 1 0 0 0 0-1.7l-11-7.2a1 1 0 0 0-1.53.85z" fill="currentColor" stroke="none"/>`),
  pause: svg(`<rect x="6.5" y="4.5" width="3.6" height="15" rx="1.1" fill="currentColor" stroke="none"/><rect x="13.9" y="4.5" width="3.6" height="15" rx="1.1" fill="currentColor" stroke="none"/>`),
  heart: svg(`<path d="M12 20.4s-7.6-4.7-7.6-9.8A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.6 3c0 5.1-7.6 9.8-7.6 9.8z" fill="currentColor" stroke="none"/>`),
  queue: svg(`<path d="M4 6h16M4 11h16M4 16h10"/><path d="M17.5 15.5v3.2a1.6 1.6 0 1 1-1.6-1.6"/>`),
  back: svg(`<path d="M14.5 5l-7 7 7 7"/>`),
  plus: svg(`<path d="M12 5v14M5 12h14"/>`),
  cabinet: svg(`<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 16h16"/>`),
  pencil: svg(`<path d="M4.5 19.5h4L19 9a2.1 2.1 0 0 0-3-3L5.5 16.5z"/><path d="M14.5 7.5l3 3"/>`),
  current: svg(`<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>`),
  hand: svg(`<path d="M8 11V6.6a1.5 1.5 0 0 1 3 0V10"/><path d="M11 10V5.5a1.5 1.5 0 0 1 3 0V10"/><path d="M14 10V6.8a1.5 1.5 0 0 1 3 0V12"/><path d="M17 9.6a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-4.2-1.7l-3.5-3.6a1.8 1.8 0 0 1 2.6-2.5L8 14.8"/>`),
};

export function mountIcons(root = document) {
  for (const el of root.querySelectorAll("[data-icon]")) {
    const name = el.getAttribute("data-icon");
    if (icons[name]) el.innerHTML = icons[name];
  }
}
