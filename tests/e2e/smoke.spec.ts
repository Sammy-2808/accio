import { expect, test } from "@playwright/test";

test("guest flow, Genie chat, preview/confirm, live tracker, cancel, and profile MCP tokens", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Order food fast/i })).toBeVisible();

  await page.getByRole("button", { name: /Try as guest/i }).click();
  await page.waitForURL("**/genie", { timeout: 30_000 });

  const chatInput = page.getByPlaceholder(/Ask for food/i);
  await expect(chatInput).toBeVisible();

  await chatInput.fill("kuch teekha 300 ke andar, bina moongphali");
  await page.getByRole("button", { name: /Send/i }).click();

  await expect(page.getByText(/Order Preview/i)).toBeVisible({ timeout: 90_000 });
  await expect(chatInput).toBeEnabled({ timeout: 45_000 });
  await expect(page.getByRole("button", { name: /Tool trace/i }).first()).toBeVisible();
  await page.getByRole("button", { name: /Tool trace/i }).first().click();

  await chatInput.fill("what's in my cart");
  await page.getByRole("button", { name: /Send/i }).click();
  await expect(chatInput).toBeEnabled({ timeout: 90_000 });

  await chatInput.fill("make it two");
  await page.getByRole("button", { name: /Send/i }).click();
  await expect(chatInput).toBeEnabled({ timeout: 90_000 });

  const overBudgetBtn = page.getByRole("button", { name: /Yes, allow over budget/i });
  if (await overBudgetBtn.isVisible()) {
    await overBudgetBtn.click();
    await expect(chatInput).toBeEnabled({ timeout: 90_000 });
  }

  const confirmBtn = page.getByRole("button", { name: /^Confirm order$/i });
  if (await confirmBtn.isVisible()) {
    await confirmBtn.click();
  } else {
    const manualPreview = page.getByRole("button", { name: /Preview & Confirm Order/i });
    if (await manualPreview.isVisible()) {
      await manualPreview.click();
      await page.getByRole("button", { name: /^Confirm order$/i }).click();
    }
  }

  await expect(page.getByText(/ord_/i)).toBeVisible({ timeout: 45_000 });

  await chatInput.fill("where is my order");
  await page.getByRole("button", { name: /Send/i }).click();
  await expect(chatInput).toBeEnabled({ timeout: 90_000 });

  await chatInput.fill("cancel it");
  await page.getByRole("button", { name: /Send/i }).click();
  await expect(chatInput).toBeEnabled({ timeout: 90_000 });

  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: /Profile & Safety Preferences/i })).toBeVisible();
  await expect(page.locator("select").first()).toContainText("Eggetarian");

  await page.getByPlaceholder("Token label").fill("Playwright test");
  await page.getByRole("button", { name: /^Create$/i }).click();
  await expect(page.getByText(/Copy this token now/i)).toBeVisible({ timeout: 30_000 });

  expect(pageErrors).toEqual([]);
});
