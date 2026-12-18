// Service worker: closes the tab that sent the "close-tab" message.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "close-tab" && sender.tab?.id !== undefined) {
    chrome.tabs.remove(sender.tab.id);
  }
});
