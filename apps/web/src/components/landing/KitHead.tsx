// Loads the taste-skill kit (public/assets) for the landing page only. The kit's CSS is plain
// files, linked with React's stylesheet precedence so it lands in <head> in this order; the
// palette and fonts come from globals.css (html:root), which the kit cannot override.
// The CTA to /demo is a plain <a> (a full page load), so the kit never carries over into /demo.
import Script from "next/script";

const STYLES = [
  "/assets/system.css",
  "/assets/ui/cards.css",
  "/assets/motion/motion.css",
  "/assets/backgrounds/backgrounds.css",
  "/assets/layout/layout.css",
  "/assets/icons/icon.css",
  "/assets/moments/line-carries-colour/moment.css",
];

// Runs before the first paint of the page body: the page-type flags the kit reads on <html>,
// the hero's entrance guard (its words wait for motion.js, 700ms at most) and the moments guard.
const BOOT = [
  "var d=document.documentElement;",
  "d.dataset.type='software';d.dataset.buttons='solid';d.dataset.ground='sage';d.setAttribute('data-motion','');",
  "d.classList.add('m-enter','mo-js');",
  "setTimeout(function(){d.classList.add('m-enter-done')},700);",
  "setTimeout(function(){d.classList.add('mo-safe')},2500);",
].join("");

export function KitHead() {
  return (
    <>
      {STYLES.map((href) => (
        <link key={href} rel="stylesheet" href={href} precedence="landing-kit" />
      ))}
      <script dangerouslySetInnerHTML={{ __html: BOOT }} />
    </>
  );
}

export function KitScripts() {
  return (
    <>
      <Script src="/assets/system.js" type="module" strategy="afterInteractive" />
      <Script src="/assets/motion/motion.js" type="module" strategy="afterInteractive" />
      <Script src="/assets/layout/layout.js" type="module" strategy="afterInteractive" />
    </>
  );
}
