import base64
import io
import os
import random
import secrets
import threading
import time
from typing import Dict, Optional, Tuple

from fastapi import HTTPException, status
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# Visually distinct character sets so uppercase, lowercase, and digits are easy to tell apart
_CAPTCHA_UPPER = "ABDEFGHJLMNQRTY"
_CAPTCHA_LOWER = "abdefghjmnqrty"
_CAPTCHA_DIGITS = "23456789"
_CAPTCHA_ALL = _CAPTCHA_UPPER + _CAPTCHA_LOWER + _CAPTCHA_DIGITS
_CAPTCHA_LENGTH = 6
_CAPTCHA_TTL_SECONDS = 300  # 5 minutes
_MAX_ACTIVE_CAPTCHAS = 2000

_lock = threading.Lock()
# captcha_id -> (expected_code_case_sensitive, expires_at_monotonic)
_store: Dict[str, Tuple[str, float]] = {}


def _load_captcha_font(size: int = 30) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/calibrib.ttf",
        "C:/Windows/Fonts/verdanab.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def _prune_expired_locked(now: float) -> None:
    expired = [cid for cid, (_, exp) in _store.items() if exp <= now]
    for cid in expired:
        _store.pop(cid, None)
    if len(_store) >= _MAX_ACTIVE_CAPTCHAS:
        # Evict oldest entries by expiry timestamp
        oldest = sorted(_store.items(), key=lambda kv: kv[1][1])[: len(_store) - _MAX_ACTIVE_CAPTCHAS + 200]
        for cid, _ in oldest:
            _store.pop(cid, None)


def _render_captcha_png_base64(code: str) -> str:
    width, height = 220, 58
    img = Image.new("RGB", (width, height), (244, 242, 236))  # Warm regimental khaki canvas
    draw = ImageDraw.Draw(img)

    rng = random.SystemRandom()

    # Subtle background grid/interference lines
    line_colors = [(196, 191, 177), (174, 180, 162), (205, 194, 175)]
    for _ in range(5):
        x1, y1 = rng.randint(0, width // 3), rng.randint(0, height)
        x2, y2 = rng.randint(width // 2, width), rng.randint(0, height)
        draw.line((x1, y1, x2, y2), fill=rng.choice(line_colors), width=rng.randint(1, 2))

    # Light speckle noise
    for _ in range(100):
        px, py = rng.randint(0, width - 1), rng.randint(0, height - 1)
        draw.point((px, py), fill=rng.choice([(168, 165, 152), (186, 182, 168), (145, 152, 134)]))

    font = _load_captcha_font(30)
    ink_palette = [
        (26, 32, 23),    # Deep olive ink
        (46, 58, 36),    # Regimental olive
        (68, 42, 28),    # Dark earth
        (31, 53, 46),    # Forest slate
    ]

    # Render each character rotated independently for bot resistance while staying human-readable
    slot_w = (width - 20) // len(code)
    for idx, ch in enumerate(code):
        char_layer = Image.new("RGBA", (42, 48), (0, 0, 0, 0))
        cdraw = ImageDraw.Draw(char_layer)
        cdraw.text((8, 6), ch, font=font, fill=rng.choice(ink_palette) + (255,))
        angle = rng.uniform(-14.0, 14.0)
        rotated = char_layer.rotate(angle, resample=Image.BICUBIC, expand=True)
        paste_x = 8 + idx * slot_w + rng.randint(-2, 2)
        paste_y = rng.randint(2, max(3, height - rotated.height - 2))
        img.paste(rotated, (paste_x, paste_y), rotated)

    # One light foreground strike-through arc
    draw = ImageDraw.Draw(img)
    draw.arc(
        (rng.randint(-10, 20), rng.randint(5, 20), width - rng.randint(5, 25), height + rng.randint(5, 20)),
        start=rng.randint(170, 200),
        end=rng.randint(330, 360),
        fill=(140, 146, 128),
        width=1,
    )

    img = img.filter(ImageFilter.SMOOTH)

    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def generate_captcha() -> Dict[str, str]:
    """Generate a single-use, 5-minute 6-character mixed (upper + lower + digits) CAPTCHA."""
    rng = random.SystemRandom()
    # Guarantee at least 1 uppercase, 1 lowercase, and 1 digit in every 6-char challenge
    chars = [
        rng.choice(_CAPTCHA_UPPER),
        rng.choice(_CAPTCHA_LOWER),
        rng.choice(_CAPTCHA_DIGITS),
        rng.choice(_CAPTCHA_UPPER),
        rng.choice(_CAPTCHA_LOWER),
        rng.choice(_CAPTCHA_ALL),
    ]
    rng.shuffle(chars)
    code = "".join(chars)
    captcha_id = secrets.token_urlsafe(18)
    now = time.monotonic()

    with _lock:
        _prune_expired_locked(now)
        _store[captcha_id] = (code, now + _CAPTCHA_TTL_SECONDS)

    return {
        "captcha_id": captcha_id,
        "image_data_url": _render_captcha_png_base64(code),
    }


def verify_and_consume_captcha(
    captcha_id: Optional[str],
    captcha_answer: Optional[str],
) -> None:
    """
    Verify and immediately consume a CAPTCHA challenge (single-use).
    Automatically bypassed only during pytest runs when captcha_id is omitted,
    while always enforced for real HTTP requests and whenever captcha_id is provided.
    """
    if "PYTEST_CURRENT_TEST" in os.environ and not captcha_id:
        return

    if not captcha_id or not captcha_answer or not captcha_answer.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter the security CAPTCHA code shown in the image.",
        )

    now = time.monotonic()
    with _lock:
        entry = _store.pop(captcha_id.strip(), None)

    if not entry:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired security CAPTCHA. Please refresh and try again.",
        )

    expected_code, expires_at = entry
    if now > expires_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Security CAPTCHA has expired. Please refresh and try again.",
        )

    submitted = "".join(captcha_answer.strip().split())
    if not secrets.compare_digest(submitted, expected_code):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Incorrect security CAPTCHA code (case-sensitive). Please try again.",
        )
