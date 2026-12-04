/* ConvertIt service worker: offline app shell, long-lived asset cache, and the
 * Web Share Target endpoint. Plain JS on purpose; it is served as-is from /sw.js. */

// Replaced at build time (vite.config.ts), so every deploy ships a new worker
// and open tabs are offered the update.
const BUILD_ID = "__BUILD_ID__";
const SHELL_CACHE = "convertit-shell-v2";
// Hashed build files (/assets) and versioned vendor files (/vendor/<pkg>/<version>) never change.
const ASSET_CACHE = "convertit-assets-v1";
// Must match SHARE_CACHE in src/features/share/shareInbox.ts.
const SHARE_CACHE = "convertit-share";
const KEEP = [SHELL_CACHE, ASSET_CACHE, SHARE_CACHE];
const MAX_BUILD_ASSETS = 150;

// A new worker waits until the user accepts the "Update available" prompt
// (src/features/pwa/updatePrompt.ts), so a deploy never swaps code under an
// open tab. The first install has no tab to disturb and activates at once.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.add("/"))
      .catch(() => undefined),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.filter((n) => !KEEP.includes(n)).map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== "GET") return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstShell(event, request));
  } else if (
    (url.pathname.startsWith("/assets/") ||
      url.pathname.startsWith("/vendor/")) &&
    !request.headers.has("range")
  ) {
    event.respondWith(cacheFirst(event, request, url));
  }
});

/** True for an HTML page, e.g. the SPA fallback served for a missing asset. */
function isHtml(response) {
  return (response.headers.get("content-type") || "").includes("text/html");
}

/**
 * Write to the cache without delaying or failing the response: a quota error must
 * not break a load that already succeeded, and large files should stream to the page.
 */
function cacheInBackground(event, work) {
  event.waitUntil(work().catch(() => undefined));
}

/** Pages: always try the network (fresh deploys), fall back to the cached shell offline. */
async function networkFirstShell(event, request) {
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    // This page if it was opened before, else any cached page: each one boots the whole app.
    const cached =
      (await caches.match(request, { cacheName: SHELL_CACHE, ignoreSearch: true })) ||
      (await caches.match("/", { cacheName: SHELL_CACHE }));
    if (cached) return cached;
    throw error;
  }
  if (response.ok) {
    const copy = response.clone();
    cacheInBackground(event, async () => {
      // Each page is kept under its own path (they differ only in title and meta
      // tags); "/" is cached at install, so it is always there as the fallback.
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(new URL(request.url).pathname, copy);
    });
  }
  return response;
}

async function cacheFirst(event, request, url) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  // Older workers could have stored the HTML fallback under an asset URL; drop it.
  if (cached && !isHtml(cached)) return cached;
  if (cached) await cache.delete(request);
  const response = await fetch(request);
  if (response.status === 200 && !isHtml(response)) {
    const copy = response.clone();
    cacheInBackground(event, async () => {
      await cache.put(request, copy);
      await prune(cache, url);
    });
  }
  return response;
}

/** Drop other versions of a vendor package, and cap the number of old build chunks. */
async function prune(cache, url) {
  const keys = await cache.keys();
  const vendor = url.pathname.match(/^\/vendor\/([^/]+)\/([^/]+)\//);
  if (vendor) {
    const [, pkg, version] = vendor;
    await Promise.all(
      keys
        .filter((key) => {
          const m = new URL(key.url).pathname.match(
            /^\/vendor\/([^/]+)\/([^/]+)\//,
          );
          return m && m[1] === pkg && m[2] !== version;
        })
        .map((key) => cache.delete(key)),
    );
    return;
  }
  const builds = keys.filter((key) =>
    new URL(key.url).pathname.startsWith("/assets/"),
  );
  const excess = builds.length - MAX_BUILD_ASSETS;
  if (excess > 0)
    await Promise.all(builds.slice(0, excess).map((key) => cache.delete(key)));
}

/** "Share → ConvertIt": stash the shared files and text, then open /share to route them. */
async function receiveShare(request) {
  try {
    const form = await request.formData();
    const files = form
      .getAll("files")
      .filter((f) => typeof f === "object" && "name" in f);
    const text = ["title", "text", "url"]
      .map((k) => form.get(k))
      .filter((v) => typeof v === "string" && v)
      .join(" ");

    await caches.delete(SHARE_CACHE);
    const cache = await caches.open(SHARE_CACHE);
    const entries = files.map((file, i) => ({
      key: `/share-inbox/file-${i}`,
      name: file.name,
      type: file.type,
    }));
    await Promise.all(
      files.map((file, i) =>
        cache.put(
          entries[i].key,
          new Response(file, { headers: { "Content-Type": file.type } }),
        ),
      ),
    );
    await cache.put(
      "/share-inbox/meta",
      new Response(JSON.stringify({ text, files: entries }), {
        headers: { "Content-Type": "application/json" },
      }),
    );
  } catch {
    // Fall through: /share shows the home page if nothing was stored.
  }
  return Response.redirect("/share", 303);
}
