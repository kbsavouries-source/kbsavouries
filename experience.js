/* ==========================================================================
   KB SAVOURIES — EXPERIENCE LAYER
   Auto keyword marquee · kinetic Our Promise ·
   hero shrink · footer wordmark
   Marquee + kinetic type are ported from the reference page and run
   without GSAP; the rest needs GSAP + ScrollTrigger + Lenis (loaded by index.html)
   ========================================================================== */
(function () {
  'use strict';

  const hasGSAP = typeof gsap !== 'undefined' && typeof ScrollTrigger !== 'undefined';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* ---------- 3. AUTO KEYWORD MARQUEE (ported from reference) ----------
     Infinite band: JS drives the position with a steady drift plus a
     scroll-velocity boost — idle → slow drift, flick → it whips along.
     Two identical groups in the HTML make the loop seamless; the CSS
     keyframe covers the no-JS case. */
  function initMarquee() {
    const root = document.querySelector('.kb-marquee');
    const track = root && root.querySelector('.marquee-track');
    if (!track) return;

    const groups = track.querySelectorAll('.marquee-group');
    if (!groups.length) return;
    const group = groups[0];

    // One group only → duplicate it so translate(-50%) loops seamlessly.
    if (groups.length === 1) {
      const clone = group.cloneNode(true);
      clone.setAttribute('aria-hidden', 'true');
      track.appendChild(clone);
    }

    if (reduce) return; // static band; CSS animation is killed by reduced-motion

    root.classList.add('is-manual');
    track.style.animation = 'none';

    let x = 0;
    let boost = 0;
    let lastScroll = window.scrollY;
    let frame = 0;
    let period = 0;

    function measure() {
      // Width of one group (border-box already includes the trailing gap)
      // = one seamless period. Cached so we don't thrash layout each frame.
      period = group.getBoundingClientRect().width;
    }

    function tick() {
      const direction = boost < 0 ? -1 : 1;
      const speed = (0.55 + Math.abs(boost)) * direction; // px per frame

      x -= speed;
      if (period > 0) {
        if (x <= -period) x += period;
        if (x > 0) x -= period;
      }
      track.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
      boost *= 0.94; // decay back to the base drift
      if (Math.abs(boost) < 0.01) boost = 0;
      frame = window.requestAnimationFrame(tick);
    }

    // Only run while the band is near the viewport.
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && !frame) {
          frame = window.requestAnimationFrame(tick);
        } else if (!entry.isIntersecting && frame) {
          window.cancelAnimationFrame(frame);
          frame = 0;
        }
      });
    }, { rootMargin: '120px' });
    observer.observe(root);

    measure();
    // Fonts land after first paint and change the measured width.
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(measure).catch(() => {});
    }
    window.addEventListener('resize', measure, { passive: true });

    window.addEventListener('scroll', () => {
      const delta = window.scrollY - lastScroll;
      lastScroll = window.scrollY;
      // Cap so a flick doesn't turn the band into a strobe.
      boost = Math.max(-14, Math.min(14, boost + delta * 0.16));
    }, { passive: true });
  }

  /* ---------- 4. KINETIC TYPOGRAPHY — OUR PROMISE (ported from reference) ----------
     Splits the sentence into word wrappers (recursing through <em> so the
     orange italic accents survive), then lights the words up one by one
     as the block travels through the viewport. */
  function splitWords(node, words) {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) return frag.appendChild(document.createTextNode(part));
          const wrap = document.createElement('span');
          wrap.className = 'split-word';
          const inner = document.createElement('span');
          inner.textContent = part;
          wrap.appendChild(inner);
          frag.appendChild(wrap);
          words.push(wrap);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1) {
        splitWords(n, words);
      }
    });
    return words;
  }

  /* The dim/lit rules normally live in style.css; inject them here as a
     fallback so the effect works even when only this file is updated. */
  function ensureKineticCSS() {
    if (document.getElementById('kb-kinetic-css')) return;
    const style = document.createElement('style');
    style.id = 'kb-kinetic-css';
    style.textContent = [
      '.manifesto-text .split-word{display:inline-block;white-space:pre}',
      '.manifesto-text .split-word>span{display:inline-block;will-change:opacity}',
      '.manifesto-text.is-split .split-word>span{opacity:.22;transition:opacity 240ms linear}',
      '.manifesto-text.is-split .split-word.is-lit>span{opacity:1}',
      '@media (prefers-reduced-motion:reduce){.manifesto-text .split-word>span{opacity:1!important;transition:none!important}}',
    ].join('');
    document.head.appendChild(style);
  }

  function initManifesto() {
    const p = document.getElementById('manifesto');
    if (!p || reduce) return; // leave the sentence whole and fully lit

    ensureKineticCSS();
    const words = splitWords(p, []);
    if (!words.length) return;
    p.classList.add('is-split'); // arms the dim state in CSS

    let frame = 0;
    function update() {
      frame = 0;
      const rect = p.getBoundingClientRect();
      const viewport = window.innerHeight;

      // 0 when the block's top hits 82% of the viewport,
      // 1 when its bottom clears 30% — a comfortable reading window.
      const start = viewport * 0.82;
      const end = viewport * 0.30;
      const total = rect.height + (start - end);
      const travelled = start - rect.top;
      const progress = Math.max(0, Math.min(1, travelled / total));

      const lit = Math.round(progress * words.length);
      words.forEach((word, i) => word.classList.toggle('is-lit', i < lit));
    }
    function onScroll() {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    update();

    // Eyebrow rise-in still uses GSAP when it's available.
    if (hasGSAP) {
      gsap.from('.manifesto-eyebrow', {
        y: 20, opacity: 0, duration: 1, ease: 'power4.out',
        scrollTrigger: { trigger: '.manifesto-eyebrow', start: 'top 90%' },
      });
    }
  }

  /* ---------- 5. HERO SHRINKS INTO A CARD AS YOU SCROLL ---------- */
  function initHeroShrink() {
    const stage = document.querySelector('.kbh-stage');
    if (!stage) return;
    gsap.matchMedia().add('(min-width: 801px)', () => {
      gsap.fromTo(stage,
        { clipPath: 'inset(0% 0% 0% 0% round 0px 0px 0px 0px)' },
        {
          clipPath: 'inset(0% 5% 0% 5% round 0px 0px 44px 44px)', ease: 'none',
          scrollTrigger: { trigger: '#video-story', start: 'top 90px', end: 'bottom 35%', scrub: true },
        });
    });
  }

  /* ---------- 7. FOOTER WORDMARK ---------- */
  function initFooterWordmark() {
    const wm = document.getElementById('footerWordmark');
    if (!wm) return;
    const text = wm.textContent.trim();
    wm.textContent = '';
    [...text].forEach((ch) => {
      const mask = document.createElement('span');
      mask.className = 'split-mask';
      const inner = document.createElement('span');
      inner.className = 'split-inner wm-letter';
      inner.innerHTML = ch === ' ' ? '&nbsp;' : ch;
      mask.appendChild(inner);
      wm.appendChild(mask);
    });
    gsap.from(wm.querySelectorAll('.wm-letter'), {
      yPercent: 120, duration: 1.2, ease: 'expo.out', stagger: 0.045,
      scrollTrigger: { trigger: wm, start: 'top 95%', once: true },
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    // Fetched features — dependency-free, so they run even without GSAP.
    initMarquee();
    initManifesto();
    // The rest of the experience layer needs GSAP + Lenis.
    if (!hasGSAP || reduce) return;
    initHeroShrink();
    initFooterWordmark();
    window.addEventListener('load', () => ScrollTrigger.refresh());
  });
})();