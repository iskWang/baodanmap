import gsap from "gsap";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface PanelRevealOptions {
  y?: number;
  x?: number;
  duration?: number;
  ease?: string;
}

export function animatePanelReveal(
  el: HTMLElement | null,
  options: PanelRevealOptions = {},
): void {
  if (!el) return;
  const reduced = prefersReducedMotion();
  const { y = 18, x = 0, duration = 0.4, ease = "power3.out" } = options;
  gsap.fromTo(
    el,
    { opacity: 0, y: reduced ? 0 : y, x: reduced ? 0 : x },
    {
      opacity: 1,
      y: 0,
      x: 0,
      duration: reduced ? Math.min(duration, 0.22) : duration,
      ease: reduced ? "power2.out" : ease,
      overwrite: "auto",
      clearProps: "transform,opacity",
    },
  );
}

export function animateHeightReveal(
  el: HTMLElement | null,
  duration = 0.36,
): void {
  if (!el) return;
  const reduced = prefersReducedMotion();
  gsap.fromTo(
    el,
    { height: 0, opacity: 0, y: reduced ? 0 : -6, overflow: "hidden" },
    {
      height: "auto",
      opacity: 1,
      y: 0,
      duration: reduced ? Math.min(duration, 0.24) : duration,
      ease: reduced ? "power2.out" : "power3.out",
      overwrite: "auto",
      clearProps: "height,opacity,transform,overflow",
    },
  );
}

export interface StaggerOptions {
  y?: number;
  x?: number;
  scale?: number;
  stagger?: number;
  duration?: number;
  ease?: string;
}

export function animateStaggerItems(
  container: HTMLElement | null,
  selector: string,
  options: StaggerOptions = {},
): void {
  if (!container) return;
  const targets = container.querySelectorAll<HTMLElement>(selector);
  if (targets.length === 0) return;
  const reduced = prefersReducedMotion();
  const {
    y = 18,
    x = 0,
    scale = 0.97,
    stagger = 0.05,
    duration = 0.42,
    ease = "power3.out",
  } = options;
  gsap.fromTo(
    targets,
    {
      opacity: 0,
      y: reduced ? 0 : y,
      x: reduced ? 0 : x,
      scale: reduced ? 1 : scale,
    },
    {
      opacity: 1,
      y: 0,
      x: 0,
      scale: 1,
      duration: reduced ? Math.min(duration, 0.22) : duration,
      stagger: reduced ? Math.min(stagger, 0.025) : stagger,
      ease: reduced ? "power2.out" : ease,
      overwrite: "auto",
      clearProps: "transform,opacity",
    },
  );
}

export function animatePulse(el: HTMLElement | null): void {
  if (!el) return;
  if (prefersReducedMotion()) {
    gsap.fromTo(
      el,
      { opacity: 0.72 },
      {
        opacity: 1,
        duration: 0.22,
        ease: "power2.out",
        overwrite: "auto",
        clearProps: "opacity",
      },
    );
    return;
  }
  gsap.fromTo(
    el,
    { scale: 0.96 },
    {
      scale: 1,
      duration: 0.34,
      ease: "back.out(2.4)",
      overwrite: "auto",
      clearProps: "transform",
    },
  );
}

export interface IndicatorRect {
  left: number;
  width: number;
}

export function animateSlidingIndicator(
  indicatorEl: HTMLElement | null,
  targetEl: HTMLElement | null,
  fromRect?: IndicatorRect | null,
  onSettled?: (rect: IndicatorRect) => void,
): IndicatorRect | null {
  if (!indicatorEl || !targetEl) return null;
  const nextRect: IndicatorRect = {
    left: targetEl.offsetLeft,
    width: targetEl.offsetWidth,
  };
  if (nextRect.width <= 0) return null;

  const reduced = prefersReducedMotion();
  const shouldSlide =
    fromRect &&
    fromRect.width > 0 &&
    (Math.abs(fromRect.left - nextRect.left) > 1 ||
      Math.abs(fromRect.width - nextRect.width) > 1);

  if (shouldSlide) {
    gsap.set(indicatorEl, {
      x: fromRect.left,
      width: fromRect.width,
      opacity: 1,
    });
    gsap.to(indicatorEl, {
      x: nextRect.left,
      width: nextRect.width,
      duration: reduced ? 0.24 : 0.42,
      ease: reduced ? "power2.out" : "back.out(1.45)",
      overwrite: "auto",
      onComplete: () => {
        onSettled?.(nextRect);
      },
    });
  } else {
    gsap.killTweensOf(indicatorEl);
    gsap.set(indicatorEl, {
      x: nextRect.left,
      width: nextRect.width,
      opacity: 1,
    });
    onSettled?.(nextRect);
  }

  return nextRect;
}
