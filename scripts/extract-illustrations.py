"""Extract verified RGB scene illustrations from Zhongwen Book 5 PDF to WebP."""

from __future__ import annotations

import json
from io import BytesIO
from pathlib import Path
from typing import Tuple

import pymupdf
from PIL import Image, ImageChops

PDF_PATH = Path(r"D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY\179403097-Zhongwen-Tomo-5.pdf")
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "public" / "illustrations"

MAX_SIDE = 760
WEBP_QUALITY = 84
WEBP_METHOD = 6
WHITE_TRIM_THRESHOLD = 248
MIN_TRIM_PX = 6

# (filename, xref)
PLATES: list[tuple[str, int]] = [
    ("lesson-1-main.webp", 125),
    ("lesson-1-reading.webp", 177),
    ("lesson-2-main.webp", 182),
    ("lesson-2-reading.webp", 218),
    ("lesson-3-main.webp", 228),
    ("lesson-3-reading.webp", 262),
    ("lesson-4-main.webp", 293),
    ("lesson-4-reading.webp", 333),
    ("lesson-5-main.webp", 342),
    ("lesson-5-reading.webp", 379),
    ("lesson-6-main.webp", 387),
    ("lesson-6-main-2.webp", 392),
    ("lesson-6-reading.webp", 421),
    ("lesson-7-main.webp", 443),
    ("lesson-7-main-2.webp", 448),
    ("lesson-7-reading.webp", 466),
    ("lesson-7-reading-2.webp", 471),
    ("lesson-8-main.webp", 480),
    ("lesson-8-reading.webp", 524),
    ("lesson-9-main.webp", 530),
    ("lesson-9-reading.webp", 573),
    ("lesson-10-main.webp", 598),
    ("lesson-10-reading.webp", 640),
    ("lesson-11-main.webp", 649),
    ("lesson-11-reading.webp", 689),
    ("lesson-12-main.webp", 700),
    ("lesson-12-reading.webp", 742),
]


def trim_uniform_white_margin(img: Image.Image) -> Image.Image:
    """Trim pure/near-white outer margin only when > MIN_TRIM_PX on a side."""
    w, h = img.size
    # Create binary mask where non-white pixels are 255
    white_bg = Image.new("RGB", (w, h), (255, 255, 255))
    diff = ImageChops.difference(img, white_bg).convert("L")
    mask = diff.point(lambda px: 255 if px > (255 - WHITE_TRIM_THRESHOLD) else 0)
    bbox = mask.getbbox()
    if bbox is None:
        return img

    left, top, right, bottom = bbox
    pad_left = left if left > MIN_TRIM_PX else 0
    pad_top = top if top > MIN_TRIM_PX else 0
    pad_right = w - right if (w - right) > MIN_TRIM_PX else 0
    pad_bottom = h - bottom if (h - bottom) > MIN_TRIM_PX else 0

    if pad_left == 0 and pad_top == 0 and pad_right == 0 and pad_bottom == 0:
        return img

    crop_box = (pad_left, pad_top, w - pad_right, h - pad_bottom)
    if crop_box[2] - crop_box[0] < 64 or crop_box[3] - crop_box[1] < 64:
        return img
    return img.crop(crop_box)


def resize_max_side(img: Image.Image, max_side: int) -> Image.Image:
    w, h = img.size
    longest = max(w, h)
    if longest <= max_side:
        return img
    scale = max_side / longest
    new_size: Tuple[int, int] = (max(1, round(w * scale)), max(1, round(h * scale)))
    return img.resize(new_size, Image.Resampling.LANCZOS)


def main() -> None:
    if not PDF_PATH.exists():
        raise FileNotFoundError(f"Reference PDF not found: {PDF_PATH}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(str(PDF_PATH))
    report: list[dict[str, object]] = []
    total_bytes = 0

    try:
        for filename, xref in PLATES:
            raw = doc.extract_image(xref)
            if not raw or not raw.get("image"):
                raise RuntimeError(f"Failed to extract xref {xref} for {filename}")

            with Image.open(BytesIO(raw["image"])) as src_img:
                rgb = src_img.convert("RGB")
                trimmed = trim_uniform_white_margin(rgb)
                resized = resize_max_side(trimmed, MAX_SIDE)
                out_path = OUT_DIR / filename
                resized.save(
                    out_path,
                    format="WEBP",
                    quality=WEBP_QUALITY,
                    method=WEBP_METHOD,
                )
                size_bytes = out_path.stat().st_size
                total_bytes += size_bytes
                w, h = resized.size
                orientation = "portrait" if h >= w else "landscape"
                report.append(
                    {
                        "file": filename,
                        "xref": xref,
                        "srcSize": [src_img.width, src_img.height],
                        "width": w,
                        "height": h,
                        "orientation": orientation,
                        "bytes": size_bytes,
                    }
                )
    finally:
        doc.close()

    print(f"Extracted {len(report)} illustrations to {OUT_DIR} ({total_bytes / 1024:.1f} KiB total)")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
