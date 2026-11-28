const crunchAudio = new Audio('./Assets/crunch sfx.wav');
crunchAudio.volume = 0.5;

function playCrunchSound() {
  crunchAudio.currentTime = 0;
  crunchAudio.play().catch((err) => {});
}

function playInitialCrunch() {
  crunchAudio.currentTime = 0;
  crunchAudio.play().catch(() => {
    const unlockAudio = () => {
      crunchAudio.play().catch(() => {});
      window.removeEventListener('click', unlockAudio);
      window.removeEventListener('touchstart', unlockAudio);
    };
    window.addEventListener('click', unlockAudio);
    window.addEventListener('touchstart', unlockAudio);
  });
}

// Global Lenis Instance
let lenisInstance = null;

function initFuturisticScroll() {
  if (typeof Lenis === 'undefined') return;

  // 1. Initialize Lenis Smooth Scroll
  lenisInstance = new Lenis({
    duration: 1.2,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    orientation: 'vertical',
    gestureOrientation: 'vertical',
    smoothWheel: true,
    wheelMultiplier: 1.0,
    touchMultiplier: 1.5,
  });

  // 2. Connect Lenis to GSAP ScrollTrigger if available
  if (typeof gsap !== 'undefined' && typeof ScrollTrigger !== 'undefined') {
    gsap.registerPlugin(ScrollTrigger);

    lenisInstance.on('scroll', ScrollTrigger.update);

    gsap.ticker.add((time) => {
      lenisInstance.raf(time * 1000);
    });

    gsap.ticker.lagSmoothing(0);

    // GSAP Scroll Animations
    // A. Fade & Reveal Sections on Scroll
    const revealElements = document.querySelectorAll('.gsap-reveal');
    revealElements.forEach((el) => {
      gsap.fromTo(
        el,
        { opacity: 0, y: 50 },
        {
          opacity: 1,
          y: 0,
          duration: 1,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: el,
            start: 'top 85%',
            toggleActions: 'play none none reverse',
          },
        }
      );
    });

    // B. Hero image parallax (desktop only; on phones the full cover photo stays visible)
    if (document.querySelector('.kbh-stage')) {
      gsap.matchMedia().add('(min-width: 801px)', () => {
        gsap.to('.kbh-slides', {
          scale: 1.05,                 // grows from the top edge, so the top of the artwork is never cropped
          transformOrigin: '50% 0%',
          ease: 'none',
          scrollTrigger: {
            trigger: '#video-story',
            start: 'top top',
            end: 'bottom top',
            scrub: true,
          },
        });
      });
    }

    // C. Product images: oversized + drift inside their rounded frame (never exposes edges)
    document.querySelectorAll('.gsap-parallax-img').forEach((img) => {
      gsap.fromTo(
        img,
        { yPercent: 4, scale: 1.1 },
        {
          yPercent: -4,
          scale: 1.1,
          ease: 'none',
          scrollTrigger: { trigger: img, start: 'top bottom', end: 'bottom top', scrub: 0.6 },
        }
      );
    });

    // D. Premium scroll choreography
    initPremiumMotion();
  } else {
    // Fallback animation frame loop if GSAP isn't loaded
    function raf(time) {
      lenisInstance.raf(time);
      requestAnimationFrame(raf);
    }
    requestAnimationFrame(raf);
  }
}


// ==========================================================================
// PREMIUM SCROLL MOTION (GSAP + ScrollTrigger)
// ==========================================================================
function initPremiumMotion() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const EASE = 'power4.out';

  // ---- 1. Hero entrance: staggered, blur-to-sharp ----
  const heroItems = ['.kbh-eyebrow', '.kbh-title', '.kbh-sub', '.kbh-lead', '.kbh-actions', '.kbh-trust li']
    .map((q) => [...document.querySelectorAll(q)]).flat();
  if (heroItems.length) {
    gsap.from(heroItems, {
      y: 36, opacity: 0, filter: 'blur(8px)',
      duration: 1.1, ease: EASE, stagger: 0.09, delay: 0.3,
      clearProps: 'filter,transform,opacity',
    });
  }

  // ---- 2. Section headings: masked word-by-word rise ----
  document.querySelectorAll('.section-header h2').forEach((h2) => {
    const text = h2.textContent.trim();
    if (!text || h2.dataset.split) return;
    h2.dataset.split = '1';
    h2.setAttribute('aria-label', text);
    h2.textContent = '';
    text.split(/\s+/).forEach((word, i, arr) => {
      const mask = document.createElement('span');
      mask.className = 'split-mask';
      mask.setAttribute('aria-hidden', 'true');
      const inner = document.createElement('span');
      inner.className = 'split-inner';
      inner.textContent = word;
      mask.appendChild(inner);
      h2.appendChild(mask);
      if (i < arr.length - 1) h2.appendChild(document.createTextNode(' '));
    });
    gsap.from(h2.querySelectorAll('.split-inner'), {
      yPercent: 115, rotate: 4, duration: 1.1, ease: EASE, stagger: 0.08,
      scrollTrigger: { trigger: h2, start: 'top 88%', toggleActions: 'play none none reverse' },
    });
  });

  // Sub-copy follows its heading
  document.querySelectorAll('.section-header p').forEach((p) => {
    gsap.from(p, {
      y: 22, opacity: 0, duration: 1, ease: EASE, delay: 0.15,
      scrollTrigger: { trigger: p, start: 'top 90%', toggleActions: 'play none none reverse' },
    });
  });

  // ---- 3. Product photos: rounded curtain reveal ----
  document.querySelectorAll('.poha-center-image-wrapper').forEach((wrap) => {
    gsap.fromTo(
      wrap,
      { clipPath: 'inset(14% 14% 14% 14% round 48px)', opacity: 0 },
      {
        clipPath: 'inset(0% 0% 0% 0% round 28px)', opacity: 1,
        duration: 1.4, ease: 'expo.out',
        scrollTrigger: { trigger: wrap, start: 'top 85%', toggleActions: 'play none none reverse' },
        onComplete: () => gsap.set(wrap, { clearProps: 'clipPath' }),
      }
    );
  });

  // ---- 4. Benefit cards: staggered rise-and-settle ----
  document.querySelectorAll('.recipe-grid').forEach((grid) => {
    const cards = grid.querySelectorAll('.recipe-card');
    gsap.from(cards, {
      y: 24, opacity: 0, scale: 0.94,
      duration: 1, ease: EASE, stagger: 0.12,
      scrollTrigger: { trigger: grid, start: 'top 88%', once: true },
      onStart: () => cards.forEach((c) => (c.style.transition = 'none')),   // stop CSS hover transition fighting GSAP
      onComplete: () => cards.forEach((c) => { c.style.transition = ''; gsap.set(c, { clearProps: 'transform,opacity' }); }),
    });
  });

  // ---- 5. Desktop split layout: heading and cards drift at different speeds ----
  gsap.matchMedia().add('(min-width: 1024px)', () => {
    document.querySelectorAll('.recipes-section > .container').forEach((c) => {
      const header = c.querySelector('.section-header');
      const carousel = c.querySelector('.carousel-container');
      const st = { trigger: c, start: 'top bottom', end: 'bottom top', scrub: 1 };
      if (header) gsap.fromTo(header, { y: 30 }, { y: -30, ease: 'none', scrollTrigger: st });
      if (carousel) gsap.fromTo(carousel, { y: 14 }, { y: -14, ease: 'none', scrollTrigger: st });
    });
  });

  // ---- 6. Signature lineup cards ----
  const snacks = document.querySelectorAll('.snack-card');
  if (snacks.length) {
    gsap.from(snacks, {
      y: 60, opacity: 0, scale: 0.96, duration: 1.1, ease: EASE, stagger: 0.15,
      scrollTrigger: { trigger: '.snack-cards-grid', start: 'top 85%', once: true },
      onStart: () => snacks.forEach((c) => (c.style.transition = 'none')),
      onComplete: () => snacks.forEach((c) => { c.style.transition = ''; gsap.set(c, { clearProps: 'transform,opacity' }); }),
    });
  }

  // ---- 7. Ambient orbs: soft depth that drifts at its own pace ----
  const orbs = [
    { cls: 'ambient-orb orb-a', from: 0, to: -520 },
    { cls: 'ambient-orb orb-b', from: 0, to: 380 },
  ].map(({ cls, from, to }) => {
    const o = document.createElement('div');
    o.className = cls;
    o.setAttribute('aria-hidden', 'true');
    document.body.appendChild(o);
    gsap.fromTo(o, { y: from }, {
      y: to, ease: 'none',
      scrollTrigger: { trigger: document.body, start: 'top top', end: 'bottom bottom', scrub: 1.5 },
    });
    return o;
  });

  // ---- 8. Layout settles after images/fonts load ----
  window.addEventListener('load', () => ScrollTrigger.refresh());
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => ScrollTrigger.refresh());
}

// Toggle Mobile Menu Drawer with Automatic Scroll to Top
function toggleMobileMenu() {
  const menuBtn = document.getElementById('mobileMenuBtn');
  const menuDrawer = document.getElementById('mobileMenuDrawer');
  
  if (menuBtn && menuDrawer) {
    if (!menuDrawer.classList.contains('open')) {
      if (lenisInstance) {
        lenisInstance.scrollTo(0, { duration: 0.8 });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    
    menuBtn.classList.toggle('active');
    menuDrawer.classList.toggle('open');
  }
}

function toggleRecipe(cardElement) {
  if (cardElement) {
    playCrunchSound();
    cardElement.classList.toggle('expanded');
    cardElement.setAttribute('aria-expanded', cardElement.classList.contains('expanded'));
    const toggleText = cardElement.querySelector('.toggle-text');
    if (toggleText) {
      const isBenefit = cardElement.closest('.recipes-section, .spotlight-section') !== null;
      if (isBenefit) {
        toggleText.textContent = cardElement.classList.contains('expanded') ? 'Show Less' : 'Learn More';
      } else {
        toggleText.textContent = cardElement.classList.contains('expanded') ? 'Hide Recipe' : 'View Recipe';
      }
    }
    if (typeof ScrollTrigger !== 'undefined') {
      ScrollTrigger.refresh();
    }
  }
}

function switchSpotlightProduct(key, tabBtn) {
  playCrunchSound();
  document.querySelectorAll('.spotlight-tab').forEach((btn) => {
    const isTarget = btn === tabBtn;
    btn.classList.toggle('active', isTarget);
    btn.setAttribute('aria-selected', isTarget ? 'true' : 'false');
  });

  document.querySelectorAll('.spotlight-panel').forEach((panel) => {
    const isMatch = panel.id === `spotlight-${key}`;
    panel.classList.toggle('active', isMatch);
    panel.hidden = !isMatch;
    if (isMatch && typeof gsap !== 'undefined') {
      const cards = panel.querySelectorAll('.recipe-card');
      gsap.fromTo(
        cards,
        { y: 16, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.45, stagger: 0.06, ease: 'power3.out', clearProps: 'transform,opacity' }
      );
    }
  });

  if (typeof ScrollTrigger !== 'undefined') {
    ScrollTrigger.refresh();
  }
}
window.switchSpotlightProduct = switchSpotlightProduct;

function scrollCarousel(gridId, direction) {
  playCrunchSound();
  const grid = document.getElementById(gridId);
  if (grid) {
    const scrollAmount = 364;
    grid.scrollBy({
      left: direction * scrollAmount,
      behavior: 'smooth'
    });
  }
}

function openDisclaimerModal(e) {
  if (e) e.preventDefault();
  const modal = document.getElementById('disclaimer-modal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
}

function closeDisclaimerModal() {
  const modal = document.getElementById('disclaimer-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}

document.addEventListener('click', (e) => {
  const modal = document.getElementById('disclaimer-modal');
  if (e.target === modal) {
    closeDisclaimerModal();
  }
});

document.addEventListener('DOMContentLoaded', () => {
  playInitialCrunch();
  initFuturisticScroll();

  const mainContent = document.getElementById('main-content');
  if (mainContent) {
    setTimeout(() => {
      mainContent.classList.add('visible');
    }, 50);
  }

  const progress = document.getElementById('scrollProgress');
  const navbar = document.querySelector('.navbar');
  const onScroll = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (progress && max > 0) progress.style.transform = 'scaleX(' + Math.min(1, window.scrollY / max) + ')';
    if (navbar) navbar.classList.toggle('is-scrolled', window.scrollY > 40);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  document.querySelectorAll('.recipe-card').forEach((card) => {
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleRecipe(card); }
    });
  });

  const interactiveElements = document.querySelectorAll('.btn, .nav-brand, a, .snack-order-link');
  
  interactiveElements.forEach((el) => {
    el.addEventListener('click', (e) => {
      const href = el.getAttribute('href') || '';
      const text = el.textContent.trim().toLowerCase();

      const isExcluded = 
        el.classList.contains('btn-order') || 
        el.classList.contains('snack-order-link') || 
        text.includes('order fresh') || 
        text.includes('order pack') || 
        text.includes('enquire') ||
        text.includes('book keeping') ||
        text.includes('product disclaimer') ||
        href.includes('books.html');

      if (!isExcluded) {
        playCrunchSound();
      }

      const target = el.getAttribute('target');
      
      if (href && !href.startsWith('#') && el.tagName === 'A') {
        if (target === '_blank') return;

        const delay = isExcluded ? 0 : 150;
        e.preventDefault();
        setTimeout(() => {
          window.location.href = href;
        }, delay);
      }
    });
  });

  const logoLink = document.getElementById('logo-link');
  if (logoLink) {
    logoLink.addEventListener('click', (e) => {
      e.preventDefault();
      if (lenisInstance) {
        lenisInstance.scrollTo(0, { duration: 1 });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }

  const footerContent = document.querySelector('.footer-content');
  if (footerContent) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          footerContent.classList.add('visible');
        }
      });
    }, { threshold: 0.2 });

    observer.observe(footerContent);
  }
});

// PWA install prompt
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
});

function triggerInstallApp(e) {
  if (e) e.preventDefault();
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  if (isIOS) {
    alert("To install KB Savouries on your iPhone:\n1. Tap the 'Share' button at the bottom of Safari.\n2. Scroll down and select 'Add to Home Screen'.");
    return;
  }

  if (deferredPrompt) {
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then((choiceResult) => {
      if (choiceResult.outcome === 'accepted') {
        console.log('User accepted the install prompt');
      }
      deferredPrompt = null;
    });
  } else {
    alert("App is already installed, or your browser doesn't support direct installation prompts. You can check your browser menu to install the app.");
  }
}

// Hero slideshow
document.addEventListener('DOMContentLoaded', () => {
  const hero = document.getElementById('video-story');
  if (!hero) return;

  const SLIDE_MS = 3000;   // cover image changes every 3 seconds
  const slides = [...hero.querySelectorAll('.kbh-slide')];
  if (slides.length < 2) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  slides.forEach((s) => {
    const m = (s.style.backgroundImage || '').match(/url\(["']?(.*?)["']?\)/);
    if (m) new Image().src = m[1];
  });

  let current = 0;
  let timer = null;

  function show(i) {
    current = (i + slides.length) % slides.length;
    slides.forEach((s, n) => s.classList.toggle('is-active', n === current));
  }
  function start() { clearInterval(timer); timer = setInterval(() => show(current + 1), SLIDE_MS); }
  function stop() { clearInterval(timer); }

  hero.addEventListener('mouseenter', stop);
  hero.addEventListener('mouseleave', start);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  start();
});
window.playCrunchSound = playCrunchSound;