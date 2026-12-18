(() => {
  // Guard: the popup may inject this script into tabs that already have it.
  const VERSION = "1.9.1";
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
    countdownSec: 20           // warning shown before the tab closes
  };

  // Defaults; the popup overrides these via chrome.storage.sync.
  const DEFAULTS = {
    sessionMinutes: 5,         // continuous scrolling longer than this counts (can be fractional, e.g. 0.5)
    sites: ["instagram.com", "tiktok.com", "x.com"]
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
    <circle cx="21" cy="20" r="4.6" fill="#1b2a35"/>
    <circle cx="39" cy="20" r="4.6" fill="#1b2a35"/>
    <circle cx="22.6" cy="18.4" r="1.5" fill="#ffffff"/>
    <circle cx="40.6" cy="18.4" r="1.5" fill="#ffffff"/>
    <ellipse cx="30" cy="24.5" rx="2.4" ry="1.7" fill="#2e3d4a"/>
    <path d="M30 26.5 Q28.5 29 27 28.5 M30 26.5 Q31.5 29 33 28.5"
          stroke="#2e3d4a" stroke-width="0.8" fill="none" stroke-linecap="round"/>
  `;

  // Melted seal drawn as a white puddle with X eyes.
  const MELTED_SEAL_SVG = `
    <svg viewBox="0 0 160 70" width="180" height="79" aria-hidden="true">
      <ellipse cx="80" cy="60" rx="74" ry="9" fill="#ffffff" stroke="#9fb8c8" stroke-width="2"/>
      <path d="M16 58 C14 40 36 30 62 30 C92 30 110 40 108 56 Z"
            fill="#ffffff" stroke="#9fb8c8" stroke-width="2"/>
      <path d="M50 38 L58 46 M58 38 L50 46 M70 38 L78 46 M78 38 L70 46"
            stroke="#1d4e7a" stroke-width="2" stroke-linecap="round"/>
      <ellipse cx="66" cy="52" rx="7" ry="3" fill="#c9dbe6"/>
      <path d="M120 60 C120 50 124 46 124 38 C124 34 128 34 128 38 C128 46 132 50 132 60 Z"
            fill="#ffffff" stroke="#9fb8c8" stroke-width="1.5"/>
      <circle cx="140" cy="56" r="3" fill="#ffffff" stroke="#9fb8c8" stroke-width="1.5"/>
      <circle cx="24" cy="62" r="2.5" fill="#ffffff" stroke="#9fb8c8" stroke-width="1.5"/>
    </svg>
  `;

  let sessionMs = DEFAULTS.sessionMinutes * 60 * 1000;
  let active = false;          // true only when this page's site is in the user's list

  // Approximate pixels per key press for keyboard scrolling.
  const KEY_PX = { ArrowDown: 300, ArrowUp: 300, PageDown: 800, PageUp: 800, " ": 800 };

  let events = [];             // [{ t, px }] scroll activity inside the rolling window
  let sessionStart = null;
  let lastActivity = 0;
  let lastTouchY = null;
  let triggered = false;       // true while the closing screen is showing
  let closingAlive = false;    // true when the closing screen is the "thank u" version
  let pendingMs = 0;           // scrolling time not yet saved to storage
  let nextAskAt = 0;           // when the seal next asks "are u sealrious?"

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
    active = siteIsListed(settings.sites);
    if (active && !wrapper) {
      createIndicator();
    } else if (!active && wrapper) {
      removeIndicator();
    }
    updateIndicator();
  }

  chrome.storage.sync.get(DEFAULTS, applySettings);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync") {
      chrome.storage.sync.get(DEFAULTS, applySettings);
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
    // Container only positions its children; it has no look of its own.
    wrapper = document.createElement("div");
    wrapper.style.cssText = [
      "position:fixed", "top:10px", "right:10px", "z-index:2147483646",
      "display:flex", "align-items:center", "gap:8px", "pointer-events:none"
    ].join(";");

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
      "display:block", "transform-origin:50% 100%", "pointer-events:auto", "cursor:pointer",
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
      "white-space:nowrap", "pointer-events:auto", "cursor:pointer",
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
    wrapper.append(sealBox, label);
    document.documentElement.appendChild(wrapper);

    updateIndicator();
    indicatorTimer = setInterval(updateIndicator, 1000);
  }

  function removeIndicator() {
    clearInterval(indicatorTimer);
    clearTimeout(bubbleTimer);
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

    const wasted = document.createElement("div");
    wasted.style.cssText = `font:18px ${FONT};margin-top:10px`;
    wasted.textContent = "tallying your time…";

    const countdown = document.createElement("div");
    countdown.style.cssText = `font:18px ${FONT};margin-top:12px;opacity:0.85`;

    const cancel = document.createElement("button");
    cancel.textContent = "cancel";
    cancel.style.cssText = [
      `font:16px ${FONT}`, "color:#fff", "background:#3d9ad6", "border:none",
      "border-radius:999px", "padding:5px 20px", "margin-top:18px", "cursor:pointer"
    ].join(";");
    cancel.addEventListener("click", cancelClose);

    if (!alive) {
      const title = document.createElement("div");
      title.textContent = "the seal has melted";
      overlay.append(graphic, title, wasted, countdown, cancel);
    } else {
      overlay.append(graphic, wasted, countdown, cancel);
    }
    document.documentElement.appendChild(overlay);

    // Total = what is already saved + scrolling not yet saved.
    chrome.storage.local.get({ totalScrollMs: 0 }, ({ totalScrollMs }) => {
      wasted.textContent =
        `you spent ${formatDuration(totalScrollMs + pendingMs)} doomscrolling. eek!`;
    });

    let remaining = CONFIG.countdownSec;
    const render = () => {
      countdown.textContent = `closing this tab in ${remaining}…`;
    };
    render();

    countdownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(countdownTimer);
        countdownTimer = null;
        countdown.textContent = "closing…";
        cancel.remove();
        flushTime();
        chrome.runtime.sendMessage({ type: "close-tab" });
      } else {
        render();
      }
    }, 1000);

    // Block scrolling behind the overlay while the countdown runs.
    overlay.addEventListener("wheel", (e) => e.preventDefault(), { passive: false });
  }

  // Called from the overlay's cancel button. Stops the countdown and starts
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
