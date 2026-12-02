import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const URL = "https://denhaag.mijnafspraakmaken.nl/?product=25";
const START_DATE = "2027-01-25";
const END_DATE = "2027-04-15";
const LOG_FILE = path.join(process.cwd(), "appointment-checks.log");
const NTFY_TOPIC = "GemeneteAppointment";
const NTFY_URL = `https://ntfy.sh/${encodeURIComponent(NTFY_TOPIC)}`;

function appendLog(message) {
  fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${message}\n`, "utf8");
  console.log(message);
}

async function sendPush(subject, body) {
  const response = await fetch(NTFY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain",
      Title: subject,
      Priority: "default",
      Tags: "calendar"
    },
    body
  });

  if (!response.ok) {
    appendLog(`ERROR Push notification failed: HTTP ${response.status}`);
    return false;
  }
  appendLog("Push notification sent.");
  return true;
}

function parseDutchDate(text) {
  const match = text.match(/(?:maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag),?\s+(\d{1,2})\s+([a-z]+)\s+(20\d{2})/i);
  if (!match) return null;

  const months = {
    januari: 1, februari: 2, maart: 3, april: 4, mei: 5, juni: 6,
    juli: 7, augustus: 8, september: 9, oktober: 10, november: 11, december: 12
  };
  const month = months[match[2].toLowerCase()];
  if (!month) return null;
  return `${match[3]}-${String(month).padStart(2, "0")}-${String(Number(match[1])).padStart(2, "0")}`;
}

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-dev-shm-usage"]
});
const context = await browser.newContext({ locale: "nl-NL" });
const page = await context.newPage();

try {
  if (process.env.TEST_NOTIFICATION === "true") {
    await sendPush(
      "Den Haag monitor test",
      "GitHub Actions successfully ran the Den Haag appointment monitor."
    );
  }

  await page.goto(URL, { waitUntil: "networkidle", timeout: 45_000 });
  await page.getByRole("button", { name: "Volgende stap" }).click();
  await page.getByRole("textbox", { name: "Dag" }).waitFor({ timeout: 45_000 });
  await page.waitForTimeout(2_000);

  const dateText = await page.locator("body").innerText();
  const dateValue = parseDutchDate(dateText);

  if (!dateValue) {
    appendLog("ERROR Could not read an available date.");
  } else {
    const inRange = dateValue >= START_DATE && dateValue <= END_DATE;
    if (inRange) {
      const message = `MATCH Available date ${dateValue} is within ${START_DATE} to ${END_DATE}. Open ${URL}`;
      appendLog(message);
      await sendPush("Den Haag appointment slot available", message);
    } else {
      appendLog(`No matching date. Earliest date shown: ${dateValue}.`);
    }
  }
} catch (error) {
  appendLog(`ERROR ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
