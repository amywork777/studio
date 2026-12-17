import { expect, it } from "vite-plus/test";
import { fittedRibbonTabs, fittedTextScale } from "./ribbonTabMetrics";

const handles = [
  { name: "ribbon:workspace", x: 44, y: 58 },
  { name: "ribbon:search", x: 715.5, y: 15 },
  { name: "tab:MODEL", x: 122.40625, y: 15 },
  { name: "tab:SURFACE", x: 190.046875, y: 15 },
  { name: "tab:ASSEMBLE", x: 268.921875, y: 15 },
  { name: "tab:INSERT", x: 343.015625, y: 15 },
  { name: "tab:INSPECT", x: 410.578125, y: 15 },
  { name: "tab:ANNOTATE", x: 487.40625, y: 15 },
  { name: "tab:MANAGE", x: 564.65625, y: 15 },
  { name: "tab:VIEW", x: 629.046875, y: 15 },
];

it("fits each complete label to its native width and keeps its center", () => {
  const tabs = fittedRibbonTabs(handles, 799);
  expect(tabs).toHaveLength(7);
  expect(tabs[0]).toMatchObject({ id: "MODEL", width: 36.8125, x: 122.40625 });
  expect(tabs[6]).toMatchObject({ id: "MANAGE", width: 47.0625, x: 564.65625 });
  expect(33 * fittedTextScale(36.8125, 33)).toBeCloseTo(36.8125, 10);
});

it("keeps native paint when customized metrics no longer match", () => {
  const customized = handles.map((handle) =>
    handle.name === "tab:MODEL" ? { ...handle, x: handle.x + 4 } : handle,
  );
  expect(fittedRibbonTabs(customized, 799)).toEqual([]);
});
