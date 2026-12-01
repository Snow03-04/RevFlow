// The face of every celebrated amount: 5 000, 10 000, 20 000 and the regular milestones, flat or in 3D.
//
// The figures are those of Impact (the tall, narrow, heavy grotesque of the reference): the "1" with
// its flag, the zeros with their slit of a counter. Impact is on every Windows, macOS and iOS device;
// where it is missing (Android, Linux) Anton, an open look-alike that ships with the app, takes its place.
// Either way the family is registered once on the document under one name, so the page, a shadow
// root and a canvas all draw the same figures.

export const NUMERAL_FAMILY = "RevFlow Numerals";
/** The family and what follows it when even the bundled face could not be loaded. */
export const NUMERAL_STACK = `"${NUMERAL_FAMILY}",Impact,Haettenschweiler,"Arial Narrow Bold","Arial Black",sans-serif`;

let ready: Promise<string> | null = null;

/**
 * Register the numeral face (once) and resolve with the CSS family list to draw amounts with.
 * Never rejects: without the FontFace API, or if nothing could be loaded, the list still names the
 * closest faces a device may have.
 */
export function loadNumeralFont(): Promise<string> {
  if (ready) return ready;
  ready = (async () => {
    if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) return NUMERAL_STACK;
    try {
      // the device's own Impact, when it has it: nothing to download
      const local = new FontFace(NUMERAL_FAMILY, 'local("Impact")', { weight: "400", style: "normal" });
      await local.load();
      document.fonts.add(local);
      return NUMERAL_STACK;
    } catch { /* not installed here: the bundled face */ }
    try {
      const data = await import("./numeral-font-data");
      const faces = [
        new FontFace(NUMERAL_FAMILY, `url(${data.LATIN}) format("woff2")`, { weight: "400", style: "normal", unicodeRange: data.LATIN_RANGE }),
        new FontFace(NUMERAL_FAMILY, `url(${data.LATIN_EXT}) format("woff2")`, { weight: "400", style: "normal", unicodeRange: data.LATIN_EXT_RANGE }),
      ];
      await Promise.all(faces.map(face => face.load()));
      for (const face of faces) document.fonts.add(face);
    } catch { /* the stack's system faces are used */ }
    return NUMERAL_STACK;
  })();
  return ready;
}
