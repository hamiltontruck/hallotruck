import { chromium } from "playwright";
import assert from "node:assert/strict";
import { build } from "vite";
import fs from "node:fs";
import path from "node:path";
fs.mkdirSync("qa-evidence", { recursive: true });
const dir = fs.mkdtempSync(path.resolve("qa-evidence/customer-"));
process.env.VITE_SUPABASE_URL = "https://qa.invalid";
process.env.VITE_SUPABASE_ANON_KEY = "local-test";
process.env.VITE_MAPTILER_KEY = "browser-test-only";
await build({ build: { outDir: dir } });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.stack || e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  let denied = "";
  let populated = false;
  let bookingCalls = 0;
  let profileName = "QA";
  let latestFix = {
    truck_lng: 38.9,
    truck_lat: 8.9,
    speed_kmh: 48.5,
    recorded_at: new Date().toISOString(),
  };

  const pickup = [38.74, 9.03],
    dropoff = [39.27, 8.54];
  const order = {
    id: "test-order",
    customer_id: "test-owner",
    tracking_id: "TEST-ONLY",
    created_at: new Date().toISOString(),
    pickup_address: "Fixture pickup",
    dropoff_address: "Fixture destination",
    vehicle_type: "Refrigerated",
    status: "in_transit",
    price_etb: 500,
    payment_status: "unpaid",
  };

  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.host === "web.invalid")
      return r.fulfill({
        path: path.join(dir, u.pathname === "/" ? "index.html" : u.pathname),
      });
    if (u.host === "api.maptiler.com") {
      if (u.pathname.startsWith("/maps/"))
        return r.fulfill({
          status: 200,
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dbe6ef"/></svg>',
        });
      const isPickup = u.pathname.includes("Pickup");
      return r.fulfill({
        json: {
          features: [
            {
              center: isPickup ? pickup : dropoff,
              place_name: isPickup ? "Fixture Pickup" : "Fixture Destination",
              place_type: ["place"],
            },
          ],
        },
      });
    }
    assert.equal(u.host, "qa.invalid");
    const name = u.pathname.split("/").pop();
    const user = {
      id: "test-owner",
      aud: "authenticated",
      role: "authenticated",
    };
    const responses = {
      token: {
        access_token: "local-only",
        refresh_token: "test",
        expires_in: 3600,
        token_type: "bearer",
        user,
      },
      user,
      profiles: { role: denied === "role" ? "driver" : "customer" },
      customer_get_profile: [
        {
          id: denied === "profile" ? "other" : user.id,
          full_name: profileName,
          phone: "0911000000",
        },
      ],
      orders:
        denied === "orders"
          ? [{ customer_id: "other", tracking_id: "PRIVATE" }]
          : populated
            ? [order]
            : [],
      notifications: populated
        ? [
            {
              id: "note",
              user_id: "test-owner",
              title: "Fixture shipment update",
              body: "Test record",
              created_at: order.created_at,
              read_at: null,
            },
          ]
        : [],
      payments: populated
        ? [
            {
              id: "payment",
              order_id: denied === "payments" ? "other" : order.id,
              event: "initiated",
              amount_etb: 50,
              provider: "cash",
              created_at: order.created_at,
              receipt_path: "fixture-receipt.png",
            },
          ]
        : [],
      customer_update_profile: null,
      customer_get_live_trip: [
        {
          order_id: order.id,
          status: order.status,
          pickup_lng: pickup[0],
          pickup_lat: pickup[1],
          dropoff_lng: dropoff[0],
          dropoff_lat: dropoff[1],
          ...latestFix,
        },
      ],
      "quote-route": {
        provider: "openrouteservice",
        profile: "driving-hgv",
        coordinates: [pickup, [38.9, 8.9], dropoff],
        distanceKm: 85,
      },
      "customer-booking": {
        order: { id: order.id, trackingId: order.tracking_id },
      },
      calculate_transport_quote_v2: populated ? [{ total_quote_etb: 500 }] : [],
    };
    if (name === "fixture-receipt.png") {
      assert.match(
        u.pathname,
        /\/object\/sign\/payment-receipts\/fixture-receipt.png$/,
      );
      if (r.request().method() === "POST") {
        assert.equal(r.request().postDataJSON().expiresIn, 300);
        return r.fulfill({
          json: {
            signedURL:
              "/object/sign/payment-receipts/fixture-receipt.png?token=fixture-only",
          },
        });
      }
      assert.equal(u.searchParams.get("token"), "fixture-only");
      return r.fulfill({ contentType: "text/plain", body: "Receipt fixture" });
    }
    if (name === "customer_update_profile") {
      profileName = r.request().postDataJSON().p_full_name;
      assert.equal(profileName, "QA Customer");
    }
    if (name === "orders")
      assert.equal(u.searchParams.get("customer_id"), "eq.test-owner");
    if (name === "notifications")
      assert.equal(u.searchParams.get("user_id"), "eq.test-owner");
    if (name === "calculate_transport_quote_v2" && populated)
      assert.equal(r.request().postDataJSON().p_cargo_tons, 1);
    if (name === "customer-booking") {
      const body = r.request().postDataJSON();
      assert.equal(body.expectedQuoteEtb, 500);
      assert.equal(body.vehicleType, "Refrigerated");
      assert.equal(body.cargoQuantity, 10);
      assert.equal(body.cargoUnit, "quintal");
      assert.equal(body.cargoCategory, "general_goods");
      assert.equal(body.packagingType, "loose_bulk");
      assert.equal(
        body.cargoNotes,
        "Cargo item: Furniture · Boxed freight · Special requirements: Keep dry",
      );
      assert.match(body.requestId, /^[a-f0-9-]{36}$/);
      assert.ok(!("customer_id" in body) && !("price_etb" in body));
      bookingCalls++;
    }
    assert.ok(name in responses, name);
    return r.fulfill({ json: responses[name] });
  });
  await page.goto("https://web.invalid/#dashboard");
  await page.fill("[name=email]", "test@example.invalid");
  await page.fill("[name=password]", "test-only");
  await page.locator("form button").first().click();
  await page.locator(".workspace h2").first().waitFor();
  for (const width of [320, 360, 390, 412, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const lang of ["EN", "OR", "AM"]) {
      await page.locator("header select").selectOption(lang);
      for (const route of [
        "dashboard",
        "orders",
        "track",
        "payments",
        "alerts",
        "profile",
        "book",
        "quote",
      ]) {
        await page
          .locator(':is(.sidebar,.bottom) a[href="#' + route + '"]:visible')
          .click();
        await page
          .locator(
            ':is(.sidebar,.bottom) a[aria-current][href="#' +
              route +
              '"]:visible',
          )
          .waitFor();
        assert.ok(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              [...document.querySelectorAll("input,select")].every(
                (i) => parseFloat(getComputedStyle(i).fontSize) >= 16,
              ),
          ),
          [route, width, lang].join(" "),
        );
        if (lang === "EN" && [390, 1440].includes(width))
          await page.screenshot({
            path: "qa-evidence/" + route + "-" + width + ".png",
            fullPage: true,
          });
      }
    }
    console.log("PASS customer layouts", width);
  }
  await page.locator("header select").selectOption("EN");
  await page.getByRole("button", { name: "By distance", exact: true }).click();
  await page.locator("input[name=km]").fill("10");
  await page.locator("input[name=tons]").fill("1");
  await page.locator("fieldset button").click();
  await page.getByText(/Price unavailable/).waitFor();
  assert.ok(!(await page.locator("output").innerText()).includes("ETB"));
  await page.goto("https://web.invalid/#book/4");
  await page.locator(".timeline").waitFor();
  assert.equal(
    await page.locator("fieldset select").first().inputValue(),
    "Refrigerated",
  );
  await page.goto("https://web.invalid/#track/unowned");
  await page.locator(".workspace aside").waitFor();
  await page.goto("https://web.invalid/#dashboard");
  await page.locator(".stats button").last().click();
  assert.equal(
    await page.locator(".stats button").last().getAttribute("aria-pressed"),
    "true",
  );
  populated = true;
  latestFix.recorded_at = new Date().toISOString();
  await page.reload();
  await page.locator(".map .leaflet-control-zoom-in").click();
  await page.getByText(/Last GPS fix/).waitFor();
  const speed = page.getByTestId("truck-speed");
  assert.equal(await speed.innerText(), "48.5 km/h");
  await page.getByRole("button", { name: "Follow truck", exact: true }).click();
  latestFix = {
    truck_lng: 39,
    truck_lat: 8.8,
    speed_kmh: 0,
    recorded_at: new Date().toISOString(),
  };
  await page.getByRole("button", { name: "Refresh GPS", exact: true }).click();
  await page.getByText("0 km/h", { exact: true }).waitFor();
  latestFix = {
    ...latestFix,
    speed_kmh: 62,
    recorded_at: new Date(Date.now() - 5 * 60000).toISOString(),
  };
  await page.getByRole("button", { name: "Refresh GPS", exact: true }).click();
  await page.getByText("Stale · Last known", { exact: true }).waitFor();
  assert.equal(await speed.innerText(), "—");
  latestFix.recorded_at = new Date(Date.now() - 31 * 60000).toISOString();
  await page.getByRole("button", { name: "Refresh GPS", exact: true }).click();
  await page.getByText("Offline · Last known", { exact: true }).waitFor();
  assert.equal(await speed.innerText(), "—");
  assert.equal(await page.locator(".map").count(), 1);
  console.log(
    "PASS live speed, stopped truck, stale and offline last known GPS",
  );

  assert.equal(
    await page.locator(".monitor .timeline [aria-current]").innerText(),
    "In transit",
  );
  await page.screenshot({
    path: "qa-evidence/fixture-control-tower.png",
    fullPage: true,
  });
  await page.locator(".map .leaflet-control-zoom-in").click();
  await page.locator('.sidebar a[href="#orders"]').click();
  await page.locator("input[type=search]").fill("no match");
  await page.getByText("No matches").waitFor();
  await page.locator("input[type=search]").fill("TEST-ONLY");
  await page.locator(".ledger tbody tr").waitFor();
  assert.equal(await page.locator(".ledger tbody tr").count(), 1);
  await page.goto("https://web.invalid/#book/4");
  await page.getByLabel("Pickup", { exact: true }).fill("Pickup");
  await page
    .getByRole("button", { name: "Fixture Pickup", exact: true })
    .click();
  await page.getByLabel("Destination", { exact: true }).fill("Destination");
  await page
    .getByRole("button", { name: "Fixture Destination", exact: true })
    .click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 900 });
  await page.locator("[name=cargoItem]").selectOption("furniture");
  await page.locator("[name=category]").selectOption("food");
  assert.equal(await page.locator("[name=cargoItem]").inputValue(), "");
  await page.locator("[name=category]").selectOption("general_goods");
  await page.locator("[name=cargoItem]").selectOption("furniture");
  await page.locator("[name=cargoUnit]").selectOption("quintal");
  await page.locator("[name=tons]").fill("10");
  await page.locator("[name=cargo]").fill("Boxed freight");
  await page.locator("[name=requirements]").fill("Keep dry");
  await page.locator("[name=package]").selectOption("container_20ft");
  await page
    .getByRole("button", { name: "Price calculator", exact: true })
    .click();
  await page
    .getByText("A 20 ft or 40 ft container requires a Trailer.")
    .waitFor();
  await page.locator("[name=package]").selectOption("loose_bulk");
  await page.screenshot({
    path: "qa-evidence/cargo-details-390.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .getByRole("button", { name: "Price calculator", exact: true })
    .click();
  await page.getByRole("heading", { name: /500 ETB/ }).waitFor();
  assert.equal(bookingCalls, 0);
  await page.screenshot({
    path: "qa-evidence/fixture-booking-review.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Confirm booking", exact: true })
    .click();
  await page.getByRole("heading", { name: "TEST-ONLY" }).waitFor();
  assert.equal(bookingCalls, 1);
  await page.goto("https://web.invalid/#alerts");
  await page
    .getByRole("heading", { name: "Fixture shipment update" })
    .waitFor();
  await page.goto("https://web.invalid/#payments");
  await page.getByRole("button", { name: "Receipts", exact: true }).click();
  const receipt = page.getByRole("button", { name: "Receipt", exact: true });
  await receipt.waitFor();
  await receipt.click();
  await page.getByText("Receipt fixture").waitFor();
  await page.goto("https://web.invalid/#profile");
  await page.locator("[name=name]").fill("QA Customer");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page
    .getByRole("heading", { name: "QA Customer", exact: true })
    .waitFor();
  console.log("PASS receipt signing, expiry parameter and profile save");

  denied = "payments";
  await page.reload();
  await page.locator(".workspace aside").waitFor();
  console.log(
    "PASS populated map, timeline, order filter, booking review and submission, inbox, payment filter and foreign payment rejection",
  );
  for (denied of ["role", "profile", "orders"]) {
    await page.reload();
    await page.locator(".workspace aside").waitFor();
    assert.ok(!(await page.locator("body").innerText()).includes("PRIVATE"));
  }
  assert.deepEqual(errors, []);
  console.log("PASS rejected foreign role, profile and order");
} finally {
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
