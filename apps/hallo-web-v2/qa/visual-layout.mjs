import assert from "node:assert/strict";

export function viewports(widths) {
  return widths.map((width) =>
    process.env.HALLO_QA_LANDSCAPE
      ? { width: Math.max(width, 740), height: Math.min(width, 520) }
      : { width, height: 900 },
  );
}

export async function checkVisualLayout(page) {
  const issues = await page.evaluate(async () => {
    await document.fonts.ready;
    const problems = [];
    if (document.documentElement.scrollWidth > innerWidth + 1)
      problems.push("Horizontal page overflow");
    const visible = (element) =>
      element.getBoundingClientRect().width > 0 &&
      element.getBoundingClientRect().height > 0 &&
      getComputedStyle(element).visibility !== "hidden";
    for (const icon of document.querySelectorAll(".site svg.lucide")) {
      if (!visible(icon)) continue;
      const box = icon.getBoundingClientRect();
      if (Math.abs(box.width - box.height) > 1 || box.width < 12) {
        problems.push(
          `Icon size ${icon.getAttribute("class")}: ${box.width} × ${box.height}`,
        );
      }
    }
    for (const control of document.querySelectorAll(
      ".site :is(input:not([type=hidden]),select,textarea)",
    )) {
      if (
        visible(control) &&
        parseFloat(getComputedStyle(control).fontSize) < 16
      )
        problems.push(
          `Form control font smaller than 16px: ${control.name || control.tagName}`,
        );
    }
    for (const icon of document.querySelectorAll(".site .service > svg")) {
      if (!visible(icon)) continue;
      const box = icon.getBoundingClientRect();
      const css = getComputedStyle(icon);
      if (box.width !== 46 || box.height !== 46 || css.strokeWidth !== "2px") {
        problems.push(
          "Service icon does not use the premium icon size and stroke",
        );
      }
    }
    for (const label of document.querySelectorAll(".site .stack label")) {
      if (!visible(label)) continue;
      if (parseFloat(getComputedStyle(label).fontSize) < 14)
        problems.push("Form label smaller than 14px");
    }
    for (const heading of document.querySelectorAll(".site h1, .site h2")) {
      if (!visible(heading)) continue;
      if (
        document.documentElement.lang === "am" &&
        !["normal", "0px"].includes(getComputedStyle(heading).letterSpacing)
      )
        problems.push("Ethiopic heading has negative tracking");
    }
    const tabs = [...document.querySelectorAll(".bottom a")].filter(visible);
    let lastRight = 0;
    let iconTop;
    for (const tab of tabs) {
      const box = tab.getBoundingClientRect();
      const icon = tab.querySelector("svg").getBoundingClientRect();
      const label = tab.querySelector("span").getBoundingClientRect();
      iconTop ??= icon.top;
      if (
        Math.abs(iconTop - icon.top) > 1 ||
        icon.bottom > label.top + 1 ||
        box.left < lastRight - 1 ||
        box.right > innerWidth + 1 ||
        label.left < box.left - 1 ||
        label.right > box.right + 1 ||
        label.bottom > box.bottom + 1 ||
        box.height < 44 ||
        box.width < 44
      )
        problems.push(`Misaligned navigation tab: ${tab.textContent.trim()}`);
      lastRight = box.right;
    }
    return problems;
  });
  const viewport = page.viewportSize();
  assert.deepEqual(
    issues,
    [],
    `${new URL(page.url()).hash || "Home"} ${viewport.width}×${viewport.height} ${await page.locator("html").getAttribute("lang")}`,
  );
}
