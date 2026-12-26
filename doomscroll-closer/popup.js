const $ = (id) => document.getElementById(id);

// Sites offered out of the box. The colour is only used for the letter tile
// shown when Chrome has no icon stored for the site yet.
const PRESETS = [
  { host: "instagram.com", name: "instagram", color: "#c13584" },
  { host: "tiktok.com", name: "tiktok", color: "#222222" },
  { host: "x.com", name: "x", color: "#222222" },
  { host: "youtube.com", name: "youtube", color: "#d93025" },
  { host: "facebook.com", name: "facebook", color: "#1877f2" },
  { host: "reddit.com", name: "reddit", color: "#d93a00" },
  { host: "threads.com", name: "threads", color: "#222222" },
  { host: "pinterest.com", name: "pinterest", color: "#bd081c" },
  { host: "snapchat.com", name: "snapchat", color: "#8a7a00" },
  { host: "twitch.tv", name: "twitch", color: "#7c3aed" },
  { host: "linkedin.com", name: "linkedin", color: "#0a66c2" },
  { host: "tumblr.com", name: "tumblr", color: "#36465d" }
];
const MIN_SECONDS = 10;
const MAX_SECONDS = 180 * 60;

let sites = [];  // sites being watched
let pausedSites = [];
let seconds = 300;
let currentHost = null;

const covers = (site, host) => host === site || host.endsWith("." + site);
const nameOf = (host) => PRESETS.find((p) => p.host === host)?.name || host;

// ---- Saving -----------------------------------------------------------------

let statusTimer;
function showStatus(text, kind = "ok") {
  clearTimeout(statusTimer);
  $("status").textContent = text;
  $("status").className = kind;
  if (kind === "ok") {
    statusTimer = setTimeout(() => {
      $("status").textContent = "changes save automatically";
      $("status").className = "";
    }, 2000);
  }
}

// Every change goes through here, so there is no save button.
async function save(message = "saved!") {
  try {
    await chrome.storage.sync.set({ sessionMinutes: seconds / 60, sites, pausedSites });
    showStatus(message);
  } catch (err) {
    showStatus("couldn't save, try again", "error");
  }
}

// ---- Site icons -------------------------------------------------------------

function faviconUrl(pageUrl) {
  const url = new URL(chrome.runtime.getURL("/_favicon/"));
  url.searchParams.set("pageUrl", pageUrl);
  url.searchParams.set("size", "32");
  return url.toString();
}

async function loadFavicon(pageUrl) {
  const img = new Image();
  img.src = faviconUrl(pageUrl);
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  canvas.getContext("2d").drawImage(img, 0, 0, 32, 32);
  return canvas.toDataURL();
}

// Chrome returns a plain globe for sites it has no icon for. Load that once so
// it can be recognised and replaced with a letter tile.
const blankIcon = loadFavicon("https://no-such-site.invalid/").catch(() => null);
const iconCache = new Map();

function siteIcon(host) {
  if (!iconCache.has(host)) {
    iconCache.set(host, (async () => {
      const blank = await blankIcon;
      for (const url of [`https://www.${host}/`, `https://${host}/`]) {
        const icon = await loadFavicon(url).catch(() => null);
        if (icon && icon !== blank) return icon;
      }
      return null;
    })());
  }
  return iconCache.get(host);
}

function fillIcon(el, host) {
  el.textContent = host[0];
  // Pale tile with a coloured letter.
  const color = PRESETS.find((p) => p.host === host)?.color || "#4a7190";
  el.style.color = color;
  el.style.background = `color-mix(in srgb, ${color} 14%, white)`;
  siteIcon(host).then((src) => {
    if (!src) return;
    const img = new Image();
    img.alt = "";
    img.src = src;
    el.style.background = "none";
    el.replaceChildren(img);
  });
}

// ---- Sites ------------------------------------------------------------------

// Turns "https://www.Reddit.com/r/all" into "reddit.com".
function normalizeSite(raw) {
  return raw.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#:]/)[0].replace(/^www\./, "");
}

function setWatched(host, on) {
  sites = sites.filter((s) => s !== host);
  // Adding or removing a site also clears an old pause on it.
  pausedSites = pausedSites.filter((p) => !covers(host, p) && !covers(p, host));
  if (on) {
    sites.push(host);
    injectIntoOpenTabs();
  }
  render();
  save(on ? `watching ${nameOf(host)}` : `removed ${nameOf(host)}`);
}

function iconAndName(host) {
  const icon = document.createElement("span");
  icon.className = "icon";
  fillIcon(icon, host);
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = nameOf(host);
  name.title = host;
  return [icon, name];
}

// The list shows only the sites being watched.
function renderSites() {
  $("sites").replaceChildren(...sites.map((host) => {
    const row = document.createElement("li");
    row.append(...iconAndName(host));
    if (pausedSites.some((p) => covers(host, p))) {
      const note = document.createElement("small");
      note.textContent = "paused";
      row.append(note);
    }
    const remove = document.createElement("button");
    remove.className = "remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `remove ${nameOf(host)}`);
    remove.addEventListener("click", () => {
      setWatched(host, false);
      $("addToggle").focus();
    });
    row.append(remove);
    return row;
  }));
  if (sites.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "none yet, the seal is napping";
    $("sites").append(empty);
  }

  // The dropdown offers the common sites that aren't being watched yet.
  $("options").replaceChildren(...PRESETS.filter((p) => !sites.includes(p.host)).map(({ host }) => {
    const option = document.createElement("button");
    option.append(...iconAndName(host));
    option.addEventListener("click", () => {
      setWatched(host, true);
      closePanel();
    });
    return option;
  }));
}

function closePanel() {
  $("addPanel").hidden = true;
  $("addToggle").setAttribute("aria-expanded", "false");
  $("addToggle").focus();
}

$("addToggle").addEventListener("click", () => {
  if (!$("addPanel").hidden) {
    closePanel();
    return;
  }
  $("addPanel").hidden = false;
  $("addToggle").setAttribute("aria-expanded", "true");
  $("options").scrollTop = 0;
  $("addPanel").scrollIntoView({ block: "center" });
});

$("addForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const host = normalizeSite($("newSite").value);
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) {
    showStatus("enter a site like 9gag.com", "error");
    return;
  }
  $("newSite").value = "";
  setWatched(host, true);
  closePanel();
});

// Loads the content script into tabs that are already open. content.js ignores
// tabs whose site isn't watched, and tabs that already have it.
async function injectIntoOpenTabs() {
  for (const tab of await chrome.tabs.query({})) {
    if (!tab.id || !/^https?:/.test(tab.url || "")) continue;
    chrome.scripting
      .executeScript({ target: { tabId: tab.id }, files: ["content.js"] })
      .catch(() => {}); // some pages (e.g. the Chrome Web Store) can't be scripted
  }
}

// ---- The site in the current tab --------------------------------------------

function renderCurrent() {
  const action = $("currentAction");
  if (!currentHost) {
    $("currentIcon").textContent = "–";
    $("currentHost").textContent = "no website open";
    $("currentState").textContent = "open one to control it here";
    action.hidden = true;
    return;
  }
  const site = sites.find((s) => covers(s, currentHost));
  const paused = pausedSites.some((p) => covers(p, currentHost));
  fillIcon($("currentIcon"), site || PRESETS.find((p) => covers(p.host, currentHost))?.host || currentHost);
  $("currentHost").textContent = currentHost;
  $("currentState").textContent = !site ? "not being watched" : paused ? "paused" : "seal is watching";
  action.hidden = false;
  action.textContent = !site ? "watch" : paused ? "resume" : "pause";
}

$("currentAction").addEventListener("click", () => {
  const site = sites.find((s) => covers(s, currentHost));
  if (!site) {
    setWatched(PRESETS.find((p) => covers(p.host, currentHost))?.host || currentHost, true);
    return;
  }
  const paused = pausedSites.some((p) => covers(p, currentHost));
  pausedSites = paused
    ? pausedSites.filter((p) => !covers(p, currentHost))
    : [...pausedSites, currentHost];
  render();
  save(paused ? `resumed on ${currentHost}` : `paused on ${currentHost}`);
});

// ---- Time limit -------------------------------------------------------------

function showTimeInput() {
  const unit = seconds < 60 ? 1 : 60;
  $("timeUnit").value = String(unit);
  $("timeValue").value = Math.round((seconds / unit) * 100) / 100;
  setArrowSteps();
}

// The arrows move by 1 minute, or by 5 seconds.
function setArrowSteps() {
  const inSeconds = $("timeUnit").value === "1";
  $("timeValue").min = inSeconds ? MIN_SECONDS : 1;
  $("timeValue").max = inSeconds ? MAX_SECONDS : MAX_SECONDS / 60;
  $("timeValue").step = inSeconds ? 5 : 1;
}

// Waits for a pause in typing: typing "15" must not briefly set a 1 minute
// limit, which could close a tab that is already past it.
let typingTimer = null;
function commitTime() {
  clearTimeout(typingTimer);
  typingTimer = null;
  const value = Math.round(Number($("timeValue").value) * Number($("timeUnit").value));
  if (!(value >= MIN_SECONDS && value <= MAX_SECONDS)) {
    showStatus("use 10 seconds to 180 minutes", "error");
    return;
  }
  if (value === seconds) {
    showStatus("saved!");
    return;
  }
  seconds = value;
  save();
}
$("timeValue").addEventListener("input", () => {
  clearTimeout(typingTimer);
  typingTimer = setTimeout(commitTime, 800);
});
$("timeValue").addEventListener("change", commitTime);
$("timeUnit").addEventListener("change", () => {
  setArrowSteps();
  commitTime();
});
// Closing the menu right after typing still saves.
window.addEventListener("pagehide", () => {
  if (typingTimer) commitTime();
});

// ---- Reset position ---------------------------------------------------------

$("reset").addEventListener("click", async () => {
  await chrome.storage.local.remove("iconPos");
  showStatus("seal is back in its corner");
});

// ---- Start ------------------------------------------------------------------

function render() {
  renderSites();
  renderCurrent();
}

(async () => {
  const saved = await chrome.storage.sync.get({
    sessionMinutes: 5,
    sites: ["instagram.com", "tiktok.com", "x.com"],
    pausedSites: []
  });
  seconds = Math.round(saved.sessionMinutes * 60);
  sites = saved.sites;
  pausedSites = saved.pausedSites;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (/^https?:/.test(tab?.url || "")) {
    currentHost = new URL(tab.url).hostname.replace(/^www\./, "");
  }
  showTimeInput();
  render();
})();
