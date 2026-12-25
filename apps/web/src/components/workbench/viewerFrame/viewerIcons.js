// Studio's icons, all drawn for Studio: a 64 grid, one outline weight with a heavier accent, round
// corners and one palette (`viewerChrome.css` gives them the theme's colours).
(() => {
  const round = 'stroke-linejoin="round" stroke-linecap="round"';
  const path = (d, fill, stroke, width, more = round) =>
    `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" ${more}/>`;
  const dark = "#34465b";
  const blue = "#236ead";
  const [paper, lit, side, deep] = ["#eef2f6", "#e2e8ef", "#b8c3cf", "#8e9faf"];
  /** An outlined shape, a line of its outline, the accent, an arrow's head, a pin, and a plain line. */
  const shape = (d, fill) => path(d, fill, dark, 2.55);
  const line = (d) => path(d, "none", dark, 2.55);
  const accent = (d, width = 4.25) => path(d, "none", blue, width);
  const head = (d) => path(d, blue, blue, 2);
  const pin = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${blue}"/>`;
  const disc = (x, y, r, fill) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${dark}" stroke-width="2.55"/>`;
  const bare = (d, width = 5) => path(d, "none", "currentColor", width);
  const solid = (d) => `<path d="${d}" fill="currentColor"/>`;
  const lens = `<circle cx="28" cy="28" r="19" fill="none" stroke="currentColor" stroke-width="5"/>${bare("M42 42L56 56")}`;
  const pane = bare(
    "M12 11L52 11Q57 11 57 16L57 48Q57 53 52 53L12 53Q7 53 7 48L7 16Q7 11 12 11Z",
    4,
  );

  window.studioFrame = {};
  window.studioFrame.art = {
    // One thing branching into two.
    tree:
      path("M17 21L17 51L33 51M17 32L33 32", "none", "#8e9fb0", 2.55) +
      shape("M7 6L31 6L31 21L7 21Z", side) +
      shape("M33 25L57 25L57 39L33 39Z", paper) +
      shape("M33 44L57 44L57 58L33 58Z", paper) +
      accent("M14 13.5L24 13.5"),
    // A folder with a label.
    folder:
      shape("M7 50L7 15Q7 11 11 11L24 11L30 18L53 18Q57 18 57 22L57 50Z", side) +
      shape("M7 27L57 27L57 49Q57 53 53 53L11 53Q7 53 7 49Z", lit) +
      accent("M16 41L30 41"),
    // Three tools and room for another.
    more:
      shape("M8 8L28 8L28 28L8 28Z", side) +
      shape("M36 8L56 8L56 28L36 28Z", lit) +
      shape("M8 36L28 36L28 56L8 56Z", lit) +
      accent("M46 37L46 55M37 46L55 46"),
    // A block with a hole in it.
    file:
      shape("M8 20L32 32L32 58L8 46Z", side) +
      shape("M56 20L32 32L32 58L56 46Z", deep) +
      shape("M32 8L56 20L32 32L8 20Z", lit) +
      `<ellipse cx="32" cy="20" rx="9" ry="4.5" fill="${blue}"/>`,
    // A width called out over a block.
    measure:
      shape("M9 37L55 37L55 56L9 56Z", side) +
      line("M9 30L9 8M55 30L55 8") +
      accent("M22 18L42 18") +
      head("M23 11.5L23 24.5L13 18Z") +
      head("M41 11.5L41 24.5L51 18Z"),
    play: disc(32, 32, 25, paper) + head("M26 20.5L45 32L26 43.5Z"),
    // An eye.
    preview:
      shape("M5 32Q18 12 32 12T59 32Q46 52 32 52T5 32Z", paper) +
      pin(32, 32, 11) +
      '<circle cx="36" cy="28" r="3.4" fill="#ffffff"/>',
    // x =
    params:
      shape("M11 11L53 11Q58 11 58 16L58 48Q58 53 53 53L11 53Q6 53 6 48L6 16Q6 11 11 11Z", paper) +
      accent("M15 24L30 40M30 24L15 40") +
      path("M38 27.5L50 27.5M38 37L50 37", "none", dark, 4.25),
    // A ball in its socket.
    joints:
      path("M32 32L48 11", "none", dark, 13) +
      path("M32 32L48 11", "none", lit, 7.9) +
      shape("M9 33L19 33Q20 46 32 46T45 33L55 33Q54 57 32 57T9 33Z", side) +
      disc(32, 32, 10.5, lit) +
      pin(32, 32, 3.6),
    // Bars of stock.
    material:
      shape("M5 55L10 36L25 36L30 55Z", side) +
      shape("M34 55L39 36L54 36L59 55Z", side) +
      shape("M19.5 30L24.5 11L39.5 11L44.5 30Z", blue),
    // Round again to an answer.
    again:
      accent("M52.6 37.6A21 21 0 1 1 45.5 17.9") +
      head("M50.6 11.8L54.5 25.2L40.4 24Z") +
      line("M25 30L39 30M25 38L39 38"),
    // A pointer over a picked area.
    select:
      path(
        "M7 7L43 7L43 39L7 39Z",
        "none",
        blue,
        2.55,
        'stroke-linecap="round" stroke-dasharray="4.5 5.5"',
      ) + shape("M24 20L24 55L32.5 47.5L38.5 59.5L45.5 56L39.5 44.5L51 43.5Z", paper),
    // A pencil and its line.
    draw:
      shape("M20 32L43 9Q46 6 49 9L53 13Q56 16 53 19L30 42Z", lit) +
      shape("M20 32L15.5 46.5L30 42Z", side) +
      line("M38 14L48 24") +
      accent("M8 56Q17 49 26 55T44 55L54 55"),
    // A block cut open, its cut face hatched.
    clip:
      shape("M8 23L22 9L56 9L42 23Z", lit) +
      shape("M42 23L56 9L56 42L42 56Z", deep) +
      shape("M8 23L42 23L42 56L8 56Z", paper) +
      accent("M13 38L23 28M13 51L36 28M27 51L37 41", 2.55),
    dots: '<circle cx="13" cy="32" r="5" fill="currentColor"/><circle cx="32" cy="32" r="5" fill="currentColor"/><circle cx="51" cy="32" r="5" fill="currentColor"/>',
    // Round a ball.
    orbit:
      disc(32, 32, 13, side) +
      accent("M20 22.4Q6 27 6 33Q6 43 32 43Q47 43 53.5 38.5") +
      head("M49.5 32.5L59.5 32.5L57 43Z"),
    // Every way across.
    pan:
      accent("M32 17L32 47M17 32L47 32") +
      head("M25.5 16L38.5 16L32 6Z") +
      head("M25.5 48L38.5 48L32 58Z") +
      head("M16 25.5L16 38.5L6 32Z") +
      head("M48 25.5L48 38.5L58 32Z"),
    zoom: lens,
    // The part filling its corners.
    fit:
      accent("M7 19L7 7L19 7M45 7L57 7L57 19M57 45L57 57L45 57M19 57L7 57L7 45") +
      shape("M20 20L44 20L44 44L20 44Z", side),
    // An eye square on to a face.
    lookat:
      shape("M44 12L58 19L58 52L44 45Z", side) +
      shape("M4 32Q15 20 26 32Q15 44 4 32Z", paper) +
      pin(15, 32, 4) +
      accent("M31 32L38 32") +
      head("M36 26.5L36 37.5L43 32Z"),
    home:
      shape("M13 27L32 11L51 27L51 56L13 56Z", lit) +
      shape("M26 56L26 40L38 40L38 56Z", side) +
      accent("M6 32L32 9.5L58 32"),
    // One face and one edge of a block.
    select_faces_edges:
      shape("M8 20L32 32L32 58L8 46Z", paper) +
      shape("M56 20L32 32L32 58L56 46Z", paper) +
      shape("M32 8L56 20L32 32L8 20Z", blue) +
      accent("M32 32L32 58"),
    // A shaded cylinder, and its lines alone.
    style:
      shape("M11 17L11 47Q11 57 32 57T53 47L53 17Z", side) +
      `<path d="M37 24L37 55.5Q52 54 52 47L52 18.5Q50 23 37 24Z" fill="${deep}"/>` +
      line("M11 17L11 47Q11 57 32 57T53 47L53 17") +
      `<ellipse cx="32" cy="17" rx="21" ry="9" fill="${lit}" stroke="${dark}" stroke-width="2.55"/>`,
    style_wireframe:
      path(
        "M11 47Q11 38 32 38T53 47",
        "none",
        "#8e9fb0",
        2.55,
        'stroke-linecap="round" stroke-dasharray="4 5"',
      ) +
      line("M11 17L11 47Q11 57 32 57T53 47L53 17") +
      `<ellipse cx="32" cy="17" rx="21" ry="9" fill="none" stroke="${blue}" stroke-width="2.55"/>`,
    chevron: bare("M15 24L32 41L49 24"),
    chevron_right: bare("M24 15L41 32L24 49"),
    close: bare("M15 15L49 49M49 15L15 49"),
    // A window, and where its panel sits.
    panel_float: pane + solid("M26 23L46 23L46 42L26 42Z"),
    panel_dock_left: pane + solid("M9 13L25 13L25 51L9 51Z"),
    panel_dock_right: pane + solid("M39 13L55 13L55 51L39 51Z"),
    // A floor running to the distance.
    perspective:
      shape("M23 13L41 13L60 53L4 53Z", paper) +
      accent("M29 14L23 52M35 14L41 52M18.5 23L45.5 23M12.5 35L51.5 35", 2.55),
    sliders:
      bare("M7 16L57 16M7 32L57 32M7 48L57 48", 4) +
      '<circle cx="42" cy="16" r="6.5" fill="currentColor"/><circle cx="21" cy="32" r="6.5" fill="currentColor"/><circle cx="37" cy="48" r="6.5" fill="currentColor"/>',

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
    zoom_in: lens + bare("M21 28L35 28M28 21L28 35", 4.6),
    // Magnifier, minus.
    zoom_out: lens + bare("M21 28L35 28", 4.6),
    // Arrows opening.
    expand_all:
      '<path d="M18 22L32 8L46 22M18 42L32 56L46 42M12 32L52 32" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>',
    // Arrows closing.
    collapse_all:
      '<path d="M18 7L32 21L46 7M18 57L32 43L46 57M12 32L52 32" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>',
  };
})();
