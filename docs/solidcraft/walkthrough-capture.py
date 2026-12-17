"""Capture the real Studio Electron window's content using its local CDP endpoint."""
import argparse
import asyncio
import base64
import json
from pathlib import Path
import time

from playwright.async_api import async_playwright


async def capture(out: Path, endpoint: str) -> None:
    out.mkdir(parents=True)
    async with async_playwright() as playwright:
        browser = await playwright.chromium.connect_over_cdp(endpoint)
        page = next(
            page for context in browser.contexts for page in context.pages
            if page.url.startswith("t3code-dev:")
        )
        session = await page.context.new_cdp_session(page)
        start = time.time()
        (out / "start").write_text(str(start))
        number = 0

        async def frame(event):
            nonlocal number
            number += 1
            (out / f"{number:06}.jpg").write_bytes(base64.b64decode(event["data"]))
            with (out / "frames.jsonl").open("a") as log:
                log.write(json.dumps({"n": number, "t": time.time() - start}) + "\n")
            await session.send("Page.screencastFrameAck", {"sessionId": event["sessionId"]})

        session.on("Page.screencastFrame", frame)
        await session.send("Page.startScreencast", {
            "format": "jpeg", "quality": 85, "maxWidth": 1600,
            "maxHeight": 1200, "everyNthFrame": 2,
        })
        try:
            while not (out / "stop").exists():
                await asyncio.sleep(0.2)
        finally:
            await session.send("Page.stopScreencast")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New folder for the screencast")
    parser.add_argument("--endpoint", default="http://127.0.0.1:9347")
    args = parser.parse_args()
    asyncio.run(capture(args.output, args.endpoint))
