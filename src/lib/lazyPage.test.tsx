// @vitest-environment jsdom
import { Suspense } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "./lazyPage";

afterEach(cleanup);

describe("page()", () => {
  it("mostra o fallback e depois a tela exportada pelo nome", async () => {
    const Lazy = page(async () => ({ Hello: () => <p>Hello screen</p> }), "Hello");
    render(<Suspense fallback={<p>Loading</p>}><Lazy /></Suspense>);
    expect(screen.getByText("Loading")).toBeTruthy();
    expect(await screen.findByText("Hello screen")).toBeTruthy();
  });
});
