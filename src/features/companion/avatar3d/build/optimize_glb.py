#!/usr/bin/env python3
"""Shrink the shipped companion GLBs without Blender.

What it does (lossless structure, lossy textures only):
- Hair PNG (768x768 RGBA, ~200-300 KB of near-flat dark hair) ->
  palette PNG-8 with alpha preserved (~12-16 KB).
- Cloth JPEGs (kurti/polo 1024) -> 768 q80; skin stays 1024 q82
  (face detail), eyes/teeth/tongue re-encoded q80 at same size.
- Repacks the BIN chunk with 4-byte alignment and rewrites
  bufferView offsets; validates every accessor/image reference,
  morph target names and node names before writing.

What it cannot do: geometry + 24 morph targets are ~1.0 MB alone.
Reaching the <=1.2 MB target needs meshopt/quantisation or
decimation in the Blender build (build_characters.py) — see
docs/companion-3d-avatar.md. This script is the honest interim win.

Usage: python3 optimize_glb.py [joy|joya ...]   (default: both)
Reads/writes public/companion/3d/<name>.glb.b64 in place.
"""
import base64
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[5]
GLB_DIR = ROOT / "public" / "companion" / "3d"

# Per-image policy: (max_size, jpeg_quality). Hair handled separately.
JPEG_POLICY = {
    "skin": (1024, 82),
    "kurti": (768, 80),
    "polo": (768, 80),
}
DEFAULT_JPEG = (512, 80)


def reencode_image(name: str, mime: str, data: bytes) -> tuple[str, bytes]:
    pic = Image.open(io.BytesIO(data))
    if "hair" in name and pic.mode == "RGBA":
        quantized = pic.quantize(colors=256, method=Image.Quantize.FASTOCTREE)
        out = io.BytesIO()
        quantized.save(out, format="PNG", optimize=True)
        return "image/png", out.getvalue()
    max_size, quality = DEFAULT_JPEG
    for key, policy in JPEG_POLICY.items():
        if key in name:
            max_size, quality = policy
    pic = pic.convert("RGB")
    if max(pic.size) > max_size:
        pic = pic.resize((max_size, max_size), Image.LANCZOS)
    out = io.BytesIO()
    pic.save(out, format="JPEG", quality=quality, optimize=True, progressive=True)
    return "image/jpeg", out.getvalue()


def optimize(name: str) -> tuple[int, int]:
    path = GLB_DIR / f"{name}.glb.b64"
    raw = base64.b64decode(path.read_text())
    assert raw[:4] == b"glTF", "not a GLB"
    json_len = struct.unpack("<I", raw[12:16])[0]
    gltf = json.loads(raw[20 : 20 + json_len])
    bin_header = 20 + json_len
    bin_len = struct.unpack("<I", raw[bin_header : bin_header + 4])[0]
    bin_data = raw[bin_header + 8 : bin_header + 8 + bin_len]

    morph_names_before = [
        m.get("extras", {}).get("targetNames") for m in gltf["meshes"]
    ]
    node_names_before = [n.get("name") for n in gltf["nodes"]]

    # Replace image payloads in their bufferViews.
    replacements: dict[int, bytes] = {}
    for image in gltf.get("images", []):
        view = gltf["bufferViews"][image["bufferView"]]
        start = view.get("byteOffset", 0)
        data = bin_data[start : start + view["byteLength"]]
        mime, encoded = reencode_image(
            image.get("name", ""), image.get("mimeType", ""), data
        )
        if len(encoded) < len(data):
            replacements[image["bufferView"]] = encoded
            image["mimeType"] = mime

    # Repack BIN: every bufferView in order, 4-byte aligned.
    new_bin = bytearray()
    for idx, view in enumerate(gltf["bufferViews"]):
        start = view.get("byteOffset", 0)
        data = replacements.get(idx, bin_data[start : start + view["byteLength"]])
        while len(new_bin) % 4:
            new_bin.append(0)
        view["byteOffset"] = len(new_bin)
        view["byteLength"] = len(data)
        new_bin.extend(data)
    gltf["buffers"][0]["byteLength"] = len(new_bin)

    # Validate structure before writing anything.
    assert [m.get("extras", {}).get("targetNames") for m in gltf["meshes"]] == morph_names_before
    assert [n.get("name") for n in gltf["nodes"]] == node_names_before
    for accessor in gltf["accessors"]:
        for ref in (
            accessor.get("bufferView"),
            (accessor.get("sparse") or {}).get("indices", {}).get("bufferView"),
            (accessor.get("sparse") or {}).get("values", {}).get("bufferView"),
        ):
            if ref is not None:
                v = gltf["bufferViews"][ref]
                assert v["byteOffset"] + v["byteLength"] <= len(new_bin)
    for image in gltf.get("images", []):
        v = gltf["bufferViews"][image["bufferView"]]
        assert v["byteOffset"] + v["byteLength"] <= len(new_bin)
        Image.open(io.BytesIO(new_bin[v["byteOffset"] : v["byteOffset"] + v["byteLength"]])).verify()

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode()
    json_bytes += b" " * ((4 - len(json_bytes) % 4) % 4)
    bin_bytes = bytes(new_bin) + b"\x00" * ((4 - len(new_bin) % 4) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    out = struct.pack("<III", 0x46546C67, 2, total)
    out += struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    out += struct.pack("<II", len(bin_bytes), 0x004E4942) + bin_bytes
    assert len(out) == total
    path.write_text(base64.b64encode(out).decode())
    return len(raw), len(out)


if __name__ == "__main__":
    for name in sys.argv[1:] or ["joy", "joya"]:
        before, after = optimize(name)
        print(f"{name}: {before} -> {after} bytes decoded "
              f"({before/1e6:.2f} -> {after/1e6:.2f} MB)")
