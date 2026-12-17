import type { DoneIcon } from './prefs'

function dataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const CROWN_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<path d="M5.5 16.5L3.8 8l4.7 3.2L12 5.7l3.5 5.5 4.7-3.2-1.7 8.5z" fill="#ffe7a8" stroke="#d9a23f" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>' +
  '<circle cx="3.8" cy="7" r="1.1" fill="#d9a23f"/>' +
  '<circle cx="12" cy="4.6" r="1.2" fill="#d9a23f"/>' +
  '<circle cx="20.2" cy="7" r="1.1" fill="#d9a23f"/>' +
  '<path d="M5.5 19h13" stroke="#d9a23f" stroke-width="1.5" stroke-linecap="round"/>' +
  '</svg>'

const HUNDRED_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<text x="12" y="13.5" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="12.5" font-weight="900" fill="#e05252">100</text>' +
  '<path d="M4 16.5h16M4 19.6h16" stroke="#e05252" stroke-width="1.8" stroke-linecap="round"/>' +
  '</svg>'

const SUN_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<circle cx="12" cy="12" r="4.2" fill="#ffd761" stroke="#e0a323" stroke-width="1.4"/>' +
  '<path d="M12 3.2v2.4M12 18.4v2.4M3.2 12h2.4M18.4 12h2.4M5.8 5.8l1.7 1.7M16.5 16.5l1.7 1.7M18.2 5.8l-1.7 1.7M7.5 16.5l-1.7 1.7" stroke="#e0a323" stroke-width="1.7" stroke-linecap="round"/>' +
  '</svg>'

export const DONE_ICON_SRC: Record<DoneIcon, string> = {
  crown: dataUrl(CROWN_SVG),
  hundred: dataUrl(HUNDRED_SVG),
  sun: dataUrl(SUN_SVG),
}
