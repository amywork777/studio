// Studio's icons for what SolidCraft has no tool for, drawn as SolidCraft's are: a 64 grid, its line
// weights, round corners and palette (`viewerChrome.css` gives them the theme's colours).
Object.assign(window.studioFrame.art, {
  // A part held on the ground hatch.
  supports:
    '<path d="M32 9L49 39L15 39Z" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><circle cx="32" cy="27" r="4.2" fill="#236ead"/><path d="M7 43L57 43" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M16 46L9 56M28 46L21 56M40 46L33 56M52 46L45 56" fill="none" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/>',
  // Arrows pushing on a surface.
  loads:
    '<path d="M7 42L57 42L57 55L7 55Z" fill="#b8c3cf" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M7 42L57 42" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M14 8L14 26M32 8L32 26M50 8L50 26" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M8 26L20 26L14 35Z" fill="#236ead" stroke="#236ead" stroke-width="2" stroke-linejoin="round"/><path d="M26 26L38 26L32 35Z" fill="#236ead" stroke="#236ead" stroke-width="2" stroke-linejoin="round"/><path d="M44 26L56 26L50 35Z" fill="#236ead" stroke="#236ead" stroke-width="2" stroke-linejoin="round"/>',
  // The meshed part, and play.
  solve:
    '<path d="M7 8L45 8L45 46L7 46Z" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M19.7 8L19.7 46M32.3 8L32.3 46M7 20.7L45 20.7M7 33.3L45 33.3M7 20.7L19.7 8M7 33.3L32.3 8M7 46L45 8M19.7 46L45 20.7" fill="none" stroke="#8e9fb0" stroke-width="2.55" stroke-linecap="round"/><path d="M7 8L45 8L45 46L7 46Z" fill="none" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M37 31L58 44L37 57Z" fill="#ffffff" stroke="#ffffff" stroke-width="9" stroke-linejoin="round"/><path d="M37 31L58 44L37 57Z" fill="#236ead" stroke="#236ead" stroke-width="2" stroke-linejoin="round"/>',
  // Stress bands round a peak, and their scale.
  results:
    '<path d="M6 11L43 11L43 53L6 53Z" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><ellipse cx="24.5" cy="32" rx="14" ry="16" fill="#b8c3cf"/><ellipse cx="24.5" cy="32" rx="6.5" ry="8" fill="#236ead"/><path d="M6 11L43 11L43 53L6 53Z" fill="none" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M50 11H58V25H50Z" fill="#236ead"/><path d="M50 25H58V39H50Z" fill="#b8c3cf"/><path d="M50 39H58V53H50Z" fill="#eef2f6"/><path d="M50 11L58 11L58 53L50 53Z" fill="none" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/>',
  // A beam bending under a load.
  study:
    '<path d="M6 26Q32 46 58 26L58 35Q32 55 6 35Z" fill="#b8c3cf" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M32 5L32 20" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M25 20L39 20L32 30Z" fill="#236ead" stroke="#236ead" stroke-width="2" stroke-linejoin="round"/><path d="M10 41L17 54L3 54Z" fill="#e2e8ef" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M54 41L61 54L47 54Z" fill="#e2e8ef" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/>',
  // A clipboard of cuts.
  job: '<path d="M14 11L50 11Q53 11 53 14L53 56Q53 59 50 59L14 59Q11 59 11 56L11 14Q11 11 14 11Z" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M23 5L41 5L41 16L23 16Z" fill="#b8c3cf" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M19 27L22.5 30.5L28 24M19 42L22.5 45.5L28 39" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M34 28L45 28M34 43L45 43" fill="none" stroke="#8e9fb0" stroke-width="4.25" stroke-linecap="round"/>',
  // An end mill.
  tools:
    '<path d="M24 5L40 5L40 26L24 26Z" fill="#e2e8ef" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M21 26L43 26L43 58L21 58Z" fill="#b8c3cf" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M22.5 37L41.5 28.5M22.5 47.5L41.5 38.5M22.5 57L41.5 48.5" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M21 26L43 26L43 58L21 58Z" fill="none" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/>',
  // The lines the cutter follows.
  toolpaths:
    '<path d="M4 5L60 5L60 59L4 59Z" fill="#eef2f6" stroke="#8e9fb0" stroke-width="2.55" stroke-linejoin="round"/><circle cx="13" cy="15" r="4.6" fill="#236ead"/><path d="M13 15L44 15Q52 15 52 23.5T44 32L20 32Q12 32 12 40.5T20 49L42 49" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M42 42L42 56L53 49Z" fill="#236ead" stroke="#236ead" stroke-width="2" stroke-linejoin="round"/>',
  // A fast lift, across and down.
  rapids:
    '<path d="M5 48L59 48L59 57L5 57Z" fill="#b8c3cf" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M13 42L13 12L51 12L51 29" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="6.5 7.5"/><path d="M44 31L58 31L51 42Z" fill="#236ead" stroke="#236ead" stroke-width="2" stroke-linejoin="round"/>',
  // Pads joined by a trace.
  nets: '<path d="M13 14L27 14L45 32M13 50L27 50L45 32L52 32" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/><circle cx="12" cy="14" r="7.4" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><circle cx="12" cy="14" r="2.6" fill="#236ead"/><circle cx="12" cy="50" r="7.4" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><circle cx="12" cy="50" r="2.6" fill="#236ead"/><circle cx="52" cy="32" r="7.4" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><circle cx="52" cy="32" r="2.6" fill="#236ead"/>',
  // A stack of layers.
  layers:
    '<path d="M32 32L58 45L32 58L6 45Z" fill="#8e9faf" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M32 19L58 32L32 45L6 32Z" fill="#b8c3cf" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M32 6L58 19L32 32L6 19Z" fill="#e2e8ef" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/>',
  // A stack of sheets.
  pages:
    '<path d="M22 5L55 5L55 47L22 47Z" fill="#8e9faf" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M10 15L33 15L45 27L45 59L10 59Z" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M33 15L33 27L45 27" fill="none" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M18 38L37 38M18 48L32 48" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/>',
  // One sheet.
  page: '<path d="M13 6L37 6L51 20L51 58L13 58Z" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M37 6L37 20L51 20" fill="none" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M21 33L43 33M21 45L36 45" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/>',
  // A chip on its legs.
  parts:
    '<path d="M6 20L16 20M6 32L16 32M6 44L16 44M48 20L58 20M48 32L58 32M48 44L58 44" fill="none" stroke="#34465b" stroke-width="4.25" stroke-linecap="round"/><path d="M16 9L48 9L48 55L16 55Z" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><circle cx="25" cy="18" r="3.6" fill="#236ead"/><path d="M26 32L38 32M26 42L38 42" fill="none" stroke="#8e9fb0" stroke-width="4.25" stroke-linecap="round"/>',
  // Two bars on pins.
  links:
    '<path d="M13 47L33 17" fill="none" stroke="#34465b" stroke-width="17" stroke-linecap="round"/><path d="M13 47L33 17" fill="none" stroke="#b8c3cf" stroke-width="11.9" stroke-linecap="round"/><path d="M33 17L52 47" fill="none" stroke="#34465b" stroke-width="17" stroke-linecap="round"/><path d="M33 17L52 47" fill="none" stroke="#e2e8ef" stroke-width="11.9" stroke-linecap="round"/><circle cx="13" cy="47" r="3.6" fill="#236ead"/><circle cx="33" cy="17" r="3.6" fill="#236ead"/><circle cx="52" cy="47" r="3.6" fill="#236ead"/>',
  // A bar turning on its pin.
  position:
    '<path d="M15 48L15 14" fill="none" stroke="#8e9faf" stroke-width="2.55" stroke-linecap="round" stroke-dasharray="5 5"/><path d="M15 48L51 48" fill="none" stroke="#34465b" stroke-width="17" stroke-linecap="round"/><path d="M15 48L51 48" fill="none" stroke="#e2e8ef" stroke-width="11.9" stroke-linecap="round"/><circle cx="15" cy="48" r="3.6" fill="#236ead"/><path d="M22 14Q40 16 46 28" fill="none" stroke="#236ead" stroke-width="4.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M39.5 29.5L53 25.5L49.5 37Z" fill="#236ead" stroke="#236ead" stroke-width="2" stroke-linejoin="round"/>',
  // A screen and its sliders.
  display:
    '<path d="M8 7L56 7Q59 7 59 10L59 43Q59 46 56 46L8 46Q5 46 5 43L5 10Q5 7 8 7Z" fill="#eef2f6" stroke="#34465b" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/><path d="M32 46L32 56M20 57L44 57" fill="none" stroke="#34465b" stroke-width="4.25" stroke-linecap="round"/><path d="M14 19L50 19M14 34L50 34" fill="none" stroke="#8e9fb0" stroke-width="4.25" stroke-linecap="round"/><circle cx="24" cy="19" r="5.2" fill="#236ead"/><circle cx="41" cy="34" r="5.2" fill="#236ead"/>',
  // Magnifier, plus.
  zoom_in:
    '<path d="M38.5 38.5L52 52" fill="none" stroke="currentColor" stroke-width="5.6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="27" cy="27" r="17" fill="none" stroke="currentColor" stroke-width="5.6" stroke-linejoin="round" stroke-linecap="round"/><path d="M19.5 27L34.5 27M27 19.5L27 34.5" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linejoin="round" stroke-linecap="round"/>',
  // Magnifier, minus.
  zoom_out:
    '<path d="M38.5 38.5L52 52" fill="none" stroke="currentColor" stroke-width="5.6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="27" cy="27" r="17" fill="none" stroke="currentColor" stroke-width="5.6" stroke-linejoin="round" stroke-linecap="round"/><path d="M19.5 27L34.5 27" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linejoin="round" stroke-linecap="round"/>',
  // Arrows opening.
  expand_all:
    '<path d="M18 22L32 8L46 22M18 42L32 56L46 42M12 32L52 32" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>',
  // Arrows closing.
  collapse_all:
    '<path d="M18 7L32 21L46 7M18 57L32 43L46 57M12 32L52 32" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>',
});
