import { test, expect, type Page } from "@playwright/test"
import {
  createSyntheticPng,
  syntheticGlbDataUrl,
  syntheticPngDataUrl,
  syntheticClothingItem,
  seedClosetState,
  readClosetState,
} from "./fixtures/synthetic"

/**
 * Gem Live Phase 1 regression suite.
 *
 * Runs against the existing Playwright config (next dev, credential-free env):
 * Firebase is intentionally unconfigured, so the app boots in signed-out local
 * mode. All provider/auth interactions are either absent (signed-out flows) or
 * mocked in-browser. No real credentials, external auth, or provider requests.
 */

// next dev compiles routes on first access; give each test generous headroom.
test.describe.configure({ timeout: 120_000 })

const IS_MOBILE_PROJECT = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768

/** Click a nav link using the desktop sidebar or the mobile bottom nav. */
async function clickNav(page: Page, href: string, isMobile: boolean) {
  if (isMobile) {
    await page.locator(`nav[aria-label="Mobile navigation"] a[href="${href}"]`).first().click()
  } else {
    await page.locator(`[data-sidebar="sidebar"] a[href="${href}"]`).first().click()
  }
}

test.describe("Gem Live Phase 1 regressions", () => {
  test("creates a local clothing item from a synthetic image and persists it after reload", async ({
    page,
  }) => {
    await page.goto("/scan")
    // Signed-out local-mode guidance is shown on the scan surface.
    await expect(page.getByText("Manual local-mode scanning active")).toBeVisible()

    // Upload a tiny synthetic PNG through the real file input.
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "synthetic-garment.png",
      mimeType: "image/png",
      buffer: createSyntheticPng(8, 8, [96, 132, 214]),
    })

    // Draft dialog opens for metadata entry.
    await expect(page.getByRole("heading", { name: "Add item to closet" })).toBeVisible()
    await page.getByLabel("Item name").fill("Synthetic Tee")

    // Choose a category from the combobox command list.
    await page.locator("#item-category").click()
    await page.locator('[data-slot="command-item"]', { hasText: "Tops" }).first().click()

    // 3D generation stays disabled while signed out (no Firebase Storage).
    await expect(page.getByRole("switch", { name: "Generate 3D model" })).toBeDisabled()

    await page.getByRole("button", { name: "Save to Closet" }).click()
    await expect(page.getByText("Added to closet", { exact: true })).toBeVisible()

    // The item shows up in the closet grid.
    await page.goto("/closet")
    await expect(page.getByRole("heading", { name: "Closet", level: 1 })).toBeVisible()
    await expect(page.getByText("Synthetic Tee").first()).toBeVisible()

    // Persistence: survives a full reload from localStorage.
    await page.reload()
    await expect(page.getByText("Synthetic Tee").first()).toBeVisible()

    const state = await readClosetState(page)
    const saved = state?.items.find((item) => item.name === "Synthetic Tee")
    expect(saved?.category).toBe("Tops")
    expect(saved?.image.startsWith("data:image/png")).toBeTruthy()
  })

  test("signed-out local recommendations save an outfit that persists after reload", async ({
    page,
  }) => {
    const items = [
      syntheticClothingItem("syn-top", "Synthetic Tee", "Tops"),
      syntheticClothingItem("syn-bottom", "Synthetic Jeans", "Bottoms"),
      syntheticClothingItem("syn-shoe", "Synthetic Sneakers", "Shoes"),
    ]
    await seedClosetState(page, { items })

    await page.goto("/")
    // Local (non-AI) recommendation engine is used while signed out.
    await expect(page.getByText("Using local recommendation engine while signed out.")).toBeVisible()
    await expect(page.getByRole("heading", { name: "Recommended for Today" })).toBeVisible()

    // Save the first recommendation as an outfit.
    await page.getByRole("button", { name: "Save outfit" }).first().click()
    await expect(page.getByText("Outfit saved", { exact: true })).toBeVisible()

    // Wait for the outfit to land in persisted local state.
    await expect
      .poll(async () => (await readClosetState(page))?.outfits.length ?? 0)
      .toBeGreaterThan(0)
    const outfitName = (await readClosetState(page))!.outfits[0].name

    // It is listed on the Outfits page...
    await page.goto("/outfits")
    await expect(page.getByRole("heading", { name: "Outfits", level: 1 })).toBeVisible()
    await expect(page.getByText(outfitName).first()).toBeVisible()

    // ...and still there after reload (persistence).
    await page.reload()
    await expect(page.getByRole("heading", { name: "Outfits", level: 1 })).toBeVisible()
    await expect(page.getByText(outfitName).first()).toBeVisible()
    expect((await readClosetState(page))?.outfits.length ?? 0).toBeGreaterThan(0)
  })

  test("navigates across routes and hydrates content without a stuck loading state", async ({
    page,
  }) => {
    const isMobile = IS_MOBILE_PROJECT(page)

    await page.goto("/")
    await expect(page.locator('[data-slot="card-title"]', { hasText: "Good morning" })).toBeVisible()

    // Desktop sidebar / mobile bottom nav both drive navigation.
    await clickNav(page, "/closet", isMobile)
    await expect(page).toHaveURL(/\/closet$/)
    await expect(page.getByRole("heading", { name: "Closet", level: 1 })).toBeVisible()
    // Hydration completes: item count replaces the loading copy.
    await expect(page.getByText("0 items in your wardrobe")).toBeVisible()

    await clickNav(page, "/outfits", isMobile)
    await expect(page).toHaveURL(/\/outfits$/)
    await expect(page.getByRole("heading", { name: "Outfits", level: 1 })).toBeVisible()
    await expect(page.getByRole("tab", { name: "Saved Outfits" })).toBeVisible()
  })

  test("shows signed-out authorization and missing-credential UI across features", async ({
    page,
  }) => {
    await page.goto("/")
    // Dashboard local-mode banner (Firebase deliberately unconfigured).
    await expect(page.getByText("Running in local mode")).toBeVisible()
    // Header sign-in controls exist but are disabled without Firebase config.
    await expect(page.locator("header").getByRole("button", { name: "Log in" })).toBeDisabled()

    // Style Check explains local mode and disables the AI run action.
    await page.goto("/style-check")
    await expect(page.getByText("Local mode active")).toBeVisible()
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "synthetic-outfit.png",
      mimeType: "image/png",
      buffer: createSyntheticPng(8, 8, [200, 120, 96]),
    })
    const runButton = page.getByRole("button", { name: "Run Style Check" })
    await expect(runButton).toBeVisible()
    await expect(runButton).toBeDisabled()
    await expect(
      page.getByText("Style Check requires Firebase sign-in and server provider configuration.").first()
    ).toBeVisible()

    // Live Vision surfaces the same local-mode guidance.
    await page.goto("/live-vision")
    await expect(page.getByText("Local mode active")).toBeVisible()
  })

  test("live-vision Start Session requires sign-in and makes no media or token request", async ({
    page,
  }) => {
    // Record any camera access and block it defensively.
    await page.addInitScript(() => {
      const w = window as unknown as { __mediaCalls: number }
      w.__mediaCalls = 0
      try {
        const md = navigator.mediaDevices
        if (md) {
          md.getUserMedia = function getUserMedia() {
            w.__mediaCalls += 1
            return Promise.reject(new Error("getUserMedia blocked in regression test"))
          }
        }
      } catch {
        // mediaDevices may be absent; counter stays 0.
      }
    })

    const providerRequests: string[] = []
    page.on("request", (request) => {
      const url = request.url()
      if (
        url.includes("/api/gemini/live-token") ||
        url.includes("generativelanguage.googleapis.com") ||
        url.includes("/api/live")
      ) {
        providerRequests.push(url)
      }
    })

    await page.goto("/live-vision")
    await expect(page.getByRole("button", { name: "Start Session" })).toBeVisible()
    await page.getByRole("button", { name: "Start Session" }).click()

    // Sign-in requirement is surfaced (toast + inline error), no session starts.
    await expect(page.getByText("Sign in required", { exact: true })).toBeVisible()
    await expect(
      page.getByText("Gemini Live requires Firebase sign-in and live provider credentials.").first()
    ).toBeVisible()

    // No camera access and no token/provider request were made.
    expect(await page.evaluate(() => (window as unknown as { __mediaCalls: number }).__mediaCalls)).toBe(0)
    expect(providerRequests).toEqual([])
  })

  test("saved 3D model still renders after a mocked refresh failure", async ({ page }, testInfo) => {
    // The wardrobe stage viewer is a desktop (xl) surface.
    test.skip(testInfo.project.name === "mobile-chromium", "wardrobe stage viewer is desktop-only")

    const item = syntheticClothingItem("syn-model", "Synthetic Jacket", "Outerwear", {
      model3d: {
        provider: "tripo",
        status: "ready",
        taskId: "task-mocked-1",
        modelUrl: syntheticGlbDataUrl(),
        thumbnailUrl: syntheticPngDataUrl(),
        // State produced by mergeGarmentModelTask when a refresh fails on a ready model.
        error: "Mocked refresh failed: generation task unavailable.",
        requestedAt: "2025-01-01",
        completedAt: "2025-01-01",
      },
    })
    await seedClosetState(page, { items: [item] })

    // Any refresh attempt against the provider task endpoint fails (mocked outage).
    await page.route("**/api/wardrobe/model**", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Mocked provider outage." }),
      })
    )

    await page.goto("/closet")
    await expect(page.getByRole("heading", { name: "Closet", level: 1 })).toBeVisible()
    // Stage panel keeps the saved item selected and surfaces the refresh error.
    await expect(page.getByRole("heading", { name: "Synthetic Jacket" })).toBeVisible()
    await expect(page.locator('aside p[role="status"]')).toContainText("Mocked refresh failed")
    // The saved model still renders interactively despite the failed refresh.
    await expect(page.locator('[data-viewer-state="ready"]')).toBeVisible()
  })
})
