/**
 * Screen the original media, not merely its rendered thumbnail. Commons can
 * return a JPEG thumbnail for a PDF, scanned book, SVG, or video.
 * This verifies raster format only; subject relevance still needs review.
 */
const BITMAP_MIMES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/tiff',
  'image/x-tiff', 'image/bmp', 'image/x-ms-bmp', 'image/avif',
  'image/heic', 'image/heif',
]);
const BITMAP_EXTENSION = /\.(?:jpe?g|png|webp|gif|tiff?|bmp|avif|heic|heif)$/i;
const NON_PHOTO_EXTENSION = /\.(?:pdf|djvu?|doc[xm]?|dot[xm]?|xls[xmb]?|xlt[xm]?|ppt[xm]?|pot[xm]?|pps[xm]?|od[tspg]|rtf|txt|ps|eps|svgz?|webm|mp4|og[gv]|mov|avi)(?=$|[.\/?&#:_\s-])/i;

function decoded(value) {
  let result = typeof value === 'string' ? value : '';
  // Commons titles are sometimes encoded twice when embedded in thumbnail URLs.
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(result);
      if (next === result) break;
      result = next;
    } catch {
      break;
    }
  }
  return result;
}

export function isPhotoCandidate({ title, url, descriptionurl, thumburl, mime, mediatype } = {}) {
  const originals = [title, url, descriptionurl].map(decoded).filter(Boolean);
  const thumbnail = decoded(thumburl);
  if ([...originals, thumbnail].some((value) => NON_PHOTO_EXTENSION.test(value))) return false;

  // When provided, Commons' media type and original MIME must both agree.
  if (mediatype && String(mediatype).toUpperCase() !== 'BITMAP') return false;
  if (mime) return BITMAP_MIMES.has(String(mime).split(';', 1)[0].trim().toLowerCase());

  // Wikipedia pageimages omits MIME: use the original filename/URL where
  // available. A thumbnail extension cannot override an unknown original type.
  const candidates = originals.length > 0 ? originals : [thumbnail];
  return candidates.some((value) => BITMAP_EXTENSION.test(value.split(/[?#]/, 1)[0]));
}
