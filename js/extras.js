/*!
 * Stripper — extras.js
 *
 * Finds the pictures and videos hidden inside a photo file, so Inspect can
 * show them: the small preview saved with the photo (which can still show
 * the picture before it was cropped or edited), bigger previews, HDR and
 * depth maps, the sharp original kept by portrait modes, and the video of a
 * motion photo. Pure functions: nothing is decoded or sent anywhere here.
 *
 * Formats: JPEG (EXIF / JFXX / Photoshop / XMP thumbnails, extended XMP,
 * Multi-Picture Format, anything appended after the image), plus the EXIF
 * thumbnail in PNG and WebP. HEIC keeps its extras in a form browsers can't
 * show, so it is not covered.
 */
(function (root, factory) {
  'use strict';
  var api = factory(typeof module === 'object' && module.exports ? require('./metadata.js') : root.StripperMeta);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StripperExtras = api;
})(typeof self !== 'undefined' ? self : this, function (Meta) {
  'use strict';

  var MIN_SIZE = 64; // ignore anything smaller: not a real picture

  // ---------------------------------------------------------------------------
  // Byte helpers
  // ---------------------------------------------------------------------------

  function matchAt(b, off, str) {
    if (off < 0 || off + str.length > b.length) return false;
    for (var i = 0; i < str.length; i++) if (b[off + i] !== str.charCodeAt(i)) return false;
    return true;
  }
  function indexOf(b, str, from, to) {
    to = Math.min(to == null ? b.length : to, b.length) - str.length;
    var c = str.charCodeAt(0);
    for (var i = Math.max(0, from || 0); i <= to; i++) if (b[i] === c && matchAt(b, i, str)) return i;
    return -1;
  }
  function u16be(b, o) { return (b[o] << 8) | b[o + 1]; }
  function u32be(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
  function utf8(b) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(b);
    var s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return s;
  }

  /** Full, untrimmed value of an XMP property (attribute or element). */
  function xmpRaw(xml, name) {
    var n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var m = new RegExp('(?:^|\\s)' + n + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(xml) ||
      new RegExp('<' + n + '(?:\\s[^>]*)?>([^<]*)</' + n + '>').exec(xml);
    return m ? (m[1] != null ? m[1] : m[2] != null ? m[2] : '') : '';
  }

  function fromBase64(str) {
    var clean = String(str).replace(/&#x?[0-9a-f]+;/gi, '').replace(/[^A-Za-z0-9+/=]/g, '');
    if (clean.length < 8) return null;
    try {
      var bin = typeof atob === 'function' ? atob(clean) : Buffer.from(clean, 'base64').toString('binary');
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // JPEG structure
  // ---------------------------------------------------------------------------

  function isJpeg(b, at) { return b[at] === 0xFF && b[at + 1] === 0xD8 && b[at + 2] === 0xFF; }

  function skipScan(b, i) {
    while (i + 1 < b.length) {
      if (b[i] === 0xFF) {
        var n = b[i + 1];
        if (n === 0x00 || (n >= 0xD0 && n <= 0xD7)) { i += 2; continue; }
        if (n === 0xFF) { i++; continue; }
        return i;
      }
      i++;
    }
    return b.length;
  }

  /**
   * Walk a JPEG's segments from its SOI at `start`. Calls visit(marker, s, e)
   * for each segment (s..e is the payload). Returns the index just after EOI,
   * or -1 if the JPEG is broken or cut off.
   */
  function walkJpeg(b, start, visit) {
    var i = start + 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xFF) return -1;
      var marker = b[i + 1];
      if (marker === 0xFF) { i++; continue; }
      if (marker === 0xD9) return i + 2;
      if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }
      var len = u16be(b, i + 2), s = i + 4, e = i + 2 + len;
      if (len < 2 || e > b.length) return -1;
      if (visit) visit(marker, s, e);
      i = marker === 0xDA ? skipScan(b, e) : e;
    }
    return -1;
  }

  /** Width, height and whether the JPEG carries its own rotation flag. */
  function jpegInfo(b) {
    var info = { width: 0, height: 0, ownOrientation: false };
    walkJpeg(b, 0, function (marker, s, e) {
      if (!info.width && marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC && e - s >= 5) {
        info.height = u16be(b, s + 1);
        info.width = u16be(b, s + 3);
      } else if (marker === 0xE1 && matchAt(b, s, 'Exif\0')) {
        var t = Meta.parseTiff(b, s + 6, e);
        var o = t && t.ifd0.get(0x0112);
        if (o && Array.isArray(o.value) && o.value[0] > 1) info.ownOrientation = true;
      }
    });
    return info;
  }

  function pngSize(b) {
    return matchAt(b, 12, 'IHDR') ? { width: u32be(b, 16), height: u32be(b, 20), ownOrientation: false } : { width: 0, height: 0, ownOrientation: false };
  }

  // ---------------------------------------------------------------------------
  // What each hidden item is, in plain words
  // ---------------------------------------------------------------------------

  var KINDS = {
    thumbnail: { label: 'Hidden preview', note: 'A small copy saved with the photo.' },
    preview: { label: 'Bigger hidden preview', note: 'A larger copy saved with the photo.' },
    editor: { label: 'Editing app preview', note: 'A small copy saved by an editing app.' },
    photoshop: { label: 'Photoshop preview', note: 'A small copy saved by Photoshop.' },
    original: { label: 'Original before the blur', note: 'The sharp picture, kept so the portrait blur can be changed later.' },
    depth: { label: 'Depth map', note: 'How far away each part of the scene was: lighter is closer.' },
    confidence: { label: 'Depth confidence map', note: 'How sure the phone was about the depth map.' },
    gainmap: { label: 'HDR brightness map', note: 'Tells HDR screens which parts of the photo to brighten.' },
    matte: { label: 'Cut-out mask', note: 'The outline of a person or object, used for portrait effects.' },
    view: { label: 'Extra view', note: 'Another frame or angle of the same scene.' },
    image: { label: 'Extra picture', note: 'Another picture stored inside this file.' },
    video: { label: 'Motion photo video', note: 'The moments just before and after the photo.' }
  };

  var ORDER = ['thumbnail', 'preview', 'photoshop', 'editor', 'original', 'video', 'view', 'image', 'depth', 'confidence', 'matte', 'gainmap'];

  var SEMANTICS = { gainmap: 'gainmap', depth: 'depth', confidence: 'confidence', motionphoto: 'video', original: 'original' };

  function guessKind(b, start, end) {
    var to = Math.min(end, start + 65536);
    if (indexOf(b, 'hdrgm', start, to) >= 0 || indexOf(b, 'HDRGainMap', start, to) >= 0 || indexOf(b, 'hdrgainmap', start, to) >= 0) return 'gainmap';
    if (indexOf(b, 'atte', start, to) >= 0 && (indexOf(b, 'portraiteffectsmatte', start, to) >= 0 || indexOf(b, 'semanticsegmentation', start, to) >= 0)) return 'matte';
    if (indexOf(b, 'depth', start, to) >= 0 || indexOf(b, 'Depth', start, to) >= 0) return 'depth';
    return null;
  }

  function mvhdDuration(b, start, end) {
    // top-level boxes → moov → mvhd
    for (var p = start; p + 8 <= end;) {
      var size = u32be(b, p);
      if (size < 8 || p + size > end) break;
      if (matchAt(b, p + 4, 'moov')) {
        for (var q = p + 8; q + 8 <= p + size;) {
          var s2 = u32be(b, q);
          if (s2 < 8) break;
          if (matchAt(b, q + 4, 'mvhd')) {
            var v = b[q + 8];
            var scale = v === 1 ? u32be(b, q + 28) : u32be(b, q + 20);
            var dur = v === 1 ? u32be(b, q + 32) * 4294967296 + u32be(b, q + 36) : u32be(b, q + 24);
            return scale ? dur / scale : null;
          }
          q += s2;
        }
      }
      p += size;
    }
    return null;
  }

  /** End of an ISO media file (MP4, MOV, HEIC) starting at `start`, and whether it has a movie box. */
  function walkBoxes(b, start) {
    var p = start, hasMoov = false;
    while (p + 8 <= b.length) {
      var size = u32be(b, p), type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
      if (!/^[\x20-\x7E]{4}$/.test(type)) break;
      if (size === 1) {
        if (p + 16 > b.length) break;
        size = u32be(b, p + 8) * 4294967296 + u32be(b, p + 12);
      } else if (size === 0) {
        size = b.length - p;
      }
      if (size < 8) break;
      if (type === 'moov') hasMoov = true;
      if (p + size > b.length) { p = b.length; break; }
      p += size;
    }
    return { end: p, hasMoov: hasMoov };
  }

  // ---------------------------------------------------------------------------
  // Extraction
  // ---------------------------------------------------------------------------

  function makeItem(kind, bytes, mime, source, extra) {
    var it = {
      kind: kind,
      label: KINDS[kind].label,
      note: KINDS[kind].note,
      mime: mime,
      bytes: bytes,
      size: bytes.length,
      source: source,
      width: 0,
      height: 0,
      ownOrientation: false,
      duration: null,
      compare: kind === 'thumbnail' || kind === 'preview' || kind === 'editor' || kind === 'photoshop'
    };
    if (mime === 'image/jpeg') {
      var info = jpegInfo(bytes);
      it.width = info.width; it.height = info.height; it.ownOrientation = info.ownOrientation;
    } else if (mime === 'image/png') {
      var p = pngSize(bytes);
      it.width = p.width; it.height = p.height;
    }
    if (extra) Object.keys(extra).forEach(function (k) { it[k] = extra[k]; });
    return it;
  }

  function sniffImage(bytes) {
    if (isJpeg(bytes, 0)) return 'image/jpeg';
    if (matchAt(bytes, 1, 'PNG')) return 'image/png';
    if (matchAt(bytes, 0, 'RIFF') && matchAt(bytes, 8, 'WEBP')) return 'image/webp';
    return null;
  }

  /** EXIF thumbnail from a TIFF block at b[start..end). */
  function exifThumbnail(b, start, end, out) {
    var t = Meta.parseTiff(b, start, end);
    if (!t) return;
    var off = t.ifd1.get(0x0201), len = t.ifd1.get(0x0202);
    off = off && Array.isArray(off.value) ? off.value[0] : 0;
    len = len && Array.isArray(len.value) ? len.value[0] : 0;
    if (!off || len < MIN_SIZE || start + off + len > end) return;
    var bytes = b.subarray(start + off, start + off + len);
    if (isJpeg(bytes, 0)) out.push(makeItem('thumbnail', bytes, 'image/jpeg', 'EXIF'));
  }

  function photoshopThumbnails(b, start, end, out) {
    var i = start;
    while (i + 12 <= end && matchAt(b, i, '8BIM')) {
      var id = u16be(b, i + 4);
      var p = i + 6, nameLen = b[p];
      p += 1 + nameLen;
      if ((1 + nameLen) % 2) p++;
      if (p + 4 > end) break;
      var size = u32be(b, p);
      p += 4;
      if ((id === 0x040C || id === 0x0409) && size > 28 + MIN_SIZE && p + size <= end && u32be(b, p) === 1) {
        var bytes = b.subarray(p + 28, p + size);
        if (isJpeg(bytes, 0)) out.push(makeItem('photoshop', bytes, 'image/jpeg', 'Photoshop'));
      }
      i = p + size + (size % 2);
    }
  }

  function xmpPictures(xml, out, source) {
    if (!xml) return;
    var re = /xmpGImg:image(?:="([^"]+)"|>([^<]+)<)/g, m;
    while ((m = re.exec(xml))) {
      var bytes = fromBase64(m[1] || m[2]);
      var mime = bytes && sniffImage(bytes);
      if (mime && bytes.length >= MIN_SIZE) out.push(makeItem('editor', bytes, mime, source));
    }
    [['GImage', 'original'], ['GDepth', 'depth']].forEach(function (pair) {
      var data = xmpRaw(xml, pair[0] + ':Data');
      var bytes = data && fromBase64(data);
      var mime = bytes && sniffImage(bytes);
      if (mime && bytes.length >= MIN_SIZE) out.push(makeItem(pair[1], bytes, mime, source));
      var conf = pair[0] === 'GDepth' && xmpRaw(xml, 'GDepth:Confidence');
      var cb = conf && fromBase64(conf);
      if (cb && sniffImage(cb) && cb.length >= MIN_SIZE) out.push(makeItem('confidence', cb, sniffImage(cb), source));
    });
  }

  /** Item:Semantic values of the Google container directory, in order, without the primary. */
  function containerSemantics(xml) {
    var list = [], re = /Item:Semantic=["']([^"']+)["']|<Item:Semantic>([^<]+)</g, m;
    while ((m = re.exec(xml || ''))) list.push((m[1] || m[2]).toLowerCase());
    if (list[0] === 'primary') list.shift();
    return list;
  }

  function mpfEntries(b, s, e) {
    // s..e: payload after "MPF\0" (a TIFF structure)
    var le = b[s] === 0x49;
    var u16 = function (o) { return le ? b[s + o] | (b[s + o + 1] << 8) : u16be(b, s + o); };
    var u32 = function (o) { return le ? (b[s + o] | (b[s + o + 1] << 8) | (b[s + o + 2] << 16) | (b[s + o + 3] << 24)) >>> 0 : u32be(b, s + o); };
    var len = e - s;
    if (len < 8 || u16(2) !== 42) return [];
    var ifd = u32(4);
    if (ifd + 2 > len) return [];
    var n = u16(ifd), list = [];
    for (var i = 0; i < n && ifd + 2 + i * 12 + 12 <= len; i++) {
      var ent = ifd + 2 + i * 12;
      if (u16(ent) !== 0xB002) continue;
      var count = u32(ent + 4), at = count <= 4 ? ent + 8 : u32(ent + 8);
      for (var k = 0; k + 16 <= count && at + k + 16 <= len; k += 16) {
        list.push({ type: u32(at + k) & 0xFFFFFF, size: u32(at + k + 4), offset: u32(at + k + 8) });
      }
    }
    // offsets are counted from the start of the MPF TIFF header; the first image is the photo itself
    return list.map(function (x) { return { type: x.type, size: x.size, start: x.offset ? s + x.offset : 0 }; });
  }

  function mpfKind(type) {
    if (type === 0x010001 || type === 0x010002) return 'preview';
    if (type === 0x020001 || type === 0x020002 || type === 0x020003) return 'view';
    return null;
  }

  function extractJpeg(b, out) {
    var exif = null, xmp = '', ext = {}, mpf = [];
    var primaryEnd = walkJpeg(b, 0, function (marker, s, e) {
      if (marker === 0xE0 && matchAt(b, s, 'JFXX\0') && b[s + 5] === 0x10 && e - s - 6 >= MIN_SIZE) {
        var jfxx = b.subarray(s + 6, e);
        if (isJpeg(jfxx, 0)) out.push(makeItem('thumbnail', jfxx, 'image/jpeg', 'JFXX'));
      } else if (marker === 0xE1 && matchAt(b, s, 'Exif\0')) {
        if (!exif) exif = [s + 6, e];
      } else if (marker === 0xE1 && matchAt(b, s, 'http://ns.adobe.com/xap/1.0/\0')) {
        xmp += utf8(b.subarray(s + 29, e));
      } else if (marker === 0xE1 && matchAt(b, s, 'http://ns.adobe.com/xmp/extension/\0') && e - s > 75) {
        var p = s + 35, guid = String.fromCharCode.apply(null, b.subarray(p, p + 32));
        var full = u32be(b, p + 32), off = u32be(b, p + 36), chunk = b.subarray(p + 40, e);
        if (full > 0 && full < 64 * 1024 * 1024 && off + chunk.length <= full) {
          if (!ext[guid]) ext[guid] = new Uint8Array(full);
          if (ext[guid].length === full) ext[guid].set(chunk, off);
        }
      } else if (marker === 0xE2 && matchAt(b, s, 'MPF\0')) {
        mpf = mpfEntries(b, s + 4, e);
      } else if (marker === 0xED && matchAt(b, s, 'Photoshop 3.0\0')) {
        photoshopThumbnails(b, s + 14, e, out);
      }
    });

    if (exif) exifThumbnail(b, exif[0], exif[1], out);
    xmpPictures(xmp, out, 'XMP');
    var wanted = xmpRaw(xmp, 'xmpNote:HasExtendedXMP');
    Object.keys(ext).forEach(function (guid) {
      if (!wanted || wanted === guid || Object.keys(ext).length === 1) xmpPictures(utf8(ext[guid]), out, 'Extended XMP');
    });

    if (primaryEnd < 0) return; // cut off: nothing after it can be trusted
    var semantics = containerSemantics(xmp);
    var covered = [];

    function semanticKind() { return SEMANTICS[semantics.shift()] || null; }

    // Multi-Picture Format: an index of extra pictures appended after the photo
    mpf.forEach(function (entry) {
      if (!entry.start || entry.size < MIN_SIZE || entry.start + entry.size > b.length || !isJpeg(b, entry.start)) return;
      var end = entry.start + entry.size;
      var kind = mpfKind(entry.type) || guessKind(b, entry.start, end) || 'image';
      out.push(makeItem(kind, b.subarray(entry.start, end), 'image/jpeg', 'Multi-picture index'));
      covered.push([entry.start, end]);
    });

    // Anything else appended after the end of the photo
    var p = primaryEnd;
    while (p < b.length) {
      var hit = null;
      for (var c = 0; c < covered.length; c++) if (p >= covered[c][0] && p < covered[c][1]) hit = covered[c];
      if (hit) { semanticKind(); p = hit[1]; continue; }
      if (isJpeg(b, p)) {
        var end = walkJpeg(b, p);
        if (end > p) {
          var kind = semanticKind();
          if (kind === 'video') kind = null;
          out.push(makeItem(kind || guessKind(b, p, end) || 'image', b.subarray(p, end), 'image/jpeg', 'After the photo'));
          p = end;
          continue;
        }
      } else if (matchAt(b, p + 4, 'ftyp')) {
        var box = walkBoxes(b, p), brand = String.fromCharCode(b[p + 8], b[p + 9], b[p + 10], b[p + 11]);
        if (/^(heic|heix|mif1|msf1|avif)$/.test(brand)) {
          out.push(makeItem('image', b.subarray(p, box.end), brand === 'avif' ? 'image/avif' : 'image/heic', 'After the photo'));
          semanticKind();
          p = box.end;
          continue;
        }
        if (box.hasMoov) {
          semanticKind();
          var bytes = b.subarray(p, box.end);
          out.push(makeItem('video', bytes, brand === 'qt  ' ? 'video/quicktime' : 'video/mp4', 'After the photo',
            { duration: mvhdDuration(bytes, 0, bytes.length) }));
          p = box.end;
          continue;
        }
      }
      // look for the next JPEG or video start
      var next = -1;
      for (var i = p + 1; i + 8 <= b.length; i++) {
        if (b[i] === 0xFF && b[i + 1] === 0xD8 && b[i + 2] === 0xFF) { next = i; break; }
        if (b[i] === 0x66 && i - 4 > p && matchAt(b, i, 'ftyp')) { next = i - 4; break; }
      }
      if (next <= p) break;
      p = next;
    }
  }

  function extractPng(b, out) {
    for (var p = 8; p + 12 <= b.length;) {
      var len = u32be(b, p);
      if (p + 12 + len > b.length) break;
      if (matchAt(b, p + 4, 'eXIf')) exifThumbnail(b, p + 8, p + 8 + len, out);
      if (matchAt(b, p + 4, 'IEND')) break;
      p += 12 + len;
    }
  }

  function extractWebp(b, out) {
    for (var p = 12; p + 8 <= b.length;) {
      var len = b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24);
      if (len < 0 || p + 8 + len > b.length) break;
      if (matchAt(b, p, 'EXIF')) {
        var s = p + 8 + (matchAt(b, p + 8, 'Exif\0\0') ? 6 : 0);
        exifThumbnail(b, s, p + 8 + len, out);
      }
      p += 8 + len + (len % 2);
    }
  }

  /**
   * List the pictures and videos hidden in a photo file. Never throws.
   * Each item: { kind, label, note, mime, bytes, size, source, width, height,
   *   ownOrientation, duration, compare }.
   * `compare` marks previews that should look like the photo itself.
   */
  function extract(bytes) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var out = [];
    try {
      var format = Meta.detectFormat(b);
      if (format === 'jpeg') extractJpeg(b, out);
      else if (format === 'png') extractPng(b, out);
      else if (format === 'webp') extractWebp(b, out);
    } catch (err) {
      // malformed file: keep what was found so far
    }
    // most telling first: previews (which may show the uncropped photo), then video, then the rest
    return out.map(function (x, i) { return [ORDER.indexOf(x.kind), i, x]; })
      .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; })
      .map(function (a) { return a[2]; });
  }

  return { extract: extract, KINDS: KINDS };
});
