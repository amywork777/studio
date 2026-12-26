// @effect-diagnostics globalTimers:off - Capture is bounded in the standalone browser plugin.
interface Ahead {
  image: HTMLCanvasElement;
  /** All of the view, not only what is marked over SolidCraft's own. */
  whole: boolean;
}
/** What the page itself draws of a part until SolidCraft has it. */
export const pageView: { picture: () => Ahead | undefined } = { picture: () => undefined };

const LIMIT = 230000;

/** The view with its drawing, small enough for Studio's MCP Apps transport (256 KiB a request). */
function packed({ width, height }: HTMLCanvasElement, layers: (CanvasImageSource | undefined)[]) {
  const image = document.createElement("canvas");
  let scale = Math.min(1, 1100 / Math.max(width, height));
  for (let attempt = 0; attempt < 8; attempt++) {
    image.width = Math.max(1, Math.round(width * scale));
    image.height = Math.max(1, Math.round(height * scale));
    for (const layer of layers)
      if (layer) image.getContext("2d")!.drawImage(layer, 0, 0, image.width, image.height);
    const png = image.toDataURL("image/png").split(",")[1]!;
    if (png.length <= LIMIT) return png;
    scale *= 0.8;
  }
  throw new Error("The native screenshot exceeds Studio's transport limit.");
}

/** Capture the presented canvas, including native UI, without depending on WebGL buffer retention. */
export async function captureCanvas(ink?: HTMLCanvasElement): Promise<string> {
  const canvas = document.getElementById("solidcraft_canvas") as HTMLCanvasElement;
  // SolidCraft presents nothing while it is still starting.
  const early = pageView.picture();
  if (early?.whole) return packed(early.image, [early.image, ink]);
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
    return packed(canvas, [video, pageView.picture()?.image, ink]);
  } finally {
    clearTimeout(timer);
    video.pause();
    video.srcObject = null;
    stream.getTracks().forEach((track) => track.stop());
  }
}
