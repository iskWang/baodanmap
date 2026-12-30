import gsap from "gsap";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  animateBannerDismiss,
  animateBannerEnter,
  animateErrorShake,
  animateFocusBounce,
  animatePressPop,
} from "../lib/microMotion";
import {
  animateHeightReveal,
  animatePanelReveal,
  animatePulse,
  animateSlidingIndicator,
  animateStaggerItems,
} from "../lib/motion";

function mockReducedMotion(reduced: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? reduced : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GSAP motion helpers", () => {
  it("invokes expressive GSAP tweens when reduced motion is off", () => {
    mockReducedMotion(false);
    const fromToSpy = vi.spyOn(gsap, "fromTo");
    const toSpy = vi.spyOn(gsap, "to");
    const setSpy = vi.spyOn(gsap, "set");

    const panel = document.createElement("div");
    const item = document.createElement("div");
    item.className = "card";
    panel.appendChild(item);

    animatePanelReveal(panel);
    animateHeightReveal(panel);
    animateStaggerItems(panel, ".card");
    animatePulse(panel);

    expect(fromToSpy).toHaveBeenCalledTimes(4);
    expect(fromToSpy.mock.calls[0]?.[1]).toMatchObject({ opacity: 0, y: 18 });

    const indicator = document.createElement("span");
    const target = document.createElement("button");
    Object.defineProperty(target, "offsetLeft", { value: 120 });
    Object.defineProperty(target, "offsetWidth", { value: 96 });

    const rect = animateSlidingIndicator(indicator, target, {
      left: 8,
      width: 84,
    });
    expect(rect).toEqual({ left: 120, width: 96 });
    expect(setSpy).toHaveBeenCalled();
    expect(toSpy).toHaveBeenCalledWith(
      indicator,
      expect.objectContaining({ ease: "back.out(1.45)" }),
    );
  });

  it("downgrades to calm in-place GSAP transitions (no bounce/jump) when prefers-reduced-motion is enabled", () => {
    mockReducedMotion(true);
    const fromToSpy = vi.spyOn(gsap, "fromTo");
    const toSpy = vi.spyOn(gsap, "to");

    const panel = document.createElement("div");
    animatePanelReveal(panel, { y: 24 });
    animateHeightReveal(panel);
    animatePulse(panel);

    expect(fromToSpy).toHaveBeenCalledTimes(3);
    // Panel reveal removes y translation under reduced motion
    expect(fromToSpy.mock.calls[0]?.[1]).toMatchObject({ opacity: 0, y: 0, x: 0 });
    // Height reveal still animates height smoothly without y jump
    expect(fromToSpy.mock.calls[1]?.[1]).toMatchObject({ height: 0, opacity: 0, y: 0 });
    // Pulse uses gentle opacity instead of scale bounce
    expect(fromToSpy.mock.calls[2]?.[1]).toMatchObject({ opacity: 0.72 });

    // Sliding indicator still glides smoothly without overshoot
    const indicator = document.createElement("span");
    const target = document.createElement("button");
    Object.defineProperty(target, "offsetLeft", { value: 120 });
    Object.defineProperty(target, "offsetWidth", { value: 96 });
    animateSlidingIndicator(indicator, target, { left: 8, width: 84 });
    expect(toSpy).toHaveBeenCalledWith(
      indicator,
      expect.objectContaining({ ease: "power2.out", x: 120, width: 96 }),
    );
  });

  it("drives focus bounce, repeatable error shake, and press pop via GSAP and respects reduced motion", () => {
    mockReducedMotion(false);
    const fromToSpy = vi.spyOn(gsap, "fromTo");
    const timelineSpy = vi.spyOn(gsap, "timeline");
    const input = document.createElement("input");
    const button = document.createElement("button");

    animateFocusBounce(input);
    animatePressPop(button);
    animateErrorShake(input);

    expect(fromToSpy).toHaveBeenCalledWith(
      input,
      expect.objectContaining({ scale: 0.985 }),
      expect.objectContaining({ ease: "elastic.out(1.15, 0.45)", overwrite: "auto" }),
    );
    expect(fromToSpy).toHaveBeenCalledWith(
      button,
      expect.objectContaining({ scale: 0.95 }),
      expect.objectContaining({ ease: "back.out(2.2)", overwrite: "auto" }),
    );
    expect(timelineSpy).toHaveBeenCalled();

    fromToSpy.mockClear();
    timelineSpy.mockClear();
    mockReducedMotion(true);

    animateFocusBounce(input);
    animatePressPop(button);
    animateErrorShake(input);
    expect(fromToSpy).not.toHaveBeenCalled();
    expect(timelineSpy).not.toHaveBeenCalled();
  });

  it("animates banner enter and spring-retract dismiss via GSAP", () => {
    mockReducedMotion(false);
    const fromToSpy = vi.spyOn(gsap, "fromTo");
    const toSpy = vi.spyOn(gsap, "to");
    const banner = document.createElement("div");
    const onDone = vi.fn();

    animateBannerEnter(banner);
    expect(fromToSpy).toHaveBeenCalledWith(
      banner,
      expect.objectContaining({ opacity: 0, y: -8, scale: 0.94 }),
      expect.objectContaining({ ease: "back.out(1.7)" }),
    );

    const cancel = animateBannerDismiss(banner, onDone);
    expect(toSpy).toHaveBeenCalledWith(
      banner,
      expect.objectContaining({
        opacity: 0,
        y: -8,
        scale: 0.92,
        height: 0,
        ease: "back.in(1.6)",
      }),
    );
    cancel();
  });
});
