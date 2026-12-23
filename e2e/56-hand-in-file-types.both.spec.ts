import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// What students can hand in (docs/hand-in-file-types-design.md): the class
// default, a change on open work that waits for Save changes, and a Word file
// from the student's side (its pages, the PDF) to the grader (its pages, and
// the file itself). The work comes from e2e/open-work-fixture.mjs; the Word
// file (a table, an equation, more than one page) is made up.
test.describe.configure({ mode: "serial" });

const { chem } = seed;
const p2 = chem.periods[0];
const report = path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", "lab-report.docx");
const types = (page: Page) => page.getByTestId("hand-in-file-types");
const cards = (page: Page) => page.locator('[data-testid="draft-page"][data-state="saved"]');
const open = async (browser: Browser, who: "teacher" | "student", url: string, viewport?: { width: number; height: number }) => {
  const ctx = await browser.newContext({ storageState: authFile(who), ...(viewport ? { viewport } : {}) });
  const page = await ctx.newPage();
  await page.goto(url);
  await closeTour(page);
  return page;
};

/** The report with 150 numbered lines and no page breaks, a header and a footer; the parts to look for each in their own color. */
function longReport() {
  const files = unzipSync(readFileSync(report));
  const edit = (name: string, change: (xml: string) => string) => {
    const xml = strFromU8(files[name]);
    const next = change(xml);
    if (next === xml) throw new Error(`${name} didn't change`);
    files[name] = strToU8(next);
  };
  const line = (text: string, color?: string) =>
    `<w:p><w:r>${color ? `<w:rPr><w:color w:val="${color}"/><w:sz w:val="48"/></w:rPr>` : ""}<w:t>${text}</w:t></w:r></w:p>`;
  const lines = Array.from({ length: 150 }, (_, i) => line(`Line ${i + 1} gypq`, i === 0 ? "FF00FF" : i === 149 ? "00B000" : undefined)).join("");
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  files["word/header1.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:hdr ${ns}>${line("Avery, period 2", "FF0000")}</w:hdr>`);
  files["word/footer1.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:ftr ${ns}>${line("End of report", "0000FF")}</w:ftr>`);
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  edit("word/_rels/document.xml.rels", (x) =>
    x.replace("</Relationships>", `<Relationship Id="rIdH" Type="${rel}/header" Target="header1.xml"/><Relationship Id="rIdF" Type="${rel}/footer" Target="footer1.xml"/></Relationships>`));
  edit("[Content_Types].xml", (x) =>
    x.replace("</Types>", ["header", "footer"].map((k) => `<Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${k}+xml" PartName="/word/${k}1.xml"/>`).join("") + "</Types>"));
  edit("word/document.xml", (x) =>
    x.replace(/<w:body>[\s\S]*<w:sectPr>/, `<w:body>${lines}<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/>`));
  return { name: "long-report.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from(zipSync(files)) };
}

let work = { handIn: "", assignment: "", resource: "" };
let pages = 0;
const builder = () => `/classes/${chem.id}/hand-ins/${work.handIn}`;

test.beforeAll(({}, info) => {
  const file = path.join(__dirname, "open-work-fixture.mjs");
  work = JSON.parse(execFileSync("node", [file, chem.id, p2.id, `Types ${info.project.name}`], { encoding: "utf8" }));
});

test("1. the class default is what new hand-ins start with; one type always stays", async ({ browser }) => {
  const page = await open(browser, "teacher", `/classes/${chem.id}/settings`);
  const field = page.getByTestId("class-file-types");
  await expect(field.getByLabel("Photos")).toBeChecked();
  await expect(field.getByLabel("PDF files")).toBeChecked();
  await expect(field.getByLabel("Word files")).not.toBeChecked();
  await field.getByLabel("Photos").uncheck();
  await field.getByLabel("PDF files").click();
  await expect(field.getByRole("alert")).toHaveText("Keep at least one ticked, so students can hand something in.");
  await expect(field.getByLabel("PDF files")).toBeChecked();
  await field.getByLabel("Photos").check();
  await expect(field.getByRole("alert")).toHaveCount(0);
  await expect(page.getByTestId("photo-check-settings")).toContainText("Saved");
  await page.context().close();
});

test("2. on work students can open, the change waits for Save changes", async ({ browser }) => {
  const student = await open(browser, "student", `/hand-ins/${work.assignment}`);
  await expect(student.getByTestId("use-phone")).toBeVisible();
  // Not taken yet: said on the page, and nothing is added.
  await student.getByTestId("file-input").setInputFiles(report);
  await expect(student.getByText(/lab-report\.docx can't be handed in here/)).toBeVisible();
  await expect(student.getByTestId("draft-page")).toHaveCount(0);

  const page = await open(browser, "teacher", `${builder()}?tab=settings`);
  await types(page).getByLabel("Word files").check();
  await types(page).getByLabel("Photos").uncheck();
  await types(page).getByLabel("PDF files").uncheck();
  await expect(page.getByTestId("unsaved-count")).toHaveText("1 unsaved change");
  await page.getByTestId("see-changes").click();
  await expect(page.getByTestId("change-list")).toContainText("What students can hand inWas: Photos and PDF filesNow: Word files");
  await page.getByTestId("changes-dialog").getByTestId("keep-editing").click();
  await page.getByTestId("save-changes").click();
  await expect(page.getByTestId("unsaved-count")).toHaveCount(0);
  await page.reload();
  await expect(types(page).getByLabel("Word files")).toBeChecked();
  await expect(types(page).getByLabel("Photos")).not.toBeChecked();
  // Photos are off, so their sharpness check is out of the way.
  await expect(page.getByTestId("hand-in-sharpness")).toHaveCount(0);

  await student.reload();
  await expect(student.getByTestId("choose-files")).toBeVisible();
  await expect(student.getByTestId("take-photo")).toHaveCount(0);
  await expect(student.getByTestId("use-phone")).toHaveCount(0);
  await student.context().close();
  await page.context().close();
});

test("3. a Word file becomes pages with something on each; the student hands them in", async ({ browser }) => {
  const page = await open(browser, "student", `/hand-ins/${work.assignment}`);
  await page.getByTestId("file-input").setInputFiles(report);
  await expect(page.getByTestId("draft-status")).toHaveText("✓ Saved as a draft", { timeout: 40_000 });
  await expect(cards(page).nth(1)).toBeVisible();
  pages = await cards(page).count();
  expect(pages).toBeLessThanOrEqual(5);
  await expect(page.getByTestId("word-note")).toBeVisible();

  // Each page is a drawing with dark text on white, not blank or black.
  await page.reload();
  await expect(cards(page)).toHaveCount(pages);
  for (let i = 0; i < pages; i++) {
    const img = cards(page).nth(i).getByRole("img", { name: `Page ${i + 1}` });
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const dark = await img.evaluate(async (el) => {
      const blob = await (await fetch((el as HTMLImageElement).src)).blob();
      const bmp = await createImageBitmap(blob);
      const canvas = Object.assign(document.createElement("canvas"), { width: bmp.width, height: bmp.height });
      const g = canvas.getContext("2d")!;
      g.drawImage(bmp, 0, 0);
      const { data } = g.getImageData(0, 0, bmp.width, bmp.height);
      let n = 0;
      for (let p = 0; p < data.length; p += 4) if (data[p] + data[p + 1] + data[p + 2] < 540) n++;
      return n / (data.length / 4);
    });
    expect(dark).toBeGreaterThan(0.002);
    expect(dark).toBeLessThan(0.5);
  }

  await page.getByTestId("hand-in-submit").click();
  await expect(page.getByTestId("receipt-line")).toContainText(`${pages} pages`, { timeout: 30_000 });
  await expect(page.getByTestId("pdf-page")).toHaveCount(pages, { timeout: 30_000 });
  await page.context().close();
});

test("4. the grader shows the pages, and the file the student wrote", async ({ browser }) => {
  const page = await open(browser, "teacher", `${builder()}/grade?period=${p2.id}`);
  await expect(page.getByTestId("grader-page")).toHaveCount(pages, { timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("grader-originals").getByRole("link").click()]);
  expect(download.suggestedFilename()).toBe("lab-report.docx");
  expect(readFileSync((await download.path())!).equals(readFileSync(report))).toBe(true);
  await page.context().close();
});

test("5. at phone width, the page for a Word file fits the screen", async ({ browser }) => {
  const page = await open(browser, "student", `/hand-ins/${work.assignment}`, { width: 390, height: 844 });
  await page.getByTestId("hand-in-again").click();
  await expect(cards(page)).toHaveCount(pages);
  await expect(page.getByTestId("word-note")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.context().close();
});

test("6. a long Word file loses nothing: its header, its footer and its last line are all there", async ({ browser }) => {
  const file = path.join(__dirname, "open-work-fixture.mjs");
  const long = JSON.parse(execFileSync("node", [file, chem.id, p2.id, `Long ${test.info().project.name}`], { encoding: "utf8" })) as typeof work;
  const teacher = await open(browser, "teacher", `/classes/${chem.id}/hand-ins/${long.handIn}?tab=settings`);
  await types(teacher).getByLabel("Word files").check();
  await teacher.getByTestId("save-changes").click();
  await expect(teacher.getByTestId("unsaved-count")).toHaveCount(0);
  await teacher.context().close();

  const page = await open(browser, "student", `/hand-ins/${long.assignment}`);
  await page.getByTestId("file-input").setInputFiles(longReport());
  await expect(page.getByTestId("draft-status")).toHaveText("✓ Saved as a draft", { timeout: 40_000 });
  await expect(cards(page).nth(2)).toBeVisible();
  const count = await cards(page).count();
  // On each page: the rows (first to last) with each color on them.
  const found: Record<string, number>[] = [];
  for (let i = 0; i < count; i++) {
    const img = cards(page).nth(i).getByRole("img", { name: `Page ${i + 1}` });
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    found.push(await img.evaluate(async (el) => {
      const bmp = await createImageBitmap(await (await fetch((el as HTMLImageElement).src)).blob());
      const canvas = Object.assign(document.createElement("canvas"), { width: bmp.width, height: bmp.height });
      const g = canvas.getContext("2d")!;
      g.drawImage(bmp, 0, 0);
      const { data } = g.getImageData(0, 0, bmp.width, bmp.height);
      const is = {
        header: (r: number, gr: number, b: number) => r > 150 && r - gr > 70 && r - b > 70,
        footer: (r: number, gr: number, b: number) => b > 150 && b - gr > 70 && b - r > 70,
        first: (r: number, gr: number, b: number) => r - gr > 70 && b - gr > 70,
        last: (r: number, gr: number, b: number) => gr - r > 50 && gr - b > 50,
      };
      return Object.fromEntries(Object.entries(is).map(([name, test]) => {
        const rows: number[] = [];
        for (let p = 0; p < data.length; p += 4) if (test(data[p], data[p + 1], data[p + 2])) rows.push(Math.floor(p / 4 / bmp.width));
        return [name, rows.length ? rows[rows.length - 1] - rows[0] + 1 : 0];
      }));
    }));
  }
  const on = (name: string) => found.flatMap((f, i) => (f[name] > 0 ? [i + 1] : []));
  expect({ header: on("header"), first: on("first"), last: on("last"), footer: on("footer") }).toEqual({ header: [1], first: [1], last: [count], footer: [count] });
  // The last line is as tall as the first: its tails aren't cut off.
  expect(Math.abs(found[count - 1].last - found[0].first)).toBeLessThanOrEqual(2);
  await page.context().close();
});
