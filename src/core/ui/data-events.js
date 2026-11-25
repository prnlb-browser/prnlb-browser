// One shared transport; features listen for domain changes, not other tabs.
const appDataEvents = new EventTarget();
const appDataEventSource = new EventSource("/api/events");
appDataEventSource.onmessage = (message) => {
  try {
    const event = JSON.parse(message.data);
    if (event.type === "data-changed" || event.type === "ready") {
      appDataEvents.dispatchEvent(new CustomEvent("change", { detail: event }));
    } else if (typeof event.phase === "string") {
      appDataEvents.dispatchEvent(new CustomEvent("crawl-progress", { detail: event }));
    }
  } catch (error) {
    console.error("Invalid application event:", error);
  }
};
window.addEventListener("beforeunload", () => appDataEventSource.close());
