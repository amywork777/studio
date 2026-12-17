// @effect-diagnostics globalTimers:off - Capture is bounded in the standalone browser plugin.
/** Capture the presented canvas, including native UI, without depending on WebGL buffer retention. */
export async function captureCanvas(ink?: HTMLCanvasElement): Promise<string> {
  const canvas = document.getElementById("solidcraft_canvas") as HTMLCanvasElement;
  const stream = canvas.captureStream(10);
  const video = document.createElement("video");
  video.muted = true;
  video.srcObject = stream;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const frame = new Promise<void>((resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error("The native viewport did not present a frame.")),
        4000,
      );
      video.requestVideoFrameCallback(() => resolve());
    });
    await video.play();
    await frame;
    const image = document.createElement("canvas");
    let scale = Math.min(1, 1100 / Math.max(canvas.width, canvas.height));
    for (let attempt = 0; attempt < 8; attempt++) {
      image.width = Math.max(1, Math.round(canvas.width * scale));
      image.height = Math.max(1, Math.round(canvas.height * scale));
      image.getContext("2d")!.drawImage(video, 0, 0, image.width, image.height);
      if (ink) image.getContext("2d")!.drawImage(ink, 0, 0, image.width, image.height);
      const png = image.toDataURL("image/png").split(",")[1]!;
      // Studio's MCP Apps transport caps an entire request at 256 KiB.
      if (png.length <= 230000) return png;
      scale *= 0.8;
    }
    throw new Error("The native screenshot exceeds Studio's transport limit.");
  } finally {
    clearTimeout(timer);
    video.pause();
    video.srcObject = null;
    stream.getTracks().forEach((track) => track.stop());
  }
}
