// Tells IndexNow engines (Bing, Yandex, Naver, Seznam...) which public pages exist or changed (D-126).
// Run by hand after a deploy: pnpm submit:search. Google doesn't use IndexNow; it reads the sitemap.
import { DEFAULT_APP_URL as origin, INDEXNOW_KEY } from "../src/lib/site.ts";

const get = async (path) => {
  const r = await fetch(origin + path, { redirect: "manual" });
  if (r.status !== 200) throw new Error(`${origin}${path} answered ${r.status}. Deploy the public pages first.`);
  return r.text();
};

if ((await get(`/${INDEXNOW_KEY}.txt`)).trim() !== INDEXNOW_KEY) throw new Error("The live key file doesn't match INDEXNOW_KEY.");
const urlList = [...(await get("/sitemap.xml")).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
if (!urlList.length || urlList.some((u) => !u.startsWith(origin))) throw new Error("The live sitemap is empty or lists another address.");

const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host: new URL(origin).host, key: INDEXNOW_KEY, keyLocation: `${origin}/${INDEXNOW_KEY}.txt`, urlList }),
});
console.log(`IndexNow answered ${res.status} for ${urlList.length} pages`, await res.text());
if (!res.ok) process.exit(1);
