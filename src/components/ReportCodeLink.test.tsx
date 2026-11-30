// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { ReportCodeLink } from "./ReportCodeLink";

afterEach(cleanup);
describe("ReportCodeLink sem código", () => {
  it.each([null, undefined, ""])("não renderiza nada (registro antigo sem código): %s", (code) => {
    const { container } = render(<MemoryRouter><ReportCodeLink code={code} /></MemoryRouter>);
    expect(container.innerHTML).toBe("");
  });
});
