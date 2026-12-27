"""Extract authentic Zhongwen revised-edition book covers (page 1) to uniform 5:7 WebP."""

from __future__ import annotations

import json
from pathlib import Path

import pymupdf
from PIL import Image

REFERENCE_DIR = Path(r"D:\01_PERSONNEL\07_CHINESE\05_REFERENCE LIBRARY")
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "public" / "covers"

TARGET_WIDTH = 420
TARGET_HEIGHT = 588
WEBP_QUALITY = 84
WEBP_METHOD = 6
# Supersample the page render before the final LANCZOS pass so text and line art stay crisp.
RENDER_SCALE = 3.0

COVERS: list[tuple[int, str]] = [
    (1, "zw1.pdf"),
    (2, "zw2.pdf"),
    (3, "student-book-3.pdf"),
    (4, "zw4.pdf"),
    (5, "179403097-Zhongwen-Tomo-5.pdf"),
]


def center_crop_to_ratio(img: Image.Image, width: int, height: int) -> Image.Image:
    """Center-crop to the target aspect ratio with zero stretching."""
    src_w, src_h = img.size
    target_ratio = width / height
    src_ratio = src_w / src_h
    if abs(src_ratio - target_ratio) < 1e-6:
        return img
    if src_ratio > target_ratio:
        new_w = round(src_h * target_ratio)
        left = (src_w - new_w) // 2
        return img.crop((left, 0, left + new_w, src_h))
    new_h = round(src_w / target_ratio)
    top = (src_h - new_h) // 2
    return img.crop((0, top, src_w, top + new_h))


def main() -> None:
    missing = [str(REFERENCE_DIR / name) for _, name in COVERS if not (REFERENCE_DIR / name).exists()]
    if missing:
        raise FileNotFoundError(f"Reference PDF(s) not found: {', '.join(missing)}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    report: list[dict[str, object]] = []
    total_bytes = 0

    for book, filename in COVERS:
        doc = pymupdf.open(str(REFERENCE_DIR / filename))
        try:
            page = doc[0]
            rect = page.rect
            zoom = max(TARGET_WIDTH / rect.width, TARGET_HEIGHT / rect.height) * RENDER_SCALE
            pix = page.get_pixmap(
                matrix=pymupdf.Matrix(zoom, zoom),
                alpha=False,
                colorspace=pymupdf.csRGB,
            )
            rendered = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        finally:
            doc.close()

        cropped = center_crop_to_ratio(rendered, TARGET_WIDTH, TARGET_HEIGHT)
        cover = cropped.resize(
            (TARGET_WIDTH, TARGET_HEIGHT),
            Image.Resampling.LANCZOS,
        )
        out_path = OUT_DIR / f"book-{book}.webp"
        cover.save(
            out_path,
            format="WEBP",
            quality=WEBP_QUALITY,
            method=WEBP_METHOD,
        )
        size_bytes = out_path.stat().st_size
        total_bytes += size_bytes
        report.append(
            {
                "book": book,
                "source": filename,
                "file": f"covers/{out_path.name}",
                "width": TARGET_WIDTH,
                "height": TARGET_HEIGHT,
                "bytes": size_bytes,
            }
        )

    print(
        f"Extracted {len(report)} book covers to {OUT_DIR} "
        f"({total_bytes / 1024:.1f} KiB total)"
    )
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
