// The GradeLume logo (Dec 2026) replaced the book-and-two-people mark. Every
// place that shows a logo uses components/brand-logo.tsx, so none is left behind.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : [],
  );
}

test("no screen still shows the old logo", () => {
  assert.equal(existsSync("public/brand/teacher-book.png"), false);
  for (const f of ["app", "components", "lib"].flatMap(sources)) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /teacher-book|brand-mark/, f);
  }
});

test("every logo spot uses the shared logo, on white where the panel is dark", () => {
  for (const f of ["components/marketing/site-header.tsx", "app/(marketing)/layout.tsx"]) {
    assert.match(readFileSync(f, "utf8"), /<BrandLogo \/>/, f);
  }
  for (const f of ["components/teacher-app.tsx", "app/login/page.tsx", "app/reset-password/page.tsx", "app/admin/layout.tsx"]) {
    assert.match(readFileSync(f, "utf8"), /<BrandLogo plate \/>/, f);
  }
});

test("the logo and tab icon files the site points at exist", () => {
  const logo = readFileSync("components/brand-logo.tsx", "utf8").match(/src="([^"]+)"/)[1];
  const icon = readFileSync("app/layout.tsx", "utf8").match(/icon:"([^"]+)"/)[1];
  for (const f of [logo, icon]) assert.ok(existsSync("public" + f), f);
});

// Troy, 22 Dec 2026: the product is GradeLume everywhere, legal pages included.
// Web addresses (ateachersbestfriend.com) are not the name and stay.
test("no screen or legal page still says the old name", () => {
  const legal = readdirSync("content/legal").filter((f) => f.endsWith(".md")).map((f) => `content/legal/${f}`);
  assert.ok(legal.length > 0);
  for (const f of [...["app", "components", "lib"].flatMap(sources), ...legal, "public/manifest.webmanifest"]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /best\s+friend|teachers-best-friend/i, f);
  }
});
