#!/usr/bin/env python3
"""Regenerate the small test images in this folder (needs Pillow >= 11, and
ffmpeg for the motion-photo video).

    python3 tests/fixtures/make_fixtures.py

All personal-looking data here is fake. The GPS position is the Eiffel Tower.
"""
import base64
import hashlib
import io
import struct
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter
from PIL.PngImagePlugin import PngInfo

HERE = Path(__file__).resolve().parent

LAT = (48.0, 51.0, 29.13)   # 48.858092 N
LON = (2.0, 17.0, 40.2)     # 2.294500 E

XMP = (
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>'
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    '<rdf:Description rdf:about="" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"'
    ' xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"'
    ' photoshop:City="Paris" xmp:CreatorTool="Fixture Maker 1.0">'
    '<dc:creator><rdf:Seq><rdf:li>Jane Doe</rdf:li></rdf:Seq></dc:creator>'
    '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
)


def picture(w=120, h=80):
    img = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(img)
    for x in range(w):
        d.line([(x, 0), (x, h)], fill=((x * 2) % 256, 120, 255 - (x * 2) % 256))
    d.ellipse([w // 3, h // 4, w // 3 + h // 2, h // 4 + h // 2], fill=(250, 220, 60))
    return img


def exif(orientation=None):
    ex = Image.Exif()
    ex[0x010F] = 'Apple'
    ex[0x0110] = 'iPhone 15 Pro'
    ex[0x0131] = '18.1'
    ex[0x0132] = '2026:11:07 18:30:12'
    ex[0x013B] = 'Jane Doe'
    if orientation:
        ex[0x0112] = orientation
    ex[0x8769] = {
        0x9003: '2026:11:07 18:30:12',
        0x9011: '+01:00',
        0xA431: 'SN-0042-TEST',
        0xA434: 'iPhone 15 Pro back camera 6.86mm f/1.78',
        0x829A: 0.01,
        0x8827: 100,
    }
    ex[0x8825] = {
        0x0001: 'N', 0x0002: LAT,
        0x0003: 'E', 0x0004: LON,
        0x0006: 35.0,
    }
    return ex


def iptc_app13():
    def ds(num, text):
        data = text.encode()
        return bytes([0x1C, 2, num]) + struct.pack('>H', len(data)) + data
    iptc = ds(90, 'Paris') + ds(80, 'Jane Doe')
    if len(iptc) % 2:
        iptc += b'\0'
    res = b'8BIM' + struct.pack('>H', 0x0404) + b'\0\0' + struct.pack('>I', len(iptc)) + iptc
    body = b'Photoshop 3.0\0' + res
    return b'\xFF\xED' + struct.pack('>H', len(body) + 2) + body


def insert_after_soi(jpeg, segment):
    return jpeg[:2] + segment + jpeg[2:]


# ---------------------------------------------------------------------------
# Hidden pictures: previews, depth and HDR maps, portrait originals, video
# ---------------------------------------------------------------------------

def scene(w=240, h=180):
    """A little house with a number sign: the sign is the 'secret' that gets cropped or covered."""
    img = Image.new('RGB', (w, h), (135, 190, 235))
    d = ImageDraw.Draw(img)
    d.rectangle([0, int(h * 0.72), w, h], fill=(90, 160, 80))
    d.ellipse([int(w * 0.75), int(h * 0.08), int(w * 0.9), int(h * 0.28)], fill=(250, 220, 60))
    d.rectangle([int(w * 0.1), int(h * 0.4), int(w * 0.45), int(h * 0.75)], fill=(200, 120, 90))
    d.polygon([(int(w * 0.07), int(h * 0.4)), (int(w * 0.275), int(h * 0.2)), (int(w * 0.48), int(h * 0.4))], fill=(120, 60, 50))
    d.rectangle([int(w * 0.22), int(h * 0.55), int(w * 0.3), int(h * 0.75)], fill=(60, 40, 30))
    d.rectangle([int(w * 0.32), int(h * 0.45), int(w * 0.44), int(h * 0.57)], fill=(255, 255, 255))
    d.text((int(w * 0.345), int(h * 0.47)), '42', fill=(0, 0, 0))
    return img


def jpeg_bytes(img, quality=88):
    out = io.BytesIO()
    img.save(out, 'JPEG', quality=quality)
    return out.getvalue()


def segment(marker, payload):
    return bytes([0xFF, marker]) + struct.pack('>H', len(payload) + 2) + payload


def tiff(ifd0, exif_ifd, thumb=None):
    """Big-endian EXIF block. Entries: (tag, value) with str -> ASCII, int -> LONG
    (SHORT for Orientation). IFD1 holds the JPEG thumbnail, as cameras write it."""
    def build(entries, start, next_ifd):
        out, data = struct.pack('>H', len(entries)), b''
        data_at = start + 2 + 12 * len(entries) + 4
        for tag, value in entries:
            if isinstance(value, str):
                raw = value.encode() + b'\0'
                if len(raw) <= 4:
                    out += struct.pack('>HHI', tag, 2, len(raw)) + raw.ljust(4, b'\0')
                else:
                    out += struct.pack('>HHII', tag, 2, len(raw), data_at + len(data))
                    data += raw + (b'\0' if len(raw) % 2 else b'')
            elif tag == 0x0112 or tag == 0x0103:
                out += struct.pack('>HHIHH', tag, 3, 1, value, 0)
            else:
                out += struct.pack('>HHII', tag, 4, 1, value)
        return out + struct.pack('>I', next_ifd) + data

    def layout(exif_at, ifd1_at, thumb_at):
        a = build(ifd0 + [(0x8769, exif_at)], 8, ifd1_at if thumb else 0)
        b = build(exif_ifd, 8 + len(a), 0)
        c = build([(0x0103, 6), (0x0201, thumb_at), (0x0202, len(thumb))], 8 + len(a) + len(b), 0) if thumb else b''
        return a, b, c

    a, b, c = layout(0, 0, 0)
    exif_at = 8 + len(a)
    ifd1_at = exif_at + len(b)
    thumb_at = ifd1_at + len(c)
    a, b, c = layout(exif_at, ifd1_at, thumb_at)
    return b'MM\0*' + struct.pack('>I', 8) + a + b + c + (thumb or b'')


def exif_segment(block):
    return segment(0xE1, b'Exif\0\0' + block)


def photoshop_thumbnail_segment(thumb, w, h):
    header = struct.pack('>IIIIIIHH', 1, w, h, (w * 24 + 31) // 32 * 4, (w * 24 + 31) // 32 * 4 * h, len(thumb), 24, 1)
    res = b'8BIM' + struct.pack('>H', 0x040C) + b'\0\0' + struct.pack('>I', len(header) + len(thumb)) + header + thumb
    if len(res) % 2:
        res += b'\0'
    return segment(0xED, b'Photoshop 3.0\0' + res)


def xmp_segment(xml):
    return segment(0xE1, b'http://ns.adobe.com/xap/1.0/\0' + xml.encode())


def wrap_xmp(attrs, body=''):
    return ('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
            '<rdf:Description rdf:about="" ' + attrs + '>' + body + '</rdf:Description></rdf:RDF></x:xmpmeta>')


DEVICE = [(0x010F, 'Apple'), (0x0110, 'iPhone 15 Pro')]


def make_video(path):
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / 'clip.mp4'
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=10', '-t', '1',
                        '-c:v', 'libx264', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
                        '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', str(out)], check=True)
        return out.read_bytes()


def hidden_pictures():
    full = scene()

    # Cropped: the photo is the right-hand part only, but the hidden previews still show the house number
    main = full.crop((120, 30, 240, 180))
    thumb = jpeg_bytes(full.resize((160, 120)), 80)
    block = tiff(DEVICE, [(0xA002, 240), (0xA003, 180)], thumb)
    data = jpeg_bytes(main)
    data = data[:2] + exif_segment(block) + photoshop_thumbnail_segment(thumb, 160, 120) + data[2:]
    (HERE / 'cropped.jpg').write_bytes(data)

    # Edited: same framing but the sign is painted over. Stored sideways (Orientation 6),
    # like most phone photos, so the preview has to be turned the same way.
    edited = full.copy()
    ImageDraw.Draw(edited).rectangle([70, 70, 115, 110], fill=(200, 120, 90))
    stored = edited.transpose(Image.Transpose.ROTATE_90)
    thumb = jpeg_bytes(full.resize((160, 120)).transpose(Image.Transpose.ROTATE_90), 80)
    block = tiff(DEVICE + [(0x0112, 6)], [(0xA002, 180), (0xA003, 240)], thumb)
    data = jpeg_bytes(stored)
    (HERE / 'edited.jpg').write_bytes(data[:2] + exif_segment(block) + data[2:])

    # Motion photo (Android format) with an HDR brightness map in a Multi-Picture index
    video = make_video(HERE / 'clip.mp4')
    gain = Image.new('L', (60, 45), 40)
    ImageDraw.Draw(gain).ellipse([42, 3, 56, 18], fill=230)
    gain_xmp = wrap_xmp('xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" hdrgm:Version="1.0" hdrgm:GainMapMax="2.0"')
    g = jpeg_bytes(gain.convert('RGB'), 85)
    gain_jpeg = g[:2] + xmp_segment(gain_xmp) + g[2:]
    container = (
        '<Container:Directory><rdf:Seq>'
        '<rdf:li rdf:parseType="Resource"><Container:Item Item:Mime="image/jpeg" Item:Semantic="Primary" Item:Length="0" Item:Padding="0"/></rdf:li>'
        '<rdf:li rdf:parseType="Resource"><Container:Item Item:Mime="image/jpeg" Item:Semantic="GainMap" Item:Length="%d"/></rdf:li>'
        '<rdf:li rdf:parseType="Resource"><Container:Item Item:Mime="video/mp4" Item:Semantic="MotionPhoto" Item:Length="%d" Item:Padding="0"/></rdf:li>'
        '</rdf:Seq></Container:Directory>') % (len(gain_jpeg), len(video))
    xml = wrap_xmp('xmlns:GCamera="http://ns.google.com/photos/1.0/camera/" xmlns:Container="http://ns.google.com/photos/1.0/container/" '
                   'xmlns:Item="http://ns.google.com/photos/1.0/container/item/" GCamera:MotionPhoto="1" '
                   'GCamera:MotionPhotoVersion="1" GCamera:MotionPhotoPresentationTimestampUs="500000"', container)
    body = jpeg_bytes(full)

    def mpf(primary_len, gain_offset):
        entries = struct.pack('>IIIHH', 0x20030000, primary_len, 0, 0, 0) + struct.pack('>IIIHH', 0, len(gain_jpeg), gain_offset, 0, 0)
        ifd = struct.pack('>H', 3) + struct.pack('>HHI4s', 0xB000, 7, 4, b'0100') + struct.pack('>HHII', 0xB001, 4, 1, 2) \
            + struct.pack('>HHII', 0xB002, 7, len(entries), 8 + 2 + 36 + 4) + struct.pack('>I', 0)
        return segment(0xE2, b'MPF\0' + b'MM\0*' + struct.pack('>I', 8) + ifd + entries)

    head = body[:2] + exif_segment(tiff([(0x010F, 'Google'), (0x0110, 'Pixel 9')], [])) + xmp_segment(xml)
    mpf_tiff_at = len(head) + 4 + 4
    primary_len = len(head) + len(mpf(0, 0)) + len(body) - 2
    primary = head + mpf(primary_len, primary_len - mpf_tiff_at) + body[2:]
    (HERE / 'motion.jpg').write_bytes(primary + gain_jpeg + video)

    # Portrait blur (Google "Lens Blur" format): the sharp original and a depth map
    # are kept as base64 inside extended XMP, split over several blocks.
    blurred = full.filter(ImageFilter.GaussianBlur(3))
    blurred.paste(full.crop((20, 35, 110, 140)), (20, 35))
    depth = Image.new('L', (120, 90), 50)
    ImageDraw.Draw(depth).rectangle([10, 20, 55, 70], fill=220)
    ext = wrap_xmp('xmlns:GImage="http://ns.google.com/photos/1.0/image/" xmlns:GDepth="http://ns.google.com/photos/1.0/depthmap/" '
                   'GImage:Data="%s" GDepth:Data="%s"' % (base64.b64encode(jpeg_bytes(full)).decode(),
                                                         base64.b64encode(jpeg_bytes(depth.convert('RGB'))).decode()))
    guid = hashlib.md5(ext.encode()).hexdigest().upper()
    preview = base64.b64encode(jpeg_bytes(blurred.resize((160, 120)), 75)).decode()
    preview = '&#xA;'.join(preview[i:i + 76] for i in range(0, len(preview), 76))
    xml = wrap_xmp('xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:xmpGImg="http://ns.adobe.com/xap/1.0/g/img/" '
                   'xmlns:xmpNote="http://ns.adobe.com/xmp/note/" xmlns:GImage="http://ns.google.com/photos/1.0/image/" '
                   'xmlns:GDepth="http://ns.google.com/photos/1.0/depthmap/" xmpNote:HasExtendedXMP="%s" '
                   'GImage:Mime="image/jpeg" GDepth:Format="RangeInverse" GDepth:Mime="image/jpeg"' % guid,
                   '<xmp:Thumbnails><rdf:Alt><rdf:li rdf:parseType="Resource"><xmpGImg:format>JPEG</xmpGImg:format>'
                   '<xmpGImg:width>160</xmpGImg:width><xmpGImg:height>120</xmpGImg:height>'
                   '<xmpGImg:image>%s</xmpGImg:image></rdf:li></rdf:Alt></xmp:Thumbnails>' % preview)
    raw = ext.encode()
    chunks = b''.join(segment(0xE1, b'http://ns.adobe.com/xmp/extension/\0' + guid.encode() + struct.pack('>II', len(raw), off) + raw[off:off + 3000])
                      for off in range(0, len(raw), 3000))
    data = jpeg_bytes(blurred)
    (HERE / 'portrait.jpg').write_bytes(data[:2] + xmp_segment(xml) + chunks + data[2:])


def main():
    # JPEG with EXIF + GPS, XMP, comment, IPTC and a fake motion-photo video at the end
    picture().save(HERE / 'gps.jpg', 'JPEG', quality=90, exif=exif(), xmp=XMP.encode(), comment=b'Taken at home')
    data = (HERE / 'gps.jpg').read_bytes()
    data = insert_after_soi(data, iptc_app13())
    data += b'\0\0\0\x18ftypmp42\0\0\0\0mp42isom' + bytes(range(256)) * 4
    (HERE / 'gps.jpg').write_bytes(data)

    # JPEG stored sideways (120x60) with Orientation=6: should display as 60x120
    img = Image.new('RGB', (120, 60), (220, 30, 30))
    ImageDraw.Draw(img).rectangle([60, 0, 120, 60], fill=(30, 30, 220))
    img.save(HERE / 'rotated.jpg', 'JPEG', quality=92, exif=exif(orientation=6))

    # PNG with text chunks, eXIf (GPS), XMP and a modification time
    info = PngInfo()
    info.add_text('Author', 'Jane Doe')
    info.add_text('Comment', 'Kitchen window')
    info.add_itxt('XML:com.adobe.xmp', XMP)
    info.add(b'tIME', struct.pack('>HBBBBB', 2026, 11, 7, 18, 30, 12))
    picture().save(HERE / 'text.png', 'PNG', pnginfo=info, exif=exif())

    # WebP with EXIF + XMP
    picture().save(HERE / 'exif.webp', 'WEBP', quality=80, exif=exif(), xmp=XMP.encode())

    # A photo with no metadata at all
    picture().save(HERE / 'plain.jpg', 'JPEG', quality=90)

    hidden_pictures()

    for p in sorted(HERE.glob('*.*')):
        if p.suffix != '.py':
            print(f'{p.name:12} {p.stat().st_size:6} bytes')


if __name__ == '__main__':
    main()
