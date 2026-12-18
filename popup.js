const minutesInput = document.getElementById("minutes");
const unitSelect = document.getElementById("unit");
const siteList = document.getElementById("sites");
const newSiteInput = document.getElementById("newSite");
const status = document.getElementById("status");

const DEFAULT_SITES = ["instagram.com", "tiktok.com", "x.com"];

let sites = [];

function showStatus(message, isError = false) {
  status.textContent = message;
  status.className = isError ? "error" : "";
}

// Turns "https://www.Reddit.com/r/all" into "reddit.com".
function normalizeSite(raw) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split("/")[0]
    .replace(/^www\./, "");
}

function renderSites() {
  siteList.textContent = "";
  if (sites.length === 0) {
    const empty = document.createElement("li");
    empty.textContent = "no sites added";
    siteList.appendChild(empty);
    return;
  }
  for (const site of sites) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = site;

    const remove = document.createElement("button");
    remove.className = "link";
    remove.textContent = "remove";
    remove.addEventListener("click", () => {
      sites = sites.filter((s) => s !== site);
      renderSites();
    });

    li.append(name, remove);
    siteList.appendChild(li);
  }
}

function addSite() {
  const site = normalizeSite(newSiteInput.value);
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site)) {
    showStatus("enter a domain like reddit.com", true);
    return;
  }
  if (!sites.includes(site)) {
    sites.push(site);
  }
  newSiteInput.value = "";
  renderSites();
  showStatus("");
}

// Switching units keeps the same amount of time (5 min <-> 300 seconds).
unitSelect.addEventListener("change", () => {
  const value = Number(minutesInput.value);
  if (!Number.isFinite(value)) return;
  if (unitSelect.value === "seconds") {
    minutesInput.value = Math.round(value * 60);
    minutesInput.min = 10;
    minutesInput.max = 10800;
  } else {
    minutesInput.value = Math.round((value / 60) * 10) / 10 || 1;
    minutesInput.min = 1;
    minutesInput.max = 180;
  }
});

// Loads the content script into tabs that are already open. Without this,
// a site added later only starts working after its tab is reloaded.
// content.js ignores tabs whose site isn't in the list, so this is safe.
async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id || !/^https?:/.test(tab.url || "")) continue;
    chrome.scripting
      .executeScript({ target: { tabId: tab.id }, files: ["content.js"] })
      .catch(() => {}); // some pages (e.g. the Chrome Web Store) can't be scripted
  }
}

chrome.storage.sync.get(
  { sessionMinutes: 5, sites: DEFAULT_SITES },
  (settings) => {
    // Stored as minutes (can be fractional). Show seconds when under a minute.
    if (settings.sessionMinutes < 1) {
      unitSelect.value = "seconds";
      minutesInput.min = 10;
      minutesInput.max = 10800;
      minutesInput.value = Math.round(settings.sessionMinutes * 60);
    } else {
      unitSelect.value = "minutes";
      minutesInput.min = 1;
      minutesInput.max = 180;
      minutesInput.value = settings.sessionMinutes;
    }
    sites = settings.sites;
    renderSites();
  }
);

document.getElementById("add").addEventListener("click", addSite);
newSiteInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addSite();
});

document.getElementById("save").addEventListener("click", () => {
  const value = Number(minutesInput.value);
  const seconds = unitSelect.value === "seconds" ? value : value * 60;
  if (!Number.isFinite(seconds) || seconds < 10 || seconds > 10800) {
    showStatus("enter 10 seconds to 180 minutes", true);
    return;
  }
  if (sites.length === 0) {
    showStatus("add at least one site", true);
    return;
  }
  const sessionMinutes = seconds / 60;
  const label = seconds < 60 ? `${seconds} sec` : `${Math.round(sessionMinutes * 10) / 10} min`;
  chrome.storage.sync.set({ sessionMinutes, sites }, () => {
    showStatus(`saved: ${label} on ${sites.length} site(s)`);
    injectIntoOpenTabs();
  });
});
