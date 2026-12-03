import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { StudioTour } from "./StudioTour";
import { useTourStore } from "./tourSteps";

/** The tour closed and never seen, again once the test ends. */
function freshTour(): Disposable {
  return {
    [Symbol.dispose]: () => {
      useTourStore.setState({ open: false, step: 0, auto: false });
      localStorage.clear();
    },
  };
}

describe("the workspace tour", () => {
  it("opens on its own without taking the keyboard from someone typing", async () => {
    using _tour = freshTour();
    await using screen = await render(
      <>
        <textarea aria-label="Message" />
        <StudioTour chatBusy={false} />
      </>,
    );
    const composer = screen.getByRole("textbox", { name: "Message" });
    await userEvent.click(composer);
    await userEvent.keyboard("Make a bracket");
    // The first workspace's tour starts once the workspace settles, while the person types.
    await expect.element(page.getByRole("dialog", { name: "Studio tour" })).toBeVisible();
    await userEvent.keyboard(" with two holes");
    expect(document.activeElement).toBe(composer.element());
    await expect.element(composer).toHaveValue("Make a bracket with two holes");
  });
});
