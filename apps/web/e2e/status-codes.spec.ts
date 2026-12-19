import { expect, test } from "@playwright/test";

// A missing or hidden page must return a real 404 status, not a 200 that shows a not-found message.
// Signed-out maintainer pages redirect to sign-in instead, so they are not listed here.
const NOT_FOUND_PATHS = ["/no-such-page-anywhere", "/issues/999999999", "/admin/label-aliases"];

for (const path of NOT_FOUND_PATHS) {
  test(`${path} returns 404`, async ({ request }) => {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status()).toBe(404);
  });
}
