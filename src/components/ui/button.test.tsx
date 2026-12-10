// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./button";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;

function render(children: ReactNode) {
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  act(() => root?.render(children));
  return container;
}

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

describe("Button", () => {
  it("does not submit the form it sits in", () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    const container = render(
      <form onSubmit={onSubmit}>
        <Button>Max</Button>
      </form>,
    );

    act(() => container.querySelector("button")?.click());

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits the form when the caller asks for a submit button", () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    const container = render(
      <form onSubmit={onSubmit}>
        <Button type="submit">Send</Button>
      </form>,
    );

    act(() => container.querySelector("button")?.click());

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("adds no type to a child element it renders as", () => {
    const container = render(
      <Button asChild>
        <a href="https://docs.vianetwork.xyz/">Docs</a>
      </Button>,
    );

    expect(container.querySelector("a")?.hasAttribute("type")).toBe(false);
  });
});
