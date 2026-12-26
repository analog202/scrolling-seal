(() => {
  // Guard: the popup may inject this script into tabs that already have it.
  const VERSION = "1.1.0";
  if (window.__doomscrollCloserVersion === VERSION) return;
  window.__doomscrollCloserVersion = VERSION;

  // ---- Tuning ---------------------------------------------------------------
  const CONFIG = {
    windowMs: 3 * 60 * 1000,   // rolling window for measuring scroll distance
    windowPx: 15000,           // scroll distance within the window that counts as doomscrolling
    breakMs: 60 * 1000,        // a pause this long ends the current session
    scrollingMs: 3000,         // "still scrolling" if the last scroll was this recent
    bubbleMs: 5000,            // how long a speech bubble stays up
    askEveryMs: 30 * 1000,     // while scrolling, the seal asks "are u sealrious?" this often
    countdownSec: 20,          // warning shown before the tab closes
    swipePx: 900,              // how much one on-screen arrow / video change counts as
    dragPx: 4                  // movement before a press counts as a drag, not a click
  };

  // Sites where the feed moves to a new video by changing the page address
  // (TikTok). Each change counts as one swipe.
  const URL_SWIPE_SITES = ["tiktok.com"];

  // Defaults; the popup overrides these via chrome.storage.sync.
  const DEFAULTS = {
    sessionMinutes: 5,         // continuous scrolling longer than this counts (can be fractional, e.g. 0.5)
    sites: ["instagram.com", "tiktok.com", "x.com"],
    pausedSites: []            // sites where tracking is paused from the popup
  };

  // Digital-style font. Falls back to the system monospace font unless
  // "Share Tech Mono" is installed on the computer.
  const FONT = "'Share Tech Mono', ui-monospace, Menlo, Consolas, monospace";
  const SVG_NS = "http://www.w3.org/2000/svg";

  // Speech bubble shadows: a soft shadow at rest, an inset (inverted) shadow on hover.
  const BUBBLE_SHADOW = "0 1px 4px rgba(80,160,220,0.3)";
  const BUBBLE_SHADOW_HOVER = "inset 0 2px 5px rgba(29,78,122,0.35)";

  // Cute white seal pup with a small snout, big glossy eyes, and pink cheeks.
  // Used for the live seal, the speech-bubble seal and the closing screen.
  const HARP_SEAL_INNER = `
    <ellipse cx="30" cy="34" rx="20" ry="3" fill="#dfeef7"/>
    <path d="M4 22 C4 8 16 3 30 3 C45 3 56 9 56 23 C56 35 45 38 30 38 C15 38 4 35 4 22Z"
          fill="#ffffff" stroke="#b8cfdc" stroke-width="1.5"/>
    <circle cx="24" cy="13" r="1" fill="#7f9fb3"/>
    <circle cx="36" cy="13" r="1" fill="#7f9fb3"/>
    <ellipse cx="30" cy="26" rx="7" ry="4.5" fill="#ffffff" stroke="#d3e2ec" stroke-width="1"/>
    <ellipse cx="14" cy="27" rx="3" ry="1.8" fill="#ffc6d6" opacity="0.7"/>
    <ellipse cx="46" cy="27" rx="3" ry="1.8" fill="#ffc6d6" opacity="0.7"/>
    <g class="dc-eyes">
      <circle cx="21" cy="20" r="4.6" fill="#1b2a35"/>
      <circle cx="39" cy="20" r="4.6" fill="#1b2a35"/>
      <circle cx="22.6" cy="18.4" r="1.5" fill="#ffffff"/>
      <circle cx="40.6" cy="18.4" r="1.5" fill="#ffffff"/>
    </g>
    <ellipse cx="30" cy="24.5" rx="2.4" ry="1.7" fill="#2e3d4a"/>
    <path d="M30 26.5 Q28.5 29 27 28.5 M30 26.5 Q31.5 29 33 28.5"
          stroke="#2e3d4a" stroke-width="0.8" fill="none" stroke-linecap="round"/>
  `;

  // The same seal pup, melted: its face (now with X eyes) sinks into a puddle.
  const MELTED_SEAL_SVG = `
    <svg viewBox="0 0 120 56" width="270" height="126" aria-hidden="true" style="display:block">
      <ellipse cx="60" cy="49" rx="55" ry="5" fill="#b5ddf5"/>
      <path d="M5 45 C4 39 13 38 19 37 C27 35 27 25 34 17 C41 9 50 7 60 7
               C71 7 80 10 86 18 C92 26 92 34 100 36 C108 38 117 39 115 45
               C113 51 101 48 93 50 C84 52 78 49 68 51 C58 53 50 49 41 51 C31 53 27 48 19 50 C12 51 6 50 5 45Z"
            fill="#ffffff" stroke="#b8cfdc" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M31 30 Q29 34 29 38 M90 31 Q92 34 92 38" stroke="#d3e2ec" stroke-width="1.5" fill="none" stroke-linecap="round"/>
      <circle cx="53" cy="17" r="1.1" fill="#7f9fb3"/>
      <circle cx="67" cy="17" r="1.1" fill="#7f9fb3"/>
      <ellipse cx="60" cy="34" rx="9" ry="5" fill="#ffffff" stroke="#d3e2ec"/>
      <ellipse cx="40" cy="35" rx="4" ry="2.2" fill="#ffc6d6" opacity="0.8"/>
      <ellipse cx="80" cy="35" rx="4" ry="2.2" fill="#ffc6d6" opacity="0.8"/>
      <path d="M44.5 22.5 L52.5 30.5 M52.5 22.5 L44.5 30.5 M67.5 22.5 L75.5 30.5 M75.5 22.5 L67.5 30.5"
            stroke="#1b2a35" stroke-width="2.6" stroke-linecap="round"/>
      <ellipse cx="60" cy="32.4" rx="2.8" ry="1.9" fill="#2e3d4a"/>
      <path d="M56.5 37.5 Q58.2 35.2 60 36.4 Q61.8 35.2 63.5 37.5"
            stroke="#2e3d4a" stroke-width="1" fill="none" stroke-linecap="round"/>
    </svg>
  `;

  // Blinks every few seconds, with an occasional double blink.
  const BLINK_CSS = `
    .dc-eyes { transform-box: fill-box; transform-origin: 50% 55%; animation: dc-blink 9s infinite; }
    @keyframes dc-blink {
      0%, 36%, 39%, 82%, 85%, 86.5%, 89.5%, 100% { transform: scaleY(1); }
      37.5%, 83.5%, 88% { transform: scaleY(0.08); }
    }
    @media (prefers-reduced-motion: reduce) { .dc-eyes { animation: none; } }
  `;

  let sessionMs = DEFAULTS.sessionMinutes * 60 * 1000;
  let active = false;          // true only when this page's site is listed and not paused

  // Approximate pixels per key press for keyboard scrolling.
  const KEY_PX = { ArrowDown: 300, ArrowUp: 300, PageDown: 800, PageUp: 800, " ": 800 };

  let events = [];             // [{ t, px }] scroll activity inside the rolling window
  let sessionStart = null;
  let lastActivity = 0;
  let lastTouchY = null;
  let lastSwipeAt = 0;
  let triggered = false;       // true while the closing screen is showing
  let closingAlive = false;    // true when the closing screen is the "thank u" version
  let pendingMs = 0;           // scrolling time not yet saved to storage
  let nextAskAt = 0;           // when the seal next asks "are u sealrious?"

  let iconPos = null;          // saved {x, y} of the indicator, or null for the default corner
  let motion = null;           // position, tilt and lift while the seal is being moved
  let drag = null;             // state of an in-progress drag
  let suppressClickUntil = 0;  // ignore the click that ends a drag

  let wrapper = null;          // holds the seal, speech bubble and countdown pill
  let sealBox = null;          // wraps the seal and its speech bubble
  let seal = null;             // the seal (its own element)
  let bubble = null;           // speech bubble
  let bubbleText = null;       // text inside the speech bubble
  let bubbleTimer = null;
  let label = null;            // countdown text inside the pill
  let indicatorTimer = null;

  let overlay = null;
  let countdownTimer = null;

  // ---- Settings -------------------------------------------------------------

  function siteIsListed(sites) {
    const host = location.hostname.replace(/^www\./, "");
    return sites.some((s) => host === s || host.endsWith("." + s));
  }

  function applySettings(settings) {
    sessionMs = settings.sessionMinutes * 60 * 1000;
    active =
      siteIsListed(settings.sites) && !siteIsListed(settings.pausedSites || []);
    if (active && !wrapper) {
      createIndicator();
    } else if (!active && wrapper) {
      removeIndicator();
    }
    updateIndicator();
  }

  chrome.storage.sync.get(DEFAULTS, applySettings);
  chrome.storage.local.get({ iconPos: null }, ({ iconPos: saved }) => {
    iconPos = saved;
    if (wrapper) applyPosition();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync") {
      chrome.storage.sync.get(DEFAULTS, applySettings);
    } else if (area === "local" && changes.iconPos) {
      // Position saved or reset (from this tab or the popup).
      iconPos = changes.iconPos.newValue ?? null;
      applyPosition();
    }
  });

  // ---- Time and melt --------------------------------------------------------

  // Time left before the tab closes for scrolling too long.
  // Starts at the full limit and counts down while scrolling.
  function remainingMs(now) {
    if (sessionStart === null || now - lastActivity > CONFIG.breakMs) return sessionMs;
    return Math.max(0, sessionMs - (now - sessionStart));
  }

  // 0 = seal fresh, 1 = fully melted. Based only on time spent scrolling.
  function meltProgress(now) {
    return Math.min(1, Math.max(0, 1 - remainingMs(now) / sessionMs));
  }

  function isScrolling(now) {
    return sessionStart !== null && now - lastActivity < CONFIG.scrollingMs;
  }

  // mm:ss
  function formatClock(ms) {
    const total = Math.ceil(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  // "1h 4m", "12m 5s", or "45s"
  function formatDuration(ms) {
    const total = Math.floor(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  // ---- Total time spent scrolling -------------------------------------------

  // Adds the time since the last scroll to the pending total, if it was
  // still the same scrolling session (a longer pause is not counted).
  function trackTime(now) {
    if (lastActivity && now - lastActivity <= CONFIG.breakMs) {
      pendingMs += now - lastActivity;
    }
  }

  function flushTime() {
    if (pendingMs <= 0) return;
    const add = pendingMs;
    pendingMs = 0;
    chrome.storage.local.get({ totalScrollMs: 0 }, ({ totalScrollMs }) => {
      chrome.storage.local.set({ totalScrollMs: totalScrollMs + add });
    });
  }

  // ---- Position -------------------------------------------------------------

  // Keeps a saved position on screen (the window may have been resized).
  function clampedPos(p) {
    if (!p) return null;
    const w = wrapper ? wrapper.offsetWidth : 120;
    const h = wrapper ? wrapper.offsetHeight : 60;
    return {
      x: Math.min(Math.max(0, p.x), Math.max(0, window.innerWidth - w)),
      y: Math.min(Math.max(0, p.y), Math.max(0, window.innerHeight - h))
    };
  }

  // Places the indicator at the saved spot, or in the top-right corner.
  function applyPosition() {
    if (!wrapper) return;
    if (motion && iconPos) return; // still gliding there
    stopMotion();
    const p = clampedPos(iconPos);
    if (p) {
      wrapper.style.left = p.x + "px";
      wrapper.style.top = p.y + "px";
      wrapper.style.right = "auto";
    } else {
      wrapper.style.left = "auto";
      wrapper.style.top = "10px";
      wrapper.style.right = "10px";
    }
  }

  window.addEventListener("resize", applyPosition);

  // ---- Indicator (seal, speech bubble, countdown pill) ----------------------

  function updateIndicator() {
    if (!seal) return;
    const now = Date.now();

    // While scrolling, the seal periodically asks "are u sealrious?"
    if (!triggered && isScrolling(now) && now >= nextAskAt) {
      nextAskAt = now + CONFIG.askEveryMs;
      showBubble("are u sealrious?");
    }

    const p = triggered ? 1 : meltProgress(now);
    // Stretch wider and squash down as it melts. Stays round while the
    // closing screen shows the live seal.
    const squash = closingAlive ? 0 : p;
    seal.style.transform = `scale(${1 + 0.6 * squash}, ${1 - 0.7 * squash})`;
    seal.style.opacity = String(1 - 0.25 * squash);

    if (triggered) {
      label.textContent = closingAlive ? "closing" : "melted";
    } else {
      label.textContent = "melts in " + formatClock(remainingMs(now));
    }
  }

  function createIndicator() {
    // Container holds the seal and pill. Dragging it moves the whole indicator.
    wrapper = document.createElement("div");
    wrapper.style.cssText = [
      "position:fixed", "z-index:2147483646", "pointer-events:auto",
      "display:flex", "align-items:center", "gap:8px",
      "cursor:grab", "touch-action:none", "user-select:none"
    ].join(";");

    const style = document.createElement("style");
    style.textContent = BLINK_CSS;

    label = document.createElement("span");
    label.style.cssText = [
      `font:14px/1 ${FONT}`, "color:#1d4e7a", "background:rgba(214,240,255,0.92)",
      "padding:4px 10px", "border-radius:999px", "border:1px solid #9fb8c8",
      "box-shadow:0 1px 3px rgba(80,160,220,0.3)", "white-space:nowrap",
      "font-variant-numeric:tabular-nums"
    ].join(";");

    // Box around the seal so the speech bubble can be placed relative to it.
    sealBox = document.createElement("div");
    sealBox.style.cssText = "position:relative;flex:none";

    seal = document.createElementNS(SVG_NS, "svg");
    seal.setAttribute("viewBox", "0 0 60 40");
    seal.setAttribute("width", "88");
    seal.setAttribute("height", "59");
    seal.style.cssText = [
      "display:block", "transform-origin:50% 100%", "cursor:pointer",
      "transition:filter 0.15s ease"
    ].join(";");
    seal.innerHTML = HARP_SEAL_INNER;
    seal.addEventListener("click", onSealClick);
    // Hover glow shows the seal can be clicked.
    seal.addEventListener("mouseenter", () => {
      seal.style.filter = "drop-shadow(0 0 4px rgba(80,160,220,0.9)) drop-shadow(0 2px 6px rgba(29,78,122,0.35))";
    });
    seal.addEventListener("mouseleave", () => {
      seal.style.filter = "";
    });

    // Small speech bubble under the seal, with its tail pointing up at the seal.
    bubble = document.createElement("div");
    bubble.style.cssText = [
      "position:absolute", "top:calc(100% + 8px)", "left:50%", "transform:translateX(-50%)",
      "display:none", "background:#ffffff",
      "border:1px solid #9fb8c8", "border-radius:10px", "padding:4px 7px",
      "white-space:nowrap", "cursor:pointer",
      `box-shadow:${BUBBLE_SHADOW}`
    ].join(";");

    bubbleText = document.createElement("span");
    bubbleText.style.cssText = `font:12px/1 ${FONT};color:#1d4e7a`;

    const tail = document.createElement("span");
    tail.style.cssText = [
      "position:absolute", "top:-5px", "left:50%", "margin-left:-4px", "width:8px", "height:8px",
      "background:#ffffff", "border-left:1px solid #9fb8c8", "border-top:1px solid #9fb8c8",
      "transform:rotate(45deg)"
    ].join(";");

    bubble.append(bubbleText, tail);

    // Inverted (inset) shadow on hover shows the bubble can be clicked.
    bubble.addEventListener("mouseenter", () => {
      bubble.style.boxShadow = BUBBLE_SHADOW_HOVER;
    });
    bubble.addEventListener("mouseleave", () => {
      bubble.style.boxShadow = BUBBLE_SHADOW;
    });
    bubble.addEventListener("click", () => {
      hideBubble();
      showClosing(true);
    });

    sealBox.append(seal, bubble);
    wrapper.append(style, sealBox, label);
    document.documentElement.appendChild(wrapper);

    wrapper.addEventListener("pointerdown", onDragStart);

    applyPosition();
    updateIndicator();
    indicatorTimer = setInterval(updateIndicator, 1000);
  }

  function removeIndicator() {
    clearInterval(indicatorTimer);
    clearTimeout(bubbleTimer);
    drag = null;
    stopMotion();
    wrapper.remove();
    wrapper = null;
    sealBox = null;
    seal = null;
    bubble = null;
    bubbleText = null;
    label = null;
    indicatorTimer = null;
    bubbleTimer = null;
  }

  // ---- Dragging -------------------------------------------------------------

  // Listen on the whole window so a fast drag can't slip off the seal.
  window.addEventListener("pointermove", onDragMove, true);
  window.addEventListener("pointerup", onDragEnd, true);
  window.addEventListener("pointercancel", onDragEnd, true);

  function onDragStart(e) {
    if (e.button !== 0 || (bubble && bubble.contains(e.target))) return;
    // If it is still gliding, pick it up from where it is now.
    const at = motion || { x: wrapper.offsetLeft, y: wrapper.offsetTop };
    drag = {
      id: e.pointerId,
      offsetX: e.clientX - at.x,
      offsetY: e.clientY - at.y,
      startX: e.clientX,
      startY: e.clientY,
      moved: false
    };
  }

  function onDragMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (e.buttons === 0) { // released outside the window
      onDragEnd(e);
      return;
    }
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < CONFIG.dragPx) return;
      drag.moved = true;
      // Capture only once it is a drag: capturing on press would take the
      // click away from the seal.
      wrapper.setPointerCapture(e.pointerId);
      wrapper.style.cursor = "grabbing";
      startMotion();
    }
    const p = clampedPos({ x: e.clientX - drag.offsetX, y: e.clientY - drag.offsetY });
    motion.targetX = p.x;
    motion.targetY = p.y;
  }

  function onDragEnd(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const wasMoved = drag.moved;
    drag = null;
    wrapper.style.cursor = "grab";
    if (!wasMoved) return;

    // Keep the click that ends a drag from also counting as a seal click.
    suppressClickUntil = Date.now() + 300;
    // The seal glides the rest of the way and settles by itself.
    iconPos = { x: Math.round(motion.targetX), y: Math.round(motion.targetY) };
    chrome.storage.local.set({ iconPos });
  }

  // While moving, the seal trails the pointer, tilts with its speed like it is
  // hanging from it, and swings to rest after being let go.
  function startMotion() {
    if (motion) return;
    const x = wrapper.offsetLeft;
    const y = wrapper.offsetTop;
    motion = {
      x, y, targetX: x, targetY: y,
      tilt: 0, tiltSpeed: 0, scale: 1,
      last: performance.now(), frame: 0
    };
    wrapper.style.right = "auto";
    wrapper.style.transformOrigin = "50% 0";
    motion.frame = requestAnimationFrame(stepMotion);
  }

  function stepMotion(now) {
    const m = motion;
    if (!m) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dt = Math.min(0.032, Math.max(0.001, (now - m.last) / 1000));
    m.last = now;

    // Ease toward the pointer.
    const follow = calm ? 1 : 1 - Math.exp(-dt / 0.075);
    const dx = (m.targetX - m.x) * follow;
    m.x += dx;
    m.y += (m.targetY - m.y) * follow;

    // Springy tilt: leans by horizontal speed, then swings back to level.
    const lean = calm ? 0 : Math.max(-11, Math.min(11, (dx / dt) * 0.012));
    m.tiltSpeed += ((lean - m.tilt) * 130 - m.tiltSpeed * 9) * dt;
    m.tilt += m.tiltSpeed * dt;

    // Lifts slightly while held.
    m.scale += ((drag && !calm ? 1.06 : 1) - m.scale) * (1 - Math.exp(-dt / 0.1));

    wrapper.style.left = m.x + "px";
    wrapper.style.top = m.y + "px";
    wrapper.style.transform = `rotate(${m.tilt.toFixed(3)}deg) scale(${m.scale.toFixed(4)})`;

    const settled =
      !drag &&
      Math.hypot(m.targetX - m.x, m.targetY - m.y) < 0.3 &&
      Math.abs(m.tilt) < 0.05 && Math.abs(m.tiltSpeed) < 0.5 &&
      Math.abs(m.scale - 1) < 0.001;
    if (settled) {
      stopMotion();
      applyPosition();
    } else {
      m.frame = requestAnimationFrame(stepMotion);
    }
  }

  function stopMotion() {
    if (!motion) return;
    cancelAnimationFrame(motion.frame);
    motion = null;
    wrapper.style.transform = "";
  }

  // ---- Speech bubbles -------------------------------------------------------

  // Shows a speech bubble with the given text for a few seconds.
  function showBubble(text) {
    if (!bubble || triggered) return;
    bubbleText.textContent = text;
    bubble.style.display = "block";
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(hideBubble, CONFIG.bubbleMs);
  }

  // Clicking the seal while scrolling shows "please stop."
  function onSealClick() {
    if (Date.now() < suppressClickUntil) return;
    if (triggered || !isScrolling(Date.now())) return;
    showBubble("please stop.");
  }

  function hideBubble() {
    clearTimeout(bubbleTimer);
    bubbleTimer = null;
    if (bubble) bubble.style.display = "none";
  }

  // ---- Detection ------------------------------------------------------------

  function record(px) {
    if (!active || triggered || !px) return;
    const now = Date.now();
    trackTime(now);
    if (sessionStart === null || now - lastActivity > CONFIG.breakMs) {
      sessionStart = now;
      nextAskAt = now + CONFIG.askEveryMs;
    }
    lastActivity = now;
    events.push({ t: now, px: Math.abs(px) });
    check(now);
    updateIndicator();
  }

  function check(now) {
    events = events.filter((e) => now - e.t <= CONFIG.windowMs);
    const windowPx = events.reduce((sum, e) => sum + e.px, 0);
    const sessionLong = now - sessionStart >= sessionMs;
    if (windowPx >= CONFIG.windowPx || sessionLong) {
      showClosing(false);
    }
  }

  // One on-screen arrow click or one video change counts as a swipe.
  // Two signals in quick succession (the click and the address change it
  // causes) are counted once.
  function countSwipe() {
    const now = Date.now();
    if (now - lastSwipeAt < 400) return;
    lastSwipeAt = now;
    record(CONFIG.swipePx);
  }

  // Clicks on on-screen arrows / next-previous buttons (e.g. TikTok's side arrows).
  // Matches the element's aria-label, title or data-e2e attributes.
  window.addEventListener(
    "click",
    (e) => {
      const el = e.target?.closest?.("[aria-label],[title],[data-e2e]");
      if (!el) return;
      const hint = [
        el.getAttribute("aria-label"),
        el.getAttribute("title"),
        el.getAttribute("data-e2e")
      ].filter(Boolean).join(" ");
      if (/\b(arrow|next|prev|previous|up|down|chevron|swipe)\b/i.test(hint)) {
        countSwipe();
      }
    },
    true
  );

  // On sites that switch videos by changing the address, each change is a swipe.
  // Content scripts can't see the page's own history calls, so this checks the address.
  if (URL_SWIPE_SITES.some((h) => location.hostname === h || location.hostname.endsWith("." + h))) {
    let lastPath = location.pathname;
    setInterval(() => {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        countSwipe();
      }
    }, 400);
  }

  // ---- Closing screen -------------------------------------------------------

  // The closing screen. alive = false: the melted seal (automatic).
  // alive = true: the living seal saying "thank u" (opened from a bubble).
  // Both count the same time and run the same countdown.
  function showClosing(alive) {
    if (triggered) return;
    triggered = true;
    closingAlive = alive;
    hideBubble();
    updateIndicator();

    overlay = document.createElement("div");
    overlay.style.cssText = [
      "position:fixed", "inset:0", "z-index:2147483647",
      "background:rgba(214,240,255,0.96)", "color:#1d4e7a",
      "display:flex", "flex-direction:column",
      "align-items:center", "justify-content:center",
      `font:32px/1.1 ${FONT}`, "text-align:center", "padding:24px"
    ].join(";");

    const graphic = document.createElement("div");
    if (alive) {
      graphic.innerHTML = `
        <div style="position:relative;display:inline-block;margin-bottom:10px">
          <div style="font:16px/1 ${FONT};color:#1d4e7a;background:#ffffff;border:1px solid #9fb8c8;border-radius:10px;padding:5px 10px">thank u</div>
          <span style="position:absolute;bottom:-5px;left:50%;margin-left:-4px;width:8px;height:8px;background:#ffffff;border-right:1px solid #9fb8c8;border-bottom:1px solid #9fb8c8;transform:rotate(45deg)"></span>
        </div>
        <div><svg viewBox="0 0 60 40" width="120" height="80" aria-hidden="true">${HARP_SEAL_INNER}</svg></div>
      `;
    } else {
      graphic.innerHTML = MELTED_SEAL_SVG;
    }

    const line = (css, text = "") => {
      const el = document.createElement("div");
      el.style.cssText = css;
      el.textContent = text;
      return el;
    };

    // One big number to read first; everything else is small and spaced out.
    const time = line(`font:64px/1 ${FONT};margin:8px 0`, "…");
    const stats = line(`font:18px/1.2 ${FONT};margin-top:28px`);
    stats.append(line("", "you spent"), time, line("", "doomscrolling. eek!"));

    // Countdown: a bar that empties, with the seconds under it.
    const bar = line("height:100%;width:100%;background:#7fc8f8;transition:width 1s linear");
    const track = line("width:240px;height:6px;background:#ffffff;margin-top:36px");
    track.append(bar);
    const countdown = line(`font:16px/1 ${FONT};margin-top:10px`);

    const cancel = document.createElement("button");
    cancel.textContent = "keep tab open";
    cancel.style.cssText = [
      `font:18px/1 ${FONT}`, "color:#1d4e7a", "background:#ffffff", "border:1px solid #7fc8f8",
      "border-radius:4px", "padding:10px 20px", "margin-top:24px", "cursor:pointer"
    ].join(";");
    cancel.addEventListener("mouseenter", () => { cancel.style.background = "#d6f0ff"; });
    cancel.addEventListener("mouseleave", () => { cancel.style.background = "#ffffff"; });
    cancel.addEventListener("click", cancelClose);

    overlay.append(graphic);
    if (!alive) overlay.append(line(`font:28px/1.1 ${FONT};margin-top:14px`, "the seal has melted"));
    overlay.append(stats, track, countdown, cancel);
    document.documentElement.appendChild(overlay);

    // Total = what is already saved + scrolling not yet saved.
    chrome.storage.local.get({ totalScrollMs: 0 }, ({ totalScrollMs }) => {
      time.textContent = formatDuration(totalScrollMs + pendingMs);
    });

    let remaining = CONFIG.countdownSec;
    const render = () => {
      countdown.textContent = `tab closes in ${remaining}`;
      bar.style.width = `${(remaining / CONFIG.countdownSec) * 100}%`;
    };
    render();

    countdownTimer = setInterval(() => {
      remaining -= 1;
      render();
      if (remaining <= 0) {
        clearInterval(countdownTimer);
        countdownTimer = null;
        countdown.textContent = "closing…";
        cancel.remove();
        flushTime();
        chrome.runtime.sendMessage({ type: "close-tab" });
      }
    }, 1000);

    // Block scrolling behind the overlay while the countdown runs.
    overlay.addEventListener("wheel", (e) => e.preventDefault(), { passive: false });
  }

  // Called from the overlay's "keep tab open" button. Stops the countdown and starts
  // the detection counters over, so the warning only returns if scrolling
  // builds up again.
  function cancelClose() {
    clearInterval(countdownTimer);
    countdownTimer = null;
    overlay.remove();
    overlay = null;
    triggered = false;
    closingAlive = false;
    events = [];
    sessionStart = null;
    lastActivity = 0;
    updateIndicator();
  }

  // ---- Activity listeners ---------------------------------------------------

  // Save scrolling time every few seconds, and when the page is left.
  setInterval(flushTime, 5000);
  window.addEventListener("pagehide", flushTime);

  window.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey) return; // pinch-zoom, not scrolling
      const scale = e.deltaMode === 1 ? 16 : 1; // lines -> pixels
      record(e.deltaY * scale);
    },
    { passive: true }
  );

  window.addEventListener(
    "touchstart",
    (e) => {
      lastTouchY = e.touches[0]?.clientY ?? null;
    },
    { passive: true }
  );

  window.addEventListener(
    "touchmove",
    (e) => {
      const y = e.touches[0]?.clientY;
      if (lastTouchY !== null && y !== undefined) {
        record(y - lastTouchY);
      }
      lastTouchY = y ?? null;
    },
    { passive: true }
  );

  window.addEventListener(
    "touchend",
    () => {
      lastTouchY = null;
    },
    { passive: true }
  );

  window.addEventListener(
    "keydown",
    (e) => {
      const target = e.target;
      if (target?.matches?.("input, textarea, select, [contenteditable='true']")) return;
      const px = KEY_PX[e.key];
      if (px) record(e.key === "ArrowUp" || e.key === "PageUp" ? -px : px);
    },
    { passive: true }
  );
})();
