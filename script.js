/* Progressive enhancement: all portfolio content and links work without JavaScript. */
(() => {
  const header = document.querySelector('.site-header');
  const toggle = document.querySelector('.menu-toggle');
  const navigation = document.querySelector('#nav-links');
  const mobile = window.matchMedia('(max-width: 760px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const themeToggle = document.querySelector('.theme-toggle');
  let savedTheme;
  try { savedTheme = localStorage.getItem('basil-theme'); } catch (_) {}

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
    themeToggle.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#0b1423' : '#f5f8ff';
  }

  // Dark is the default; only an explicit saved choice of light overrides it.
  applyTheme(savedTheme === 'light' ? 'light' : 'dark');
  themeToggle.hidden = false;
  themeToggle.addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(theme);
    // Private browsing or blocked storage must not prevent switching themes.
    try { localStorage.setItem('basil-theme', theme); } catch (_) {}
  });

  function closeMenu(returnFocus = false) {
    toggle.setAttribute('aria-expanded', 'false');
    navigation.classList.remove('is-open');
    if (returnFocus) toggle.focus();
  }

  toggle.hidden = false;
  header.classList.add('menu-ready');

  // The header is fixed, so the page reserves its height as padding. Measure the
  // rendered height rather than trusting the token: it shifts with the breakpoint,
  // the text size and the browser zoom.
  const syncHeaderSpace = () => {
    const height = header.getBoundingClientRect().height;
    document.documentElement.style.setProperty('--header-space', height + 'px');
  };
  syncHeaderSpace();
  if ('ResizeObserver' in window) new ResizeObserver(syncHeaderSpace).observe(header);
  else window.addEventListener('resize', syncHeaderSpace);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    navigation.classList.toggle('is-open', open);
  });

  navigation.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link) return;
    const wasMobileOpen = mobile.matches && toggle.getAttribute('aria-expanded') === 'true';
    closeMenu();
    // Move keyboard focus out of the collapsed menu to the selected section.
    if (wasMobileOpen) {
      const destination = document.querySelector(link.getAttribute('href'));
      destination.setAttribute('tabindex', '-1');
      destination.focus({ preventScroll: true });
      destination.addEventListener('blur', () => destination.removeAttribute('tabindex'), { once: true });
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') closeMenu(true);
  });
  document.addEventListener('click', (event) => {
    if (!header.contains(event.target)) closeMenu();
  });
  header.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !header.contains(event.relatedTarget)) closeMenu();
  });
  mobile.addEventListener('change', () => {
    const hiddenFocusedLink = mobile.matches && navigation.contains(document.activeElement);
    closeMenu(hiddenFocusedLink);
  });

  // Shows 2027 already, then keeps up with the calendar from 2028 onwards.
  document.querySelector('#current-year').textContent = Math.max(2027, new Date().getFullYear());

  if ('IntersectionObserver' in window) {
    // Enhance the navigation with the section currently in view.
    const links = [...navigation.querySelectorAll('a')];
    const activeSections = new Map();
    const sectionObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => activeSections.set(entry.target.id, entry.isIntersecting));
      const current = links.find((link) => activeSections.get(link.hash.slice(1)));
      links.forEach((link) => {
        if (link === current) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }, { rootMargin: '-15% 0px -45% 0px', threshold: 0 });
    document.querySelectorAll('main section[id]:not(#home)').forEach((section) => sectionObserver.observe(section));

    if (!reducedMotion.matches) {
      const entranceObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !reducedMotion.matches) {
            entry.target.classList.add('is-entering');
            entry.target.addEventListener('animationend', () => entry.target.classList.remove('is-entering'), { once: true });
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.08 });
      document.querySelectorAll('.reveal').forEach((element) => entranceObserver.observe(element));
    }
  }
})();

/* Cursor effects: a springy ring that trails the pointer and wraps around links and
   buttons, plus a signal ping on click. Mouse-style pointers only; switched off
   entirely (and live) when the visitor prefers reduced motion. */
(() => {
  const STIFFNESS = 260; // Higher catches up with the pointer sooner.
  const DAMPING = 25;    // Lower is bouncier.
  const RING_SIZE = 34;
  const WRAP_GAP = 5;    // Space between a wrapped element and the ring.
  const INTERACTIVE = 'a, button, summary, label, [role="button"]';
  const DARK_SURFACES = '.contact-panel, .monogram'; // Dark in both themes.

  const root = document.documentElement;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = { x: 0, y: 0 };
  const position = { x: 0, y: 0, w: RING_SIZE, h: RING_SIZE, r: RING_SIZE / 2 };
  const velocity = { x: 0, y: 0, w: 0, h: 0, r: 0 };
  let ring = null;
  let target = null;
  let targetRadius = 0;
  let visible = false;
  let frame = 0;
  let lastTime = 0;

  const onDark = (event) => event.target instanceof Element && Boolean(event.target.closest(DARK_SURFACES));

  function setTarget(element) {
    if (element === target) return;
    target = element;
    if (!target) return;
    const radius = getComputedStyle(target).borderTopLeftRadius;
    targetRadius = radius.endsWith('%') ? Infinity : parseFloat(radius) || 6;
  }

  // Where the ring wants to be: around the hovered element, or on the pointer.
  function goal() {
    if (target) {
      const box = target.getBoundingClientRect();
      if (!box.width || !box.height) setTarget(null);
      // Very large links would turn the ring into a page-sized box; just grow instead.
      else if (box.width > 560 || box.height > 110) {
        return { x: pointer.x, y: pointer.y, w: 52, h: 52, r: 26 };
      } else {
        const w = box.width + WRAP_GAP * 2;
        const h = box.height + WRAP_GAP * 2;
        return {
          x: box.left + box.width / 2, y: box.top + box.height / 2, w, h,
          r: Math.min(targetRadius + WRAP_GAP, w / 2, h / 2)
        };
      }
    }
    return { x: pointer.x, y: pointer.y, w: RING_SIZE, h: RING_SIZE, r: RING_SIZE / 2 };
  }

  function draw() {
    const w = Math.max(position.w, 0);
    const h = Math.max(position.h, 0);
    ring.style.width = w + 'px';
    ring.style.height = h + 'px';
    ring.style.borderRadius = Math.max(position.r, 0) + 'px';
    ring.style.transform = `translate3d(${position.x - w / 2}px, ${position.y - h / 2}px, 0)`;
  }

  function tick(time) {
    const end = goal();
    const elapsed = Math.min((time - lastTime) / 1000, 1 / 15);
    lastTime = time;
    // Small fixed-size steps keep the spring identical on 60 Hz and 144 Hz screens.
    const steps = Math.max(1, Math.ceil(elapsed * 240));
    const dt = elapsed / steps;
    let moving = false;
    for (const key in position) {
      for (let i = 0; i < steps; i += 1) {
        velocity[key] += ((end[key] - position[key]) * STIFFNESS - velocity[key] * DAMPING) * dt;
        position[key] += velocity[key] * dt;
      }
      if (Math.abs(end[key] - position[key]) > 0.05 || Math.abs(velocity[key]) > 0.5) moving = true;
    }
    if (!moving) {
      Object.assign(position, end);
      for (const key in velocity) velocity[key] = 0;
    }
    draw();
    // Idle when settled. A wrapped element can still move (hover jump, scrolling).
    frame = moving || target ? requestAnimationFrame(tick) : 0;
  }

  function wake() {
    if (frame) return;
    lastTime = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function hide() {
    visible = false;
    setTarget(null);
    ring.classList.remove('is-visible', 'is-wrapping');
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function onMove(event) {
    if (event.pointerType === 'touch') return hide();
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    setTarget(event.target instanceof Element ? event.target.closest(INTERACTIVE) : null);
    ring.classList.toggle('is-wrapping', Boolean(target));
    ring.classList.toggle('is-on-dark', onDark(event));
    if (!visible) {
      // Appear on the pointer instead of flying in from the last known spot.
      visible = true;
      Object.assign(position, { x: pointer.x, y: pointer.y, w: RING_SIZE, h: RING_SIZE, r: RING_SIZE / 2 });
      for (const key in velocity) velocity[key] = 0;
      draw();
      ring.classList.add('is-visible');
    }
    wake();
  }

  function onDown(event) {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    const ping = document.createElement('div');
    ping.className = 'cursor-ping';
    ping.classList.toggle('is-on-dark', onDark(event));
    ping.setAttribute('aria-hidden', 'true');
    ping.style.left = event.clientX + 'px';
    ping.style.top = event.clientY + 'px';
    ping.append(document.createElement('span'), document.createElement('span'));
    // The second wave finishes last, so its end is the end of the ping.
    ping.lastChild.addEventListener('animationend', () => ping.remove());
    document.body.append(ping);
  }

  function update() {
    const enabled = finePointer.matches && !reducedMotion.matches;
    if (enabled === Boolean(ring)) return;
    root.classList.toggle('has-cursor-ring', enabled);
    const listen = enabled ? 'addEventListener' : 'removeEventListener';
    if (enabled) {
      ring = document.createElement('div');
      ring.className = 'cursor-ring';
      ring.setAttribute('aria-hidden', 'true');
      document.body.append(ring);
    }
    document[listen]('pointermove', onMove, { passive: true });
    document[listen]('pointerover', onMove, { passive: true });
    document[listen]('pointerdown', onDown, { passive: true });
    root[listen]('pointerleave', hide);
    if (!enabled) {
      hide();
      ring.remove();
      ring = null;
      document.querySelectorAll('.cursor-ping').forEach((ping) => ping.remove());
    }
  }

  finePointer.addEventListener('change', update);
  reducedMotion.addEventListener('change', update);
  update();
})();
