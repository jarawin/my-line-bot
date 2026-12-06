import type { LineMessage } from '../types';

// ---------------------------------------------------------------------------
// Byte-size measurement
// ---------------------------------------------------------------------------

// LINE hard-caps a single bubble's defining JSON at 30KB (measured in UTF-8 bytes,
// not JS string length — Thai text is 3 bytes/char, emoji up to 4). We pack pages
// against a budget well under that to leave room for the header/footer/style
// scaffolding that isn't part of `rows` when this is measured.
export const MAX_BUBBLE_BYTES = 24 * 1024;

function byteSize(rows: unknown[]): number {
    if (rows.length === 0) return 0;
    return Buffer.byteLength(JSON.stringify(rows), 'utf8');
}

// ---------------------------------------------------------------------------
// Bubble builder
// ---------------------------------------------------------------------------

export function buildBubble(header: unknown, bodyRows: unknown[], footer?: unknown): unknown {
    const b: Record<string, unknown> = {
        type: 'bubble', size: 'mega', header,
        styles: { footer: { separator: true } },
    };
    if (bodyRows.length > 0) {
        b.body = { type: 'box', layout: 'vertical', contents: bodyRows, paddingAll: '5px', spacing: 'sm' };
    }
    if (footer) b.footer = footer;
    return b;
}

// ---------------------------------------------------------------------------
// Row pager — stateful page filler
// ---------------------------------------------------------------------------

/**
 * Creates a stateful pager that fills body-row pages up to `maxRows` per page.
 *
 * `maxRows` is a soft target (row count) used to decide when to *proactively*
 * start a new page — cheap to check, and right in the overwhelming majority of
 * cases. As a hard guarantee, `push()` also measures the actual UTF-8 byte size
 * of the page after adding rows; if that ever exceeds `MAX_BUBBLE_BYTES` (which
 * only happens when content is unexpectedly long, e.g. long LINE display names),
 * the just-added rows are moved to a fresh page instead. This is what actually
 * prevents LINE's "Too large flex message" 30KB error, regardless of how far off
 * `maxRows` is from reality for any given batch of content.
 *
 * If a page can't be split further (`maxPages` already reached), `wasTruncated`
 * is set so callers can react (e.g. fall back to compact mode).
 *
 * @param maxRows         Max body rows per bubble (soft target)
 * @param maxPages        Max total pages (bubbles) to generate
 * @param initRows        Rows pre-filled into page 0 (e.g. section header + separator)
 * @param reservedRows    Rows already counted toward page 0's budget (existing body content)
 * @param makeContHeader  Returns rows placed at the top of every continuation page
 */
export function createPager(
    maxRows: number,
    maxPages: number,
    initRows: unknown[],
    reservedRows: number,
    makeContHeader: () => unknown[],
) {
    const pages: unknown[][] = [[...initRows]];
    let pi = 0;
    let rc = reservedRows + initRows.length;
    let wasTruncated = false;

    function startNewPage(): boolean {
        if (pages.length >= maxPages) return false;
        const hdr = makeContHeader();
        pages.push([...hdr]);
        pi++;
        rc = hdr.length;
        return true;
    }

    return {
        get pages(): unknown[][] { return pages; },
        get wasTruncated(): boolean { return wasTruncated; },

        /** Whether `n` more rows fit on the current page (soft, row-count based) */
        fits(n: number): boolean { return rc + n <= maxRows; },

        /** Append rows to the current page; auto-splits to a new page if the byte budget is exceeded */
        push(...rows: unknown[]): void {
            const page = pages[pi]!;
            const beforeCount = page.length;
            page.push(...rows);
            rc += rows.length;

            if (byteSize(page) > MAX_BUBBLE_BYTES && beforeCount > 0) {
                // Too big even though the soft row-count budget said it'd fit —
                // move the rows that just pushed it over the edge to a fresh page.
                page.length = beforeCount;
                rc -= rows.length;
                if (startNewPage()) {
                    pages[pi]!.push(...rows);
                    rc += rows.length;
                } else {
                    // No more pages available — put them back rather than silently
                    // dropping data; the bubble will exceed budget, but callers can
                    // check `wasTruncated` and fall back to compact mode instead.
                    page.push(...rows);
                    rc += rows.length;
                    wasTruncated = true;
                }
            }
        },

        /**
         * Start a new continuation page.
         * Returns `false` (and does nothing) if `maxPages` is already reached.
         */
        newPage(): boolean {
            const ok = startNewPage();
            if (!ok) wasTruncated = true;
            return ok;
        },
    };
}

// ---------------------------------------------------------------------------
// Pages → LineMessage[]
// ---------------------------------------------------------------------------

/**
 * Groups pre-built bubbles into LINE messages, carousel-grouped or one-per-message.
 *
 * @param buildPageBubble  Builds a single bubble from one page's rows (+ shared footer)
 * @param stackMode        true = one bubble per LINE message (vertical scroll, no
 *                          carousel swipe); false = group up to `bubblesPerMsg`
 *                          bubbles into a carousel per message (default LINE UX)
 * @param bubblesPerMsg    Bubbles per carousel message (ignored when stackMode)
 * @param maxMessages      Max LINE messages to emit
 */
export function groupPagesIntoMessages(
    pages: unknown[][],
    buildPageBubble: (rows: unknown[]) => unknown,
    altText: string,
    bubblesPerMsg: number,
    maxMessages: number,
    stackMode = false,
): LineMessage[] {
    if (pages.length <= 1) {
        return [{ type: 'flex', altText, contents: buildPageBubble(pages[0] ?? []) }];
    }

    const messages: LineMessage[] = [];

    if (stackMode) {
        for (const pageRows of pages) {
            if (messages.length >= maxMessages) break;
            messages.push({ type: 'flex', altText, contents: buildPageBubble(pageRows) });
        }
        return messages;
    }

    for (let start = 0; start < pages.length && messages.length < maxMessages; start += bubblesPerMsg) {
        const chunk = pages.slice(start, start + bubblesPerMsg);
        const bubbles = chunk.map(pageRows => buildPageBubble(pageRows));
        const contents = bubbles.length === 1 ? bubbles[0] : { type: 'carousel', contents: bubbles };
        messages.push({ type: 'flex', altText, contents });
    }
    return messages;
}

/**
 * Converts pre-computed pages into LINE flex messages using the shared
 * header+footer bubble style (used by credit-flex.ts).
 *
 * `existingRows` are prepended to the first bubble's body rows.
 * `footer` appears on every bubble.
 *
 * @param bubblesPerMsg  Bubbles per carousel message (caller-defined per flex type)
 * @param maxMessages    Max LINE messages to emit (caller-defined per flex type)
 * @param stackMode      true = one bubble per message instead of carousel-grouped
 */
export function pagesToMessages(
    pages: unknown[][],
    header: unknown,
    existingRows: unknown[],
    footer: unknown | undefined,
    altText: string,
    bubblesPerMsg: number,
    maxMessages: number,
    stackMode = false,
): LineMessage[] {
    let first = true;
    return groupPagesIntoMessages(
        pages,
        (pageRows) => {
            const rows = first ? [...existingRows, ...pageRows] : [...pageRows];
            first = false;
            return buildBubble(header, rows, footer);
        },
        altText,
        bubblesPerMsg,
        maxMessages,
        stackMode,
    );
}
