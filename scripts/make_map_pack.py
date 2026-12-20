"""Build a Drive Planner map pack from OS VectorMap District (or any BNG GeoTIFF with 2.5 m pixels).

  Plain sample pack (for the built-in demo, public area only):
    python3 scripts/make_map_pack.py --zip vmdras_nn.zip --bbox 250500 701500 255500 706000 \
        --name "Sample: Achray Forest" --out public/maps/demo

  Encrypted pack for a real shoot (import it in the app; the passphrase is asked for there):
    python3 scripts/make_map_pack.py --zip vmdras_xx.zip --bbox E0 N0 E1 N1 --name "My shoot" \
        --encrypt --out myshoot.dpmap

Needs Pillow; --encrypt also needs `cryptography`. Data: OS OpenData, Open Government Licence.
"""
import argparse, base64, getpass, io, json, math, os, re, sys, zipfile
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ATTRIBUTION = 'Contains OS data &copy; Crown copyright and database right 2026'
TILE = 256

def tiles_in_zip(z):
    out = {}
    for name in z.namelist():
        m = re.search(r'/([A-Z]{2})(\d)(\d)\.tif$', name, re.I)
        if m:
            out[name] = m.groups()
    return out

def georef(im):
    tie = im.tag_v2.get(33922); scale = im.tag_v2.get(33550)
    if not tie or not scale:
        sys.exit('GeoTIFF has no georeferencing tags')
    return tie[3], tie[4], scale[0]  # top-left easting, northing, metres per pixel

def mosaic(zpath, bbox):
    e0, n0, e1, n1 = bbox
    z = zipfile.ZipFile(zpath)
    parts, mpp = [], None
    for name in tiles_in_zip(z):
        im = Image.open(io.BytesIO(z.read(name)))
        x0, y0, m = georef(im)
        w, h = im.size
        if x0 + w * m <= e0 or x0 >= e1 or y0 - h * m >= n1 or y0 <= n0:
            continue
        mpp = mpp or m
        if m != mpp:
            sys.exit('mixed resolutions')
        parts.append((im.convert('RGB'), x0, y0))
    if not parts:
        sys.exit('bbox not covered by this download')
    W, H = round((e1 - e0) / mpp), round((n1 - n0) / mpp)
    canvas = Image.new('RGB', (W, H), (255, 255, 255))
    for im, x0, y0 in parts:
        canvas.paste(im, (round((x0 - e0) / mpp), round((n1 - y0) / mpp)))
    return canvas, mpp

def pyramid(img, min_side=400):
    levels = [img]
    while min(levels[0].size) > min_side * 2:
        a = levels[0]
        levels.insert(0, a.resize((math.ceil(a.width / 2), math.ceil(a.height / 2)), Image.LANCZOS))
    return levels  # index = level, last = native

def tile_pngs(levels):
    for z, im in enumerate(levels):
        for y in range(math.ceil(im.height / TILE)):
            for x in range(math.ceil(im.width / TILE)):
                t = Image.new('RGB', (TILE, TILE), (255, 255, 255))
                t.paste(im.crop((x * TILE, y * TILE, min((x + 1) * TILE, im.width), min((y + 1) * TILE, im.height))), (0, 0))
                buf = io.BytesIO()
                t.quantize(colors=128, method=Image.MEDIANCUT).save(buf, 'PNG', optimize=True)
                yield f'{z}/{x}/{y}', buf.getvalue()

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--zip', required=True); ap.add_argument('--bbox', nargs=4, type=int, required=True, metavar=('E0', 'N0', 'E1', 'N1'))
    ap.add_argument('--name', required=True); ap.add_argument('--note', default='')
    ap.add_argument('--out', required=True); ap.add_argument('--encrypt', action='store_true')
    ap.add_argument('--passphrase-env', help='read the pack passphrase from this environment variable (for automation)')
    a = ap.parse_args()
    e0, n0, e1, n1 = a.bbox
    if not (e0 < e1 and n0 < n1) or (e1 - e0) * (n1 - n0) > 15_000 * 15_000:
        sys.exit('bbox must be a box no bigger than 15 x 15 km')
    img, mpp = mosaic(a.zip, a.bbox)
    levels = pyramid(img)
    tiles = dict(tile_pngs(levels))
    meta = {'v': 1, 'name': a.name, 'attribution': ATTRIBUTION, 'note': a.note, 'bbox': [e0, n0, e1, n1],
            'mpp': mpp, 'levels': len(levels), 'tileSize': TILE, 'tiles': sorted(tiles)}
    if not a.encrypt:
        for k, png in tiles.items():
            p = os.path.join(a.out, k + '.png'); os.makedirs(os.path.dirname(p), exist_ok=True)
            open(p, 'wb').write(png)
        json.dump(meta, open(os.path.join(a.out, 'pack.json'), 'w'), indent=1)
        print(f'{len(tiles)} tiles, {len(levels)} levels, {sum(map(len, tiles.values())) // 1024} KiB -> {a.out}')
        return
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    import hashlib
    if a.passphrase_env:
        pw = os.environ.get(a.passphrase_env, '')
        if len(pw) < 12:
            sys.exit('passphrase too short')
    else:
        pw = getpass.getpass('Map pack passphrase (12+ characters): ')
    if len(pw) < 12 or (not a.passphrase_env and pw != getpass.getpass('Repeat: ')):
        sys.exit('passphrase too short or does not match')
    salt, iv, it = os.urandom(16), os.urandom(12), 600_000
    key = hashlib.pbkdf2_hmac('sha256', pw.encode(), salt, it, 32)
    body = json.dumps({'meta': meta, 'tiles': {k: base64.b64encode(v).decode() for k, v in tiles.items()}}).encode()
    ct = AESGCM(key).encrypt(iv, body, b'drive-planner|map|v1')
    b = lambda x: base64.b64encode(x).decode()
    json.dump({'format': 'drive-planner-map-pack', 'v': 1, 'params': {'kdf': 'PBKDF2-SHA256', 'iterations': it, 'salt': b(salt)},
               'iv': b(iv), 'ct': b(ct)}, open(a.out, 'w'))
    print(f'encrypted pack: {len(tiles)} tiles, {os.path.getsize(a.out) // 1024} KiB -> {a.out}')

if __name__ == '__main__':
    main()
