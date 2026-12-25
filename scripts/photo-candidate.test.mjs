import test from 'node:test';
import assert from 'node:assert/strict';
import { isPhotoCandidate } from './lib/photo-candidate.mjs';

test('accepts original raster photos with a recognized MIME and bitmap media type', () => {
  for (const mime of ['image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'image/avif']) {
    assert.equal(isPhotoCandidate({ title: 'File:Landscape.JPG', mime, mediatype: 'BITMAP' }), true);
  }
});

test('rejects rendered documents even when their thumbnails and claimed MIME are JPEG', () => {
  for (const extension of ['pdf', 'PDF', 'djvu', 'DJV', 'doc', 'docx', 'xls', 'xlsx', 'pptx', 'odt', 'ps', 'eps', 'svg', 'svgz']) {
    assert.equal(isPhotoCandidate({
      title: `File:Scenic area.${extension}`,
      mime: 'image/jpeg', mediatype: 'BITMAP',
      thumburl: 'https://upload.wikimedia.org/thumbnail.jpg',
    }), false, extension);
  }
});

test('rejects document types concealed in encoded and double encoded thumbnail paths', () => {
  for (const path of ['Book.pdf/page1-960px-Book.pdf.jpg', 'Book%2EPDF%2Epng', 'Book%252Edjvu%252Ejpg']) {
    assert.equal(isPhotoCandidate({ thumburl: `https://upload.wikimedia.org/thumb/${path}` }), false, path);
  }
});

test('checks the original URL and description URL as well as the file title', () => {
  for (const key of ['url', 'descriptionurl']) {
    assert.equal(isPhotoCandidate({
      title: 'File:LooksLikePhoto.jpg', [key]: 'https://commons.wikimedia.org/wiki/File:Annual_report.pdf',
      mime: 'image/jpeg', mediatype: 'BITMAP',
    }), false, key);
  }
});

test('rejects document MIME, SVG, video, and non-bitmap media despite raster extensions', () => {
  for (const mime of ['application/pdf', 'image/vnd.djvu', 'image/svg+xml', 'video/webm', 'application/octet-stream']) {
    assert.equal(isPhotoCandidate({ title: 'File:Photo.jpg', mime }), false, mime);
  }
  for (const mediatype of ['DRAWING', 'MULTIPAGE', 'VIDEO', 'AUDIO', 'OFFICE']) {
    assert.equal(isPhotoCandidate({ title: 'File:Photo.jpg', mime: 'image/jpeg', mediatype }), false, mediatype);
  }
});

test('missing MIME falls back only to an allowed original raster extension', () => {
  assert.equal(isPhotoCandidate({ title: 'File:Garden.JPEG' }), true);
  assert.equal(isPhotoCandidate({ url: 'https://example.org/Garden%2EPNG?width=960' }), true);
  assert.equal(isPhotoCandidate({ title: 'File:Unknown.bin', thumburl: 'https://example.org/thumbnail.jpg' }), false);
  assert.equal(isPhotoCandidate({ thumburl: 'https://example.org/garden.jpg' }), true);
  assert.equal(isPhotoCandidate({ thumburl: 'https://example.org/unknown' }), false);
  assert.equal(isPhotoCandidate({}), false);
});

test('the actual museum registry from the reported bug cannot become a photo candidate', () => {
  assert.equal(isPhotoCandidate({
    title: 'File:2016年度全国博物馆名录.pdf',
    url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/2016%E5%B9%B4%E5%BA%A6%E5%85%A8%E5%9B%BD%E5%8D%9A%E7%89%A9%E9%A6%86%E5%90%8D%E5%BD%95.pdf',
    thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/2016年度全国博物馆名录.pdf/page1-960px-2016年度全国博物馆名录.pdf.jpg',
    mime: 'application/pdf', mediatype: 'MULTIPAGE',
  }), false);
});
