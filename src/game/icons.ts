// Line icons for the action tiles, drawn for this viewer (24 unit grid,
// stroked in the current text colour).

const PATHS: Record<string, string> = {
  move: 'M5 19l4-7-3-3 4-5M14 20l-2-6 3-3 4 2M15 6a1.6 1.6 0 1 0 0-.1',
  block: 'M4 5l6 7-6 7M20 5l-6 7 6 7',
  blitz: 'M13 2L5 13h6l-1 9 8-12h-6z',
  pass: 'M3 18c4-10 13-12 18-8M21 10l-1 4M21 10l-4 0',
  handoff: 'M4 9h12l-3-3M20 15H8l3 3',
  secure: 'M5 12a7 4.5 -30 1 0 14 0a7 4.5 -30 1 0 -14 0M9 9l6 6',
  end: 'M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9',
  dice: 'M5 5h14v14H5zM9 9h.01M15 15h.01M12 12h.01',
  cross: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  hint: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z',
  ball: 'M4 12a8 5 -30 1 0 16 0a8 5 -30 1 0 -16 0M9 10l6 4',
  down: 'M3 17h18M6 13h9l3 4',
  zz: 'M8 6h6l-6 7h6M14 13h5l-5 5h5',
  done: 'M12 3a9 9 0 1 0 .01 0M8 12l3 3 5-6',
};

/** An inline SVG icon, or '' for an unknown name. */
export function icon(name: string | undefined, size = 16): string {
  const d = name ? PATHS[name] : undefined;
  if (!d) return '';
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}
