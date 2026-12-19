// ForkFirst web push handler. Shows the alert and opens the issue when it is clicked.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "ForkFirst", body: "New issue to pick up" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "ForkFirst", {
      body: data.body || "",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(self.clients.openWindow(url));
});
