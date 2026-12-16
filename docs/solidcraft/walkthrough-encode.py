"""Encode selected ranges from an actual Studio CDP recording."""
import argparse
from bisect import bisect_right
import json
from pathlib import Path
import subprocess

import imageio_ffmpeg

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("capture", type=Path, help="Directory containing frames.jsonl and JPEGs")
parser.add_argument("segments", type=Path, help="JSON array of [start seconds, end seconds, scene]")
parser.add_argument("output", type=Path, help="Destination MP4")
args = parser.parse_args()

raw = args.capture.resolve()
frames = [json.loads(line) for line in (raw / "frames.jsonl").read_text().splitlines()]
timestamps = [frame["t"] for frame in frames]
segments = json.loads(args.segments.read_text())
frames_per_second = 12
duration = sum(end - start for start, end, _ in segments)
if not frames or not 120 <= duration <= 180:
    parser.error("The walkthrough needs captured frames and 120–180 seconds of selected footage.")

# Sample the actual screencast on a fixed time grid. A static Studio screen can
# legitimately have no new frame. Hold its last real frame until it changes.
lines = ["ffconcat version 1.0"]
for start, end, _ in segments:
    for tick in range(round((end - start) * frames_per_second)):
        index = max(0, bisect_right(timestamps, start + tick / frames_per_second) - 1)
        image = str(raw / f'{frames[index]["n"]:06}.jpg').replace("'", "'\\''")
        lines.extend([f"file '{image}'", f"duration {1 / frames_per_second:.9f}"])
lines.append(lines[-2])
concat = raw / "cut.ffconcat"
concat.write_text("\n".join(lines) + "\n")
temporary = args.output.with_name(args.output.stem + ".encoding.mp4")
subprocess.run([
    imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-hide_banner", "-loglevel", "error",
    "-f", "concat", "-safe", "0", "-i", str(concat),
    "-vf", "scale=1440:-2,fps=24", "-an", "-threads", "2", "-c:v", "libx264",
    "-preset", "medium", "-b:v", "310k", "-maxrate", "330k", "-bufsize", "660k",
    "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(temporary),
], check=True)
size = temporary.stat().st_size
if size >= 8_000_000:
    raise RuntimeError(f"Encoded clip exceeds the 8 MB limit ({size:,} bytes).")
temporary.replace(args.output)
print(f"{args.output} ({duration:.1f}s selected, {size:,} bytes)")
