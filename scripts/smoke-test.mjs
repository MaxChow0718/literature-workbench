const baseUrl = String(process.env.WORKBENCH_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const pageRoutes = ["/", "/library", "/reader", "/knowledge", "/evidence", "/review", "/settings", "/health"];

async function checkPage(route) {
  try {
    const response = await fetch(baseUrl + route, { redirect: "follow", signal: AbortSignal.timeout(15_000) });
    const contentType = response.headers.get("content-type") || "";
    const body = await response.text();
    const markerPresent = body.includes("Literature Workbench") && /<html[\s>]/i.test(body);
    const errorBoundaryPresent = /Application error:\s*(?:a client-side exception|an exception)|<h1[^>]*>\s*Internal Server Error\s*<\/h1>/i.test(body);
    if (!response.ok || !contentType.includes("text/html") || !markerPresent || errorBoundaryPresent) {
      return { route, status: response.status, contentType, markerPresent, errorBoundaryPresent };
    }
  } catch (error) {
    return { route, error: error instanceof Error ? error.message : String(error) };
  }
  return null;
}

async function checkJson(route, validate) {
  try {
    const response = await fetch(baseUrl + route, { signal: AbortSignal.timeout(15_000) });
    const contentType = response.headers.get("content-type") || "";
    const payload = await response.json().catch(() => null);
    if (!response.ok || !contentType.includes("application/json") || !validate(payload)) {
      return { route, status: response.status, contentType, shapeValid: false };
    }
  } catch (error) {
    return { route, error: error instanceof Error ? error.message : String(error) };
  }
  return null;
}

async function checkStaticAssets() {
  try {
    const response = await fetch(baseUrl + "/", { signal: AbortSignal.timeout(15_000) });
    const body = await response.text();
    const assets = [...body.matchAll(/(?:src|href)=["']([^"']*\/_next\/static\/[^"']+\.(?:js|css))[^"']*["']/gi)]
      .map((match) => match[1])
      .filter((value, index, all) => all.indexOf(value) === index)
      .slice(0, 2);
    if (!assets.length) return { route: "/_next/static/*", error: "No JavaScript or CSS asset reference found in the home page" };
    const failures = [];
    for (const asset of assets) {
      const assetResponse = await fetch(new URL(asset, baseUrl), { signal: AbortSignal.timeout(15_000) });
      const contentType = assetResponse.headers.get("content-type") || "";
      if (!assetResponse.ok || !/(?:javascript|text\/css)/i.test(contentType)) failures.push({ asset, status: assetResponse.status, contentType });
    }
    return failures.length ? { route: "/_next/static/*", failures } : null;
  } catch (error) {
    return { route: "/_next/static/*", error: error instanceof Error ? error.message : String(error) };
  }
}

const results = await Promise.all([
  ...pageRoutes.map(checkPage),
  checkJson("/api/health", (payload) => payload?.ok === true),
  checkJson("/api/papers", (payload) => Array.isArray(payload?.papers)),
  checkStaticAssets(),
]);
const failures = results.filter(Boolean);

console.log(JSON.stringify({ baseUrl, checked: results.length, failures }, null, 2));
if (failures.length) process.exitCode = 1;
