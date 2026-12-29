#!/usr/bin/env python3
"""Retone CC0 MakeHuman textures for Joya/Joy (original characters).

Skin: luminance-preserving recolour to a warm medium-brown family
(mid ~#8A5A3B-#9C6B47). Kurti: deep teal with tonal jamdani-inspired
diamond motif + hem/neck border painted into the shift-dress UV
islands. Polo: deep green. Hair: near-black with strand detail kept.
Outputs 1024px JPEG/PNG into textures-out/.
"""
import os
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.abspath(__file__))
A = os.path.join(ROOT, "assets")
OUT = os.path.join(ROOT, "textures-out")
os.makedirs(OUT, exist_ok=True)


def load(path, size=1024):
    im = Image.open(path).convert("RGBA")
    return im.resize((size, size), Image.LANCZOS)


def recolour_skin(path, out, target_mid, strength=0.92):
    """Map each pixel's luminance onto a warm-brown ramp around target_mid,
    keeping pore/AO detail (relative luminance) and some original hue."""
    im = load(path)
    arr = np.asarray(im).astype(np.float32)
    rgb, alpha = arr[..., :3], arr[..., 3]
    lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0
    # median luminance of skin-ish pixels as the anchor
    anchor = np.median(lum[lum > 0.05]) if np.any(lum > 0.05) else 0.5
    ratio = np.clip(lum / max(anchor, 1e-3), 0.25, 1.9)
    # soft shoulder so highlights don't blow out
    ratio = ratio / (1.0 + 0.18 * np.maximum(ratio - 1.0, 0.0))
    target = np.array(target_mid, dtype=np.float32)
    mapped = target[None, None, :] * ratio[..., None] ** 0.92
    # keep a little of the original chroma (lips, blush, nails)
    orig_ratio = rgb / np.maximum(rgb.mean(axis=2, keepdims=True), 1.0)
    mapped = mapped * (1.0 - 0.35 * strength) + mapped * orig_ratio * (0.35 * strength)
    out_arr = np.dstack([np.clip(mapped, 0, 255), alpha]).astype(np.uint8)
    Image.fromarray(out_arr).convert("RGB").save(os.path.join(OUT, out), quality=88)
    print(out, "anchor", round(float(anchor), 3), "->", target_mid)


def tint_image(path, out, tint, keep_alpha=True, gamma=1.0, size=1024):
    im = load(path, size)
    arr = np.asarray(im).astype(np.float32)
    rgb, alpha = arr[..., :3], arr[..., 3]
    lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0
    # normalise so mid-grey maps to the tint colour, detail preserved
    scale = np.clip((lum / 0.45) ** gamma, 0.15, 2.2)
    mapped = np.array(tint, dtype=np.float32)[None, None, :] * scale[..., None]
    if keep_alpha and alpha.min() < 250:
        Image.fromarray(np.dstack([np.clip(mapped, 0, 255), alpha]).astype(np.uint8)).save(
            os.path.join(OUT, out))
    else:
        Image.fromarray(np.clip(mapped, 0, 255).astype(np.uint8)).save(
            os.path.join(OUT, out), quality=88)
    print(out, tint)


def kurti_texture():
    """Deep teal kurti from the shift-dress texture: fabric weave kept,
    tonal jamdani diamond motif + gold-teal border at hem and neckline.
    UV islands: front/back dress silhouettes occupy lower 80%."""
    src = os.path.join(A, "clothes/toigo_shift_dress/ShiftDress.png")
    im = load(src)
    arr = np.asarray(im).astype(np.float32)
    rgb, alpha = arr[..., :3], arr[..., 3]
    lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0
    teal = np.array([10, 68, 64], dtype=np.float32)  # deep teal
    scale = np.clip(lum / 0.16, 0.35, 2.4)  # dress islands are near-black in source
    mapped = teal[None, None, :] * scale[..., None] ** 0.8
    out = Image.fromarray(np.dstack([np.clip(mapped, 0, 255), alpha]).astype(np.uint8))
    d = ImageDraw.Draw(out, "RGBA")
    W = H = 1024
    # jamdani-inspired tonal diamonds across the dress islands
    motif = (110, 190, 175, 46)
    motif2 = (220, 185, 110, 40)
    for row, y in enumerate(range(300, 960, 44)):
        offset = 22 if row % 2 else 0
        for x in range(30 + offset, 1000, 44):
            r = 9
            d.polygon([(x, y - r), (x + r, y), (x, y + r), (x - r, y)], outline=motif, width=2)
            d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=motif2)
    # hem border (bottom of islands) + neckline band
    d.rectangle([0, 952, W, 978], fill=(10, 64, 60, 255))
    d.rectangle([0, 946, W, 952], fill=(232, 197, 120, 220))
    d.rectangle([0, 978, W, 984], fill=(232, 197, 120, 220))
    out.convert("RGB").save(os.path.join(OUT, "joya-kurti.jpg"), quality=88)
    print("joya-kurti.jpg")


def polo_texture():
    src = os.path.join(A, "clothes/namuhekam_male_polo_shirt/Polo_Base_Color.png")
    tint_image(src, "joy-polo.jpg", (15, 58, 44), keep_alpha=False, gamma=0.9)


def main():
    recolour_skin(
        os.path.join(A, "skins/cutoff3d_indian_female_enhanced/indian_skin3e.png"),
        "joya-skin.jpg", (120, 80, 58))
    recolour_skin(
        os.path.join(A, "skins/young_asian_male/young_lightskinned_male_diffuse3.png"),
        "joy-skin.jpg", (114, 76, 56))
    tint_image(os.path.join(A, "hair/long01/long01_diffuse.png"),
               "joya-hair.png", (17, 14, 13), gamma=1.1, size=768)
    # short hair: check which short style exists with diffuse
    for style in ["short02", "short01", "short03", "short04"]:
        p = os.path.join(A, f"hair/{style}/{style}_diffuse.png")
        if os.path.exists(p):
            tint_image(p, "joy-hair.png", (16, 13, 12), gamma=1.1, size=768)
            print("joy hair from", style)
            break
    kurti_texture()
    polo_texture()
    # eyes: darken red-brown iris to deep brown, keep whites clean
    from PIL import Image as _Im
    _arr = np.asarray(_Im.open(os.path.join(A, "eyes/materials/brown_eye.png"))
                      .convert("RGB").resize((512, 512), _Im.LANCZOS)).astype(np.float32)
    _iris = (_arr[..., 0] > 60) & (_arr[..., 0] > _arr[..., 1] * 1.6)
    _arr[_iris] = _arr[_iris] * np.array([0.45, 0.55, 0.7])
    _Im.fromarray(np.clip(_arr, 0, 255).astype(np.uint8)).save(
        os.path.join(OUT, "eyes-brown.jpg"), quality=90)
    # teeth/tongue at 512 (full-res PNGs were 2.4 MB of the GLB)
    for _src, _out in [("teeth/teeth_base/teeth.png", "teeth.jpg"),
                       ("tongue/tongue01/tongue01_diffuse.png", "tongue.jpg")]:
        _Im.open(os.path.join(A, _src)).convert("RGB").resize(
            (512, 512), _Im.LANCZOS).save(os.path.join(OUT, _out), quality=85)
    print("done", os.listdir(OUT))


if __name__ == "__main__":
    main()
