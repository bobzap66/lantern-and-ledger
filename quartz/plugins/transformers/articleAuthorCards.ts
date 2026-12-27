import fs from "node:fs"
import path from "node:path"
import YAML from "yaml"
import { QuartzTransformerPlugin } from "../types"
import { simplifySlug, slugifyFilePath } from "../../util/path"
import { imageDimensionAttributes } from "./imageAltText"

const AUTHOR_CSS = `
.isr-author-card {
  display: grid;
  grid-template-columns: 5.5rem minmax(0, 1fr);
  gap: 1rem;
  align-items: center;
  margin: 1.25rem 0 1.75rem;
  padding: 0.9rem 1rem;
  border: 1px solid var(--lightgray);
  border-radius: 0.65rem;
  background: color-mix(in srgb, var(--light) 91%, var(--lightgray) 9%);
  box-shadow: 0 0.12rem 0.45rem color-mix(in srgb, var(--dark) 8%, transparent);
  text-align: left;
}

.isr-author-card p,
.isr-author-card a,
.isr-author-card span {
  text-align: left;
}

.isr-author-card-portrait,
.isr-author-card-initials {
  width: 5.5rem;
  height: 5.5rem;
  margin: 0;
  border-radius: 0.5rem;
  object-fit: cover;
  object-position: top center;
  background: var(--lightgray);
}

.isr-author-card-initials {
  display: grid;
  place-items: center;
  color: var(--darkgray);
  font-family: var(--headerFont);
  font-size: 1.55rem;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.isr-author-card-copy { min-width: 0; }

.isr-author-card-eyebrow {
  margin: 0 0 0.15rem;
  color: var(--gray);
  font-size: 0.73rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.isr-author-card-name {
  margin: 0;
  font-family: var(--headerFont);
  font-size: 1.15rem;
  font-weight: 700;
  line-height: 1.2;
}

.isr-author-card-role {
  margin: 0.15rem 0 0.4rem;
  color: var(--darkgray);
  font-size: 0.9rem;
  font-style: italic;
}

.isr-author-card-bio {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.45;
}

.isr-author-card-footer {
  display: flex;
  flex-wrap: wrap;
  gap: 0.55rem 0.85rem;
  align-items: baseline;
  margin-top: 0.55rem;
  font-size: 0.8rem;
}

.isr-author-card-count { color: var(--gray); }

.isr-author-card-link {
  font-weight: 700;
  text-decoration: none;
}

.isr-contributors {
  margin: 1rem 0 1.5rem;
  padding: 0.75rem 0.85rem;
  border: 1px solid var(--lightgray);
  border-radius: 0.6rem;
  background: color-mix(in srgb, var(--light) 95%, var(--lightgray) 5%);
  text-align: left;
}

.isr-contributors-label {
  margin: 0 0 0.55rem;
  color: var(--gray);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.isr-contributors-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem 1rem;
  align-items: center;
}

.isr-contributor {
  display: grid;
  grid-template-columns: 2.6rem minmax(0, 1fr);
  gap: 0.55rem;
  align-items: center;
  min-width: 11rem;
  text-decoration: none;
  color: inherit;
}

.isr-contributor:hover .isr-contributor-name { text-decoration: underline; }

.isr-contributor-portrait,
.isr-contributor-initials {
  width: 2.6rem;
  height: 2.6rem;
  margin: 0;
  border-radius: 0.4rem;
  object-fit: cover;
  object-position: top center;
  background: var(--lightgray);
}

.isr-contributor-initials {
  display: grid;
  place-items: center;
  color: var(--darkgray);
  font-family: var(--headerFont);
  font-size: 0.85rem;
  font-weight: 700;
}

.isr-contributor-copy { min-width: 0; }

.isr-contributor-name {
  display: block;
  font-weight: 700;
  line-height: 1.15;
  text-align: left;
}

.isr-contributor-role {
  display: block;
  margin-top: 0.1rem;
  color: var(--gray);
  font-size: 0.76rem;
  font-style: italic;
  line-height: 1.2;
  text-align: left;
}

.isr-author-articles,
.isr-author-contributions {
  margin: 1.5rem 0;
}

.isr-author-articles ul,
.isr-author-contributions ul {
  margin-top: 0.6rem;
}

.isr-author-article-date {
  color: var(--gray);
  font-size: 0.88em;
}

@media (max-width: 600px) {
  .isr-author-card {
    grid-template-columns: 4.25rem minmax(0, 1fr);
    gap: 0.75rem;
    padding: 0.75rem;
  }

  .isr-author-card-portrait,
  .isr-author-card-initials {
    width: 4.25rem;
    height: 4.25rem;
  }

  .isr-author-card-initials { font-size: 1.2rem; }
  .isr-contributors-list { display: grid; }
  .isr-contributor { min-width: 0; }
}
`

type Note = {
  absolutePath: string
  relativePath: string
  slug: any
  frontmatter: Record<string, any>
}

const GOLARION_MONTHS = new Map([
  ["abadius", 1],
  ["calistril", 2],
  ["pharast", 3],
  ["gozran", 4],
  ["desnus", 5],
  ["sarenith", 6],
  ["erastus", 7],
  ["arodus", 8],
  ["rova", 9],
  ["lamashan", 10],
  ["neth", 11],
  ["kuthona", 12],
])

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}

function encodeRelativeUrl(value: string) {
  return value
    .replaceAll("\\", "/")
    .split("/")
    .map((segment) => (segment === "." || segment === ".." ? segment : encodeURIComponent(segment)))
    .join("/")
}

function readFrontmatter(filePath: string): Record<string, any> {
  try {
    const source = fs.readFileSync(filePath, "utf8")
    const match = source.match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
    return match ? (YAML.parse(match[1]) ?? {}) : {}
  } catch {
    return {}
  }
}

function markdownFiles(directory: string): string[] {
  const result: string[] = []
  const visit = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) visit(full)
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) result.push(full)
    }
  }
  visit(directory)
  return result
}

function authorKey(value: unknown) {
  let text = String(value ?? "").trim()
  const wikiLink = text.match(/^\[\[([\s\S]*?)\]\]$/)
  if (wikiLink) {
    const [target, label] = wikiLink[1].split("|", 2)
    text = label?.trim() || path.posix.basename(target.split("#", 1)[0]).replace(/\.md$/i, "")
  }
  return text.trim().toLowerCase()
}

function contributorNames(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item ?? "").trim()).filter(Boolean)
  if (typeof value === "string" && value.trim()) return [value.trim()]
  return []
}

function authorNames(note: Note): string[] {
  const title = String(note.frontmatter?.title ?? path.basename(note.relativePath, ".md"))
  return [
    title,
    path.basename(note.relativePath, ".md"),
    ...contributorNames(note.frontmatter?.aliases),
  ]
}

function plainText(node: any): string {
  if (node?.type === "text") return String(node.value ?? "")
  return Array.isArray(node?.children) ? node.children.map(plainText).join("") : ""
}

function initials(value: string) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

function publicationRank(value: unknown) {
  const text = String(value ?? "").trim()
  const golarion = text.match(/^(\d+)-([A-Za-z]+)-(\d+)$/)
  if (golarion) {
    const year = Number(golarion[1])
    const month = GOLARION_MONTHS.get(golarion[2].toLowerCase()) ?? 0
    const day = Number(golarion[3])
    return year * 10000 + month * 100 + day
  }
  const iso = Date.parse(text)
  return Number.isFinite(iso) ? iso : 0
}

function publicationDate(frontmatter: Record<string, any> | undefined) {
  return frontmatter?.publication_date ?? frontmatter?.publication_date_ar
}

function isBeaconPublishedPost(frontmatter: Record<string, any> | undefined) {
  const type = String(frontmatter?.type ?? "").trim().toLowerCase()
  const publication = String(frontmatter?.publication ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
  return (type === "vignette" || type === "session-report") &&
    publication === "beacon & bulletin"
}


function isSessionNote(frontmatter: Record<string, any> | undefined) {
  return String(frontmatter?.type ?? "").trim().toLowerCase() === "session-note"
}

function relativeSlugHref(fromRelativePath: string, toSlug: any) {
  const fromSlug = simplifySlug(slugifyFilePath(fromRelativePath as any))
  const normalizedFromSlug = String(fromSlug).replaceAll("\\", "/")
  const isIndex = path.posix.basename(fromRelativePath).toLowerCase() === "index.md"
  const fromDirectory = isIndex ? normalizedFromSlug : path.posix.dirname(normalizedFromSlug)
  let href = path.posix.relative(fromDirectory, String(toSlug).replaceAll("\\", "/"))
  if (!href.startsWith(".")) href = `./${href}`
  return href
}

export const ArticleAuthorCards: QuartzTransformerPlugin = () => {
  let root = ""
  let authors = new Map<string, Note>()
  let articlesByAuthor = new Map<string, Note[]>()
  let postsByAuthor = new Map<string, Note[]>()
  let contributionsByAuthor = new Map<string, Note[]>()

  const ensureIndex = (vaultRoot: string) => {
    if (root === vaultRoot && authors.size > 0) return
    root = vaultRoot
    authors = new Map()
    articlesByAuthor = new Map()
    postsByAuthor = new Map()
    contributionsByAuthor = new Map()

    const all = markdownFiles(vaultRoot).map((absolutePath) => {
      const relativePath = path.relative(vaultRoot, absolutePath).replaceAll("\\", "/")
      return {
        absolutePath,
        relativePath,
        slug: simplifySlug(slugifyFilePath(relativePath as any)),
        frontmatter: readFrontmatter(absolutePath),
      }
    })

    for (const note of all) {
      const isPublished = note.frontmatter?.draft !== true && note.frontmatter?.publish !== false
      if (!isPublished) continue

      if (note.frontmatter?.type === "author" || note.frontmatter?.type === "contributor") {
        for (const name of authorNames(note)) {
          const key = authorKey(name)
          if (key) authors.set(key, note)
        }
      }
    }

    for (const note of all) {
      const isPublished = note.frontmatter?.draft !== true && note.frontmatter?.publish !== false
      if (!isPublished) continue

      const type = String(note.frontmatter?.type ?? "")
        .trim()
        .toLowerCase()
      if (type === "article" || isBeaconPublishedPost(note.frontmatter) || isSessionNote(note.frontmatter)) {
        const key = authorKey(note.frontmatter?.author)
        if (key) {
          const author = authors.get(key)
          const canonicalKey = author
            ? authorKey(author.frontmatter?.title ?? path.basename(author.relativePath, ".md"))
            : key
          const posts = postsByAuthor.get(canonicalKey) ?? []
          posts.push(note)
          postsByAuthor.set(canonicalKey, posts)

          if (type === "article" || isSessionNote(note.frontmatter)) {
            const articles = articlesByAuthor.get(canonicalKey) ?? []
            articles.push(note)
            articlesByAuthor.set(canonicalKey, articles)
          }
        }
      }

      for (const contributor of contributorNames(note.frontmatter?.contributors)) {
        const key = authorKey(contributor)
        if (!key) continue
        const author = authors.get(key)
        const canonicalKey = author
          ? authorKey(author.frontmatter?.title ?? path.basename(author.relativePath, ".md"))
          : key
        const list = contributionsByAuthor.get(canonicalKey) ?? []
        list.push(note)
        contributionsByAuthor.set(canonicalKey, list)
      }
    }

    for (const list of articlesByAuthor.values()) {
      list.sort(
        (a, b) =>
          publicationRank(publicationDate(b.frontmatter)) -
            publicationRank(publicationDate(a.frontmatter)) ||
          String(a.frontmatter?.title ?? "").localeCompare(String(b.frontmatter?.title ?? "")),
      )
    }

    for (const list of postsByAuthor.values()) {
      list.sort(
        (a, b) =>
          publicationRank(publicationDate(b.frontmatter)) -
            publicationRank(publicationDate(a.frontmatter)) ||
          String(a.frontmatter?.title ?? "").localeCompare(String(b.frontmatter?.title ?? "")),
      )
    }

    for (const list of contributionsByAuthor.values()) {
      list.sort(
        (a, b) =>
          publicationRank(publicationDate(b.frontmatter)) -
            publicationRank(publicationDate(a.frontmatter)) ||
          String(a.frontmatter?.title ?? "").localeCompare(String(b.frontmatter?.title ?? "")),
      )
    }
  }

  return {
    name: "ArticleAuthorCards",
    markdownPlugins(ctx) {
      return [
        () => (tree: any, file: any) => {
          const sourcePath = file.path || file.data?.filePath
          if (!sourcePath || !Array.isArray(tree?.children)) return

          const vaultRoot = path.resolve(ctx.argv.directory)
          ensureIndex(vaultRoot)

          const absoluteSource = path.resolve(sourcePath)
          const relativeSource = path.relative(vaultRoot, absoluteSource).replaceAll("\\", "/")
          const sourceFm = readFrontmatter(absoluteSource)

          if (sourceFm?.type === "author") {
            const key = authorKey(sourceFm?.title ?? path.basename(relativeSource, ".md"))
            const isBeaconAuthor = String(sourceFm?.site_publication ?? sourceFm?.publication ?? "")
              .trim()
              .toLowerCase() === "beacon & bulletin"
            // Include session notes alongside articles. Beacon profiles
            // also include their published vignette and legacy session-report posts.
            const publishedWork = isBeaconAuthor
              ? (postsByAuthor.get(key) ?? [])
              : (articlesByAuthor.get(key) ?? [])
            const contributions = contributionsByAuthor.get(key) ?? []
            if (publishedWork.length === 0 && contributions.length === 0) return

            const name = String(sourceFm?.title ?? path.basename(relativeSource, ".md"))
            const sections: string[] = []

            if (publishedWork.length > 0) {
              const items = publishedWork
                .map((article) => {
                  const title = String(
                    article.frontmatter?.title ?? path.basename(article.relativePath, ".md"),
                  )
                  const date = String(publicationDate(article.frontmatter) ?? "").trim()
                  const href = relativeSlugHref(relativeSource, article.slug)
                  return `<li><a href="${escapeHtml(href)}">${escapeHtml(title)}</a>${date ? ` <span class="isr-author-article-date">— ${escapeHtml(date)}</span>` : ""}</li>`
                })
                .join("\n")
              sections.push(
                [
                  '<section class="isr-author-articles">',
                  `<h2>${isBeaconAuthor ? "Published Work" : "Articles"} by ${escapeHtml(name)}</h2>`,
                  `<ul>\n${items}\n</ul>`,
                  "</section>",
                ].join("\n"),
              )
            }

            if (contributions.length > 0) {
              const items = contributions
                .map((note) => {
                  const title = String(
                    note.frontmatter?.title ?? path.basename(note.relativePath, ".md"),
                  )
                  const date = String(publicationDate(note.frontmatter) ?? "").trim()
                  const href = relativeSlugHref(relativeSource, note.slug)
                  return `<li><a href="${escapeHtml(href)}">${escapeHtml(title)}</a>${date ? ` <span class="isr-author-article-date">— ${escapeHtml(date)}</span>` : ""}</li>`
                })
                .join("\n")
              sections.push(
                [
                  '<section class="isr-author-contributions">',
                  `<h2>Contributions by ${escapeHtml(name)}</h2>`,
                  `<ul>\n${items}\n</ul>`,
                  "</section>",
                ].join("\n"),
              )
            }

            const breaks = tree.children
              .map((node: any, index: number) => (node?.type === "thematicBreak" ? index : -1))
              .filter((index: number) => index >= 0)
            const insertAt = breaks.length > 0 ? breaks[breaks.length - 1] : tree.children.length
            tree.children.splice(insertAt, 0, { type: "html", value: sections.join("\n") })
            return
          }

          let authorCard = ""
          const sourceType = String(sourceFm?.type ?? "")
            .trim()
            .toLowerCase()
          const isCampaignEditorial =
            sourceType === "campaign" && typeof sourceFm?.editorial_author === "string" &&
            sourceFm.editorial_author.trim().length > 0
          if (sourceType === "article" || isBeaconPublishedPost(sourceFm) || isSessionNote(sourceFm) || isCampaignEditorial) {
            const key = authorKey(isCampaignEditorial ? sourceFm?.editorial_author : sourceFm?.author)
            const author = authors.get(key)
            if (author) {
              const fm = author.frontmatter
              const name = String(fm.title ?? path.basename(author.relativePath, ".md"))
              const role = typeof fm.role === "string" ? fm.role : ""
              const shortBio = typeof fm.short_bio === "string" ? fm.short_bio : ""
              const portrait = typeof fm.portrait === "string" ? fm.portrait : ""
              const authorKeyForIndex = authorKey(
                fm.title ?? path.basename(author.relativePath, ".md"),
              )
              const count = postsByAuthor.get(authorKeyForIndex)?.length ?? 0
              const authorHref = relativeSlugHref(relativeSource, author.slug)
              const sourceDirectory = path.dirname(absoluteSource)
              const imageHtml = portrait
                ? `<img class="isr-author-card-portrait" src="${encodeRelativeUrl(path.relative(sourceDirectory, path.resolve(vaultRoot, portrait)))}" alt="Portrait of ${escapeHtml(name)}"${imageDimensionAttributes(path.resolve(vaultRoot, portrait))} loading="lazy" decoding="async">`
                : `<div class="isr-author-card-initials" aria-hidden="true">${escapeHtml(initials(name))}</div>`

              authorCard = [
                '<aside class="isr-author-card" aria-label="About the author">',
                imageHtml,
                '<div class="isr-author-card-copy">',
                '<p class="isr-author-card-eyebrow">About the author</p>',
                `<p class="isr-author-card-name">${escapeHtml(name)}</p>`,
                role ? `<p class="isr-author-card-role">${escapeHtml(role)}</p>` : "",
                shortBio ? `<p class="isr-author-card-bio">${escapeHtml(shortBio)}</p>` : "",
                '<div class="isr-author-card-footer">',
                `<a class="isr-author-card-link" href="${escapeHtml(authorHref)}">About ${escapeHtml(name)} →</a>`,
                `<span class="isr-author-card-count">${count} published post${count === 1 ? "" : "s"} in the archive</span>`,
                "</div>",
                "</div>",
                "</aside>",
              ].join("\n")
            }
          }

          const contributorCards = contributorNames(sourceFm?.contributors)
            .map((contributor) => {
              const contributorNote = authors.get(authorKey(contributor))
              if (!contributorNote) return ""
              const fm = contributorNote.frontmatter
              const name = String(fm.title ?? contributor)
              const role = typeof fm.role === "string" ? fm.role : ""
              const portrait = typeof fm.portrait === "string" ? fm.portrait : ""
              const href = relativeSlugHref(relativeSource, contributorNote.slug)
              const sourceDirectory = path.dirname(absoluteSource)
              const imageHtml = portrait
                ? `<img class="isr-contributor-portrait" src="${encodeRelativeUrl(path.relative(sourceDirectory, path.resolve(vaultRoot, portrait)))}" alt="Portrait of ${escapeHtml(name)}"${imageDimensionAttributes(path.resolve(vaultRoot, portrait))} loading="lazy" decoding="async">`
                : `<span class="isr-contributor-initials" aria-hidden="true">${escapeHtml(initials(name))}</span>`
              return [
                `<a class="isr-contributor" href="${escapeHtml(href)}">`,
                imageHtml,
                '<span class="isr-contributor-copy">',
                `<span class="isr-contributor-name">${escapeHtml(name)}</span>`,
                role ? `<span class="isr-contributor-role">${escapeHtml(role)}</span>` : "",
                "</span>",
                "</a>",
              ].join("\n")
            })
            .filter(Boolean)

          const contributorStrip =
            contributorCards.length > 0
              ? [
                  '<aside class="isr-contributors" aria-label="Contributors">',
                  '<p class="isr-contributors-label">Contributors</p>',
                  `<div class="isr-contributors-list">\n${contributorCards.join("\n")}\n</div>`,
                  "</aside>",
                ].join("\n")
              : ""

          if (!authorCard && !contributorStrip) return

          // Campaign landing pages can place the shared author card immediately after
          // their editorial introduction without hardcoding author metadata or markup.
          if (isCampaignEditorial) {
            const markerIndex = tree.children.findIndex(
              (node: any) =>
                node?.type === "html" &&
                /<!--\s*CAMPAIGN_EDITORIAL_AUTHOR_CARD\s*-->/.test(String(node.value ?? "")),
            )
            if (markerIndex >= 0 && authorCard) {
              tree.children.splice(
                markerIndex,
                1,
                ...[authorCard, contributorStrip]
                  .filter(Boolean)
                  .map((value) => ({ type: "html", value })),
              )
            }
            return
          }

          const byline = authorCard
            ? tree.children.findIndex(
                (node: any) => node?.type === "paragraph" && /^by\b/i.test(plainText(node).trim()),
              )
            : -1
          const heading = authorCard
            ? tree.children.findIndex((node: any) => node?.type === "heading")
            : -1
          const firstBreak = tree.children.findIndex((node: any) => node?.type === "thematicBreak")
          // Multi-contributor newspaper issues have no primary author card.
          // Place their strip before the first story heading, after the masthead.
          const masthead = contributorStrip && !authorCard
            ? tree.children.findIndex((node: any) =>
                node?.type === "heading" &&
                /^the lantern and ledger$/i.test(plainText(node).trim()))
            : -1
          const firstStory = masthead >= 0
            ? tree.children.findIndex((node: any, index: number) =>
                index > masthead && node?.type === "heading")
            : -1
          const contributorByline = contributorStrip && !authorCard
            ? tree.children.findIndex((node: any) =>
                node?.type === "paragraph" && /^by\b/i.test(plainText(node).trim()))
            : -1
          const contributorHeading = contributorStrip && !authorCard
            ? tree.children.findIndex((node: any) => node?.type === "heading")
            : -1
          const insertAt =
            firstStory >= 0
              ? firstStory
              : masthead >= 0
                ? masthead + 1
                : contributorByline >= 0
                  ? contributorByline + 1
                  : contributorHeading >= 0
                    ? contributorHeading + 1
                    : byline >= 0
              ? byline + 1
              : heading >= 0
                ? heading + 1
                : firstBreak >= 0
                  ? firstBreak + 1
                  : 0
          const blocks = [authorCard, contributorStrip]
            .filter(Boolean)
            .map((value) => ({ type: "html", value }))
          tree.children.splice(insertAt, 0, ...blocks)
        },
      ]
    },
    externalResources() {
      return { css: [{ content: AUTHOR_CSS, inline: true }] }
    },
  }
}
