import { promises as fs } from "node:fs"
import path from "node:path"
import { simplifySlug, slugifyFilePath } from "@quartz-community/utils"
import YAML from "yaml"

const CONTENT_ROOT = path.resolve(process.argv[2] ?? "content")
const STATIC_OUTPUT = path.resolve("quartz/static/golarion-events.json")
const PUBLIC_OUTPUT = path.resolve("public/static/golarion-events.json")
const CALENDARIUM_DATA = path.join(CONTENT_ROOT, ".obsidian/plugins/calendarium/data.json")
const TIMELINE_SOURCES_ROOT = path.join(CONTENT_ROOT, "Meta/Timeline Sources/Lantern and Ledger")
const HISTORICAL_DATA = path.join(
  TIMELINE_SOURCES_ROOT,
  "golarion-timegraphics-history-reshaped.json",
)
const VERIFIED_HISTORY_DATA = path.join(TIMELINE_SOURCES_ROOT, "golarion-verified-history.json")
const CALENDAR_NAME = "Calendar of Golarion"
const MONTHS = [
  "Abadius",
  "Calistril",
  "Pharast",
  "Gozran",
  "Desnus",
  "Sarenith",
  "Erastus",
  "Arodus",
  "Rova",
  "Lamashan",
  "Neth",
  "Kuthona",
]
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const WEEKDAYS = ["Moonday", "Toilday", "Wealday", "Oathday", "Fireday", "Starday", "Sunday"]

function sourceSlug(file) {
  const rel = path.relative(CONTENT_ROOT, file).replace(/\\/g, "/").replace(/\.md$/i, "")
  return simplifySlug(slugifyFilePath(`${rel}.md`))
}

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    if (entry.name === ".git" || entry.name === ".obsidian") continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...(await walk(full)))
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) files.push(full)
  }
  return files
}

function attributesFromTag(tag) {
  const attrs = {}
  const attrRe = /data-([a-z-]+)\s*=\s*(["'])(.*?)\2/gi
  let match
  while ((match = attrRe.exec(tag)) !== null) attrs[match[1]] = match[3]
  return attrs
}

function isLeapYear(year) {
  return year % 4 === 0
}

function monthLength(year, month) {
  return month === 1 && isLeapYear(year) ? 29 : MONTH_LENGTHS[month]
}

function parseDate(value) {
  const text = String(value ?? "").trim()
  const yearOnly = /^(\-?\d+)(?:\s+AR)?$/i.exec(text)
  if (yearOnly) return { year: Number(yearOnly[1]), datePrecision: "year" }

  const monthOnly = /^(\-?\d+)-([A-Za-z]+)$/.exec(text)
  if (monthOnly) {
    const year = Number(monthOnly[1])
    const month = MONTHS.findIndex((item) => item.toLowerCase() === monthOnly[2].toLowerCase())
    if (!Number.isInteger(year) || month < 0) return null
    return { year, month, monthName: MONTHS[month], datePrecision: "month" }
  }

  const named = /^(\-?\d+)-([A-Za-z]+)-(\d{1,2})$/.exec(text)
  const numeric = /^(\-?\d+)-(\d{1,2})-(\d{1,2})$/.exec(text)
  const natural = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\-?\d+)(?:\s+AR)?$/i.exec(text)
  if (!named && !numeric && !natural) return null

  const match = named ?? numeric ?? natural
  const year = Number(natural ? match[3] : match[1])
  const month = named
    ? MONTHS.findIndex((item) => item.toLowerCase() === named[2].toLowerCase())
    : numeric
      ? Number(numeric[2]) - 1
      : MONTHS.findIndex((item) => item.toLowerCase() === natural[1].toLowerCase())
  const monthName = MONTHS[month]
  const day = Number(natural ? match[2] : match[3])
  if (
    month < 0 ||
    month >= MONTHS.length ||
    !Number.isInteger(year) ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > monthLength(year, month)
  )
    return null
  return { year, month, monthName, day, datePrecision: "day" }
}

function compareDatePoints(a, b) {
  return a.year - b.year || (a.month ?? -1) - (b.month ?? -1) || (a.day ?? -1) - (b.day ?? -1)
}

function serialDay(date) {
  let total = (date.year - 1) * 365 + Math.floor((date.year - 1) / 8)
  for (let month = 0; month < date.month; month += 1) total += monthLength(date.year, month)
  return total + date.day - 1
}

function nextDate(date) {
  let { year, month, day } = date
  day += 1
  if (day > monthLength(year, month)) {
    day = 1
    month += 1
    if (month >= MONTHS.length) {
      month = 0
      year += 1
    }
  }
  return { year, month, monthName: MONTHS[month], day }
}

function expandDateRange(start, end) {
  if (serialDay(end) < serialDay(start)) return [start]
  const dates = []
  let current = start
  const endSerial = serialDay(end)
  while (serialDay(current) <= endSerial) {
    dates.push(current)
    current = nextDate(current)
  }
  return dates
}

function parseFrontmatter(text) {
  const match = /^---\s*\n([\s\S]*?)\n---/.exec(text)
  if (!match) return {}
  try {
    return YAML.parse(match[1]) ?? {}
  } catch {
    return {}
  }
}

function campaignFromFile(file) {
  const rel = path.relative(CONTENT_ROOT, file).replace(/\\/g, "/")
  const match = /^Lantern and Ledger\/Campaigns\/([^/]+)\//.exec(rel)
  return match?.[1] ?? null
}

function sameDate(a, b) {
  return a && b && a.year === b.year && a.month === b.month && a.day === b.day
}

function rangeIdentity(start, end) {
  const finalEnd = end ?? start
  const pointIdentity = (point) =>
    `${point.datePrecision || "day"}:${point.year}:${point.month ?? ""}:${point.day ?? ""}`
  return `${pointIdentity(start)}|${pointIdentity(finalEnd)}`
}

function normalizedName(value) {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
}

function pushCampaignEvent(events, { start, end, name, category, campaign, source }) {
  const validEnd = end && compareDatePoints(end, start) > 0 ? end : null
  const exactDayRange =
    validEnd && start.datePrecision === "day" && validEnd.datePrecision === "day"
  const occurrenceDates = exactDayRange ? expandDateRange(start, validEnd) : [start]
  const rangeStart = validEnd ? { ...start } : null
  const rangeEnd = validEnd ? { ...validEnd } : null
  for (const occurrenceDate of occurrenceDates) {
    events.push({
      ...occurrenceDate,
      datePrecision: occurrenceDate.datePrecision || "day",
      name,
      category,
      campaign,
      kind: "campaign-event",
      source,
      ...(campaign ? { visibility: "campaign-only" } : {}),
      ...(validEnd ? { isMultiDay: true, rangeStart, rangeEnd } : {}),
    })
  }
}

async function readCampaigns(files) {
  const campaigns = []
  for (const file of files) {
    const rel = path.relative(CONTENT_ROOT, file).replace(/\\/g, "/")
    const match = /^Lantern and Ledger\/Campaigns\/([^/]+)\/([^/]+)\.md$/i.exec(rel)
    if (
      !match ||
      (match[1].toLowerCase() !== match[2].toLowerCase() && match[2].toLowerCase() !== "index")
    )
      continue
    const text = await fs.readFile(file, "utf8")
    const fm = parseFrontmatter(text)
    if (fm.type !== "campaign" || fm.calendar !== CALENDAR_NAME || fm.draft === true || fm.publish === false) continue
    const currentDate = parseDate(fm.current_date)
    campaigns.push({
      id: match[1],
      ...(fm.campaign_id ? { spoilerKey: String(fm.campaign_id) } : {}),
      name: fm.title || match[1],
      currentDate,
      source: sourceSlug(file),
    })
  }
  return campaigns.sort((a, b) => a.name.localeCompare(b.name))
}

async function readHolidays() {
  try {
    const raw = JSON.parse(await fs.readFile(CALENDARIUM_DATA, "utf8"))
    const calendar = raw.calendars?.find((item) => item.name === CALENDAR_NAME)
    if (!calendar) return []
    return (calendar.events ?? [])
      .filter(
        (event) =>
          event.type === "Recurring" &&
          Number.isInteger(event.date?.month) &&
          Number.isInteger(event.date?.day),
      )
      .map((event) => ({
        name: event.name,
        description: event.description || "",
        month: event.date.month,
        monthName: MONTHS[event.date.month],
        day: event.date.day,
        category: event.category || "Golarion Holiday",
        kind: "holiday",
        recurring: true,
      }))
      .sort((a, b) => a.month - b.month || a.day - b.day || a.name.localeCompare(b.name))
  } catch (error) {
    console.warn(`Could not load Calendarium holidays: ${error.message}`)
    return []
  }
}

function normalizeHistoricalEvent(event, sourceDescription, eventIndex) {
  const eventLabel = `${sourceDescription}, event ${eventIndex + 1}`
  if (!event || typeof event !== "object" || Array.isArray(event))
    throw new Error(`${eventLabel}: expected an event object`)
  if (!Number.isInteger(event.year))
    throw new Error(`${eventLabel}: missing or invalid integer year`)
  const precision = event.datePrecision || "day"
  if (!new Set(["year", "month", "day"]).has(precision))
    throw new Error(`${eventLabel}: unsupported datePrecision ${JSON.stringify(precision)}`)
  if (precision !== "year") {
    if (!Number.isInteger(event.month) || event.month < 0 || event.month >= MONTHS.length)
      throw new Error(`${eventLabel}: missing or invalid month for ${precision}-precision event`)
  }
  if (precision === "day" && !Number.isInteger(event.day))
    throw new Error(`${eventLabel}: missing or invalid day for day-precision event`)

  const campaign = typeof event.campaign === "string" ? event.campaign.trim() : ""
  const visibility = event.visibility === "campaign-only" && campaign ? "campaign-only" : null

  const historicalEvent = {
    year: event.year,
    datePrecision: precision,
    name: event.name || "Untitled historical event",
    description: event.description || "",
    category: event.category || "Golarion History",
    kind: "historical",
    source: event.source || null,
    sourceTitle: event.sourceTitle || null,
    verification: event.verification || null,
    timeGraphicsEventId: event.timeGraphicsEventId ?? null,
    ...(typeof event.sourceCalendar === "string" && event.sourceCalendar.trim()
      ? { sourceCalendar: event.sourceCalendar.trim() }
      : {}),
    ...(Number.isInteger(event.sourceYear) ? { sourceYear: event.sourceYear } : {}),
    ...(campaign ? { campaign } : {}),
    ...(visibility ? { visibility } : {}),
  }
  if (precision === "month" || precision === "day") {
    historicalEvent.month = event.month
    historicalEvent.monthName = MONTHS[event.month]
  }
  if (precision === "day") historicalEvent.day = event.day
  return historicalEvent
}

async function readJson(file, description) {
  let text
  try {
    text = await fs.readFile(file, "utf8")
  } catch (error) {
    throw new Error(`${description}: could not read ${file}: ${error.message}`)
  }

  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${description}: invalid JSON in ${file}: ${error.message}`)
  }
}

async function readManifestEvents(manifestPath, description) {
  const manifest = await readJson(manifestPath, `${description} manifest`)
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest))
    throw new Error(`${description} manifest: expected an object in ${manifestPath}`)
  if (!Array.isArray(manifest.parts) || manifest.parts.length === 0)
    throw new Error(`${description} manifest: expected a non-empty parts array in ${manifestPath}`)

  const manifestDirectory = path.dirname(manifestPath)
  const sourceEvents = []
  for (const [partIndex, partName] of manifest.parts.entries()) {
    if (typeof partName !== "string" || !partName.trim())
      throw new Error(
        `${description} manifest: part ${partIndex + 1} must be a non-empty path string`,
      )

    const partPath = path.resolve(manifestDirectory, partName)
    if (path.relative(manifestDirectory, partPath).startsWith(".."))
      throw new Error(`${description} manifest: part ${partIndex + 1} escapes its source directory`)

    const part = await readJson(partPath, `${description} part ${partIndex + 1}`)
    if (!part || typeof part !== "object" || Array.isArray(part) || !Array.isArray(part.events))
      throw new Error(
        `${description} part ${partIndex + 1}: expected an object with an events array`,
      )
    sourceEvents.push(...part.events)
  }

  if (Number.isInteger(manifest.eventCount) && manifest.eventCount !== sourceEvents.length)
    throw new Error(
      `${description} manifest: eventCount is ${manifest.eventCount}, but its parts contain ${sourceEvents.length} events`,
    )

  return sourceEvents.map((event, index) => normalizeHistoricalEvent(event, description, index))
}

async function readHistoricalEvents() {
  return readManifestEvents(HISTORICAL_DATA, "Time.Graphics Golarion history")
}

async function readVerifiedHistory() {
  return readManifestEvents(VERIFIED_HISTORY_DATA, "Verified Golarion history")
}

const files = await walk(CONTENT_ROOT)
const events = []
const canonicalCampaignEvents = new Set()
const inlineCampaignRanges = new Set()
const pendingFrontmatterEvents = []

// First pass: inline markers are the most explicit event definitions in the vault.
// Collect all of them before considering frontmatter so deduplication does not depend
// on filesystem traversal order.
for (const file of files) {
  const text = await fs.readFile(file, "utf8")
  const fm = parseFrontmatter(text)
  const campaign = campaignFromFile(file)
  if (fm.draft === true || fm.publish === false) continue
  if (path.relative(CONTENT_ROOT, file).split(path.sep)[0] === "Beacon and Bulletin") continue
  const source = sourceSlug(file)

  const spanRe = /<span\b[^>]*data-calendar\s*=\s*(["'])Calendar of Golarion\1[^>]*><\/span>/gi
  let match
  while ((match = spanRe.exec(text)) !== null) {
    const attrs = attributesFromTag(match[0])
    if (attrs.calendar !== CALENDAR_NAME) continue
    const start = parseDate(attrs.date || attrs.from)
    if (!start) continue
    const endValue = attrs["end-date"] || attrs.to
    const parsedEnd = endValue ? parseDate(endValue) : null
    const end = parsedEnd && compareDatePoints(parsedEnd, start) > 0 ? parsedEnd : null
    const name = attrs.name || "Untitled event"
    const eventKey = `${campaign}|${rangeIdentity(start, end ?? start)}|${normalizedName(name)}`
    if (canonicalCampaignEvents.has(eventKey)) continue

    pushCampaignEvent(events, {
      start,
      end,
      name,
      category: attrs.category || "Miscellaneous Events",
      campaign,
      source,
    })
    canonicalCampaignEvents.add(eventKey)
    inlineCampaignRanges.add(`${campaign}|${rangeIdentity(start, end ?? start)}`)
  }

  if (!campaign || fm.type === "campaign" || fm.type === "timeline") continue

  const rangeStart = parseDate(fm.event_start) || parseDate(fm.campaign_date_start)
  const rangeEnd = parseDate(fm.event_end) || parseDate(fm.campaign_date_end)
  const singleDate = parseDate(fm.event_date) || parseDate(fm.campaign_date)
  const start = rangeStart || singleDate
  if (!start) continue
  const end =
    rangeStart && rangeEnd && compareDatePoints(rangeEnd, rangeStart) > 0 ? rangeEnd : null
  const type = String(fm.type || "").toLowerCase()

  pendingFrontmatterEvents.push({
    start,
    end,
    name: fm.calendar_event_name || fm.title || path.basename(file, path.extname(file)),
    category: fm.calendar_category || (type === "report" ? "Session Reports" : "Campaign Events"),
    campaign,
    source,
    type: fm.type || null,
  })
}

// Second pass: frontmatter supplies events for pages that do not already have a
// canonical inline definition. Exact name/range duplicates are always suppressed.
// Session reports are also suppressed when the campaign timeline already defines an
// inline event on the same date/range, because the report title describes the record,
// not a second historical event.
for (const candidate of pendingFrontmatterEvents) {
  const { start, end, name, category, campaign, source, type } = candidate
  const rangeKey = `${campaign}|${rangeIdentity(start, end ?? start)}`
  const eventKey = `${rangeKey}|${normalizedName(name)}`

  if (canonicalCampaignEvents.has(eventKey)) continue
  if (type === "report" && inlineCampaignRanges.has(rangeKey)) continue

  pushCampaignEvent(events, { start, end, name, category, campaign, source })
  canonicalCampaignEvents.add(eventKey)
}

const historicalEvents = await readHistoricalEvents()
const verifiedHistory = await readVerifiedHistory()
events.push(...historicalEvents, ...verifiedHistory)

events.sort(
  (a, b) =>
    a.year - b.year ||
    (a.month ?? -1) - (b.month ?? -1) ||
    (a.day ?? -1) - (b.day ?? -1) ||
    a.name.localeCompare(b.name),
)

const payload = {
  calendar: CALENDAR_NAME,
  months: MONTHS,
  weekdays: WEEKDAYS,
  leapRule: { interval: 4, month: 1 },
  realWorldYearOffset: 2700,
  campaigns: await readCampaigns(files),
  holidays: await readHolidays(),
  events,
}

const output = JSON.stringify(payload, null, 2) + "\n"
for (const target of [STATIC_OUTPUT, PUBLIC_OUTPUT]) {
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, output, "utf8")
}
console.log(
  `Generated ${events.length - historicalEvents.length - verifiedHistory.length} campaign event dates, ${historicalEvents.length} Time.Graphics timeline events, ${verifiedHistory.length} verified history events, ${payload.holidays.length} holidays, and ${payload.campaigns.length} campaigns`,
)
