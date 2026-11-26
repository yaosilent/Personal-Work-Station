"""生成 Study Desk 的 PWA 图标。

不依赖外部素材，直接几何绘制；4x 超采样保证边缘干净。
用法：python scripts/generate-icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "icons"
SCALE = 4

GREEN = (47, 93, 80, 255)
GREEN_DARK = (37, 74, 64, 255)
CREAM = (247, 243, 234, 255)
AMBER = (224, 164, 88, 255)


def rounded_background(size: int, radius_ratio: float = 0.22) -> Image.Image:
    image = Image.new("RGBA", (size * SCALE, size * SCALE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle(
        (0, 0, size * SCALE - 1, size * SCALE - 1),
        radius=int(size * SCALE * radius_ratio),
        fill=GREEN,
    )
    return image


def draw_mark(image: Image.Image, size: int, mark_ratio: float) -> None:
    """画一本摊开的书 + 一枚书签点。mark_ratio 控制图形占画布比例。"""
    draw = ImageDraw.Draw(image)
    canvas = size * SCALE
    mark = canvas * mark_ratio
    left = (canvas - mark) / 2
    top = (canvas - mark) / 2
    right = left + mark
    bottom = top + mark

    center_x = canvas / 2
    spine_w = mark * 0.045
    page_top = top + mark * 0.16
    page_bottom = bottom - mark * 0.16
    outer_pad = mark * 0.08

    # 左右两页：外缘略低、内缘贴书脊，形成摊开的角度。
    left_page = [
        (left + outer_pad, page_top + mark * 0.06),
        (center_x - spine_w, page_top),
        (center_x - spine_w, page_bottom),
        (left + outer_pad, page_bottom - mark * 0.05),
    ]
    right_page = [
        (center_x + spine_w, page_top),
        (right - outer_pad, page_top + mark * 0.06),
        (right - outer_pad, page_bottom - mark * 0.05),
        (center_x + spine_w, page_bottom),
    ]
    draw.polygon(left_page, fill=CREAM)
    draw.polygon(right_page, fill=CREAM)

    # 书脊阴影
    draw.rectangle(
        (center_x - spine_w, page_top, center_x + spine_w, page_bottom),
        fill=GREEN_DARK,
    )

    # 页面横线：只画在外侧 60% 区域，保留中心留白。
    line_color = (47, 93, 80, 80)
    line_w = max(1, int(mark * 0.012))
    for index in range(3):
        y = page_top + mark * (0.28 + index * 0.14)
        draw.line(
            (left + mark * 0.18, y, left + mark * 0.4, y + mark * 0.01),
            fill=line_color,
            width=line_w,
        )
        draw.line(
            (right - mark * 0.4, y + mark * 0.01, right - mark * 0.14, y),
            fill=line_color,
            width=line_w,
        )

    # 书签圆点：琥珀色，作为唯一强调色。
    dot_r = mark * 0.075
    draw.ellipse(
        (right - mark * 0.22 - dot_r, top + mark * 0.12 - dot_r,
         right - mark * 0.22 + dot_r, top + mark * 0.12 + dot_r),
        fill=AMBER,
    )


def export_icon(size: int, name: str, *, maskable: bool = False) -> None:
    if maskable:
        # maskable 需要全铺背景，安全区内的图形缩到 58%。
        image = Image.new("RGBA", (size * SCALE, size * SCALE), GREEN)
        draw_mark(image, size, 0.58)
    else:
        image = rounded_background(size)
        draw_mark(image, size, 0.72)
    image.resize((size, size), Image.LANCZOS).save(OUT / name, optimize=True)
    print(f"wrote public/icons/{name}")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    export_icon(192, "icon-192.png")
    export_icon(512, "icon-512.png")
    export_icon(512, "icon-maskable-512.png", maskable=True)
    export_icon(180, "apple-touch-icon.png")

    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Study Desk">
  <rect width="512" height="512" rx="112" fill="#2f5d50"/>
  <path d="M120 148c48-14 100-10 136 18v216c-36-28-88-32-136-18z" fill="#f7f3ea"/>
  <path d="M392 148c-48-14-100-10-136 18v216c36-28 88-32 136-18z" fill="#f7f3ea"/>
  <rect x="247" y="166" width="18" height="216" fill="#254a40"/>
  <circle cx="352" cy="164" r="26" fill="#e0a458"/>
</svg>
"""
    (OUT / "icon.svg").write_text(svg, encoding="utf-8")
    print("wrote public/icons/icon.svg")


if __name__ == "__main__":
    main()
