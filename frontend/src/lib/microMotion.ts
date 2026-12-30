import gsap from "gsap";
import { prefersReducedMotion } from "./motion";

/**
 * Repeatable GSAP spring bounce when an input or interactive control receives focus.
 * Uses overwrite:"auto" and clearProps:"transform" so repeated focus events always replay cleanly.
 */
export function animateFocusBounce(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion()) return;
  gsap.fromTo(
    el,
    { scale: 0.985 },
    {
      scale: 1,
      duration: 0.44,
      ease: "elastic.out(1.15, 0.45)",
      overwrite: "auto",
      clearProps: "transform",
    },
  );
}

/**
 * Repeatable GSAP horizontal shake for validation or submission errors.
 * Unlike CSS @keyframes, re-triggers reliably on consecutive failed submissions.
 */
export function animateErrorShake(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion()) return;
  gsap.killTweensOf(el, "x");
  gsap
    .timeline({ overwrite: "auto" })
    .to(el, { x: -6, duration: 0.06, ease: "power2.out" })
    .to(el, { x: 6, duration: 0.07, ease: "power2.inOut" })
    .to(el, { x: -4, duration: 0.06, ease: "power2.inOut" })
    .to(el, { x: 3, duration: 0.06, ease: "power2.inOut" })
    .to(el, {
      x: 0,
      duration: 0.08,
      ease: "power2.out",
      clearProps: "transform",
    });
}

/**
 * Tactile GSAP spring pop for interactive buttons (press / toggle feedback).
 */
export function animatePressPop(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion()) return;
  gsap.fromTo(
    el,
    { scale: 0.95 },
    {
      scale: 1,
      duration: 0.34,
      ease: "back.out(2.2)",
      overwrite: "auto",
      clearProps: "transform",
    },
  );
}

/**
 * GSAP spring entrance for transient error / status banners.
 */
export function animateBannerEnter(el: HTMLElement | null): void {
  if (!el) return;
  const reduced = prefersReducedMotion();
  gsap.fromTo(
    el,
    {
      opacity: 0,
      y: reduced ? 0 : -8,
      scale: reduced ? 1 : 0.94,
    },
    {
      opacity: 1,
      y: 0,
      scale: 1,
      duration: reduced ? 0.16 : 0.34,
      ease: reduced ? "power2.out" : "back.out(1.7)",
      overwrite: "auto",
      clearProps: "transform,opacity",
    },
  );
}

/**
 * GSAP spring retract + collapse for auto-dismissing error banners.
 * Returns a cleanup function to cancel the tween if unmounted or superseded.
 */
export function animateBannerDismiss(
  el: HTMLElement | null,
  onComplete: () => void,
): () => void {
  if (!el) {
    onComplete();
    return () => {};
  }
  const reduced = prefersReducedMotion();
  const tween = gsap.to(el, {
    opacity: 0,
    y: reduced ? 0 : -8,
    scale: reduced ? 1 : 0.92,
    height: 0,
    paddingTop: 0,
    paddingBottom: 0,
    marginTop: 0,
    marginBottom: 0,
    overflow: "hidden",
    duration: reduced ? 0.16 : 0.34,
    ease: reduced ? "power2.in" : "back.in(1.6)",
    overwrite: "auto",
    onComplete,
  });
  return () => {
    tween.kill();
  };
}
