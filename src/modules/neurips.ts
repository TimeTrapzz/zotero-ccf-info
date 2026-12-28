import { normalizeTitle } from "./citations";

function field(item: Zotero.Item, name: string): string {
  try {
    const value = item.getField(name);
    return typeof value === "string" ? value.trim() : "";
  } catch {
    return "";
  }
}

const acceptedVenue = /^neurips\.cc\/20\d{2}\/conference$/i;
const otherTrack =
  /\b(?:workshops?|challenges?|tracks?|submission|submitted|rejected|withdrawn|under review|not accepted|desk reject)\b/i;

function venueFields(item: Zotero.Item): string[] {
  const values = ["conferenceName", "proceedingsTitle", "publicationTitle"].map(
    (name) => field(item, name),
  );
  for (const line of field(item, "extra").split(/\r?\n/)) {
    const match = line.match(
      /^(?:venue(?:id)?|conference(?: name)?|booktitle|event-title|container-title|proceedings title):\s*(.+)$/i,
    );
    if (match) values.push(match[1].trim());
  }
  return values.filter(Boolean);
}

// Only accept whole venue labels. A topic, workshop name or submission URL
// containing "NeurIPS" alone is not evidence of acceptance at the conference.
function isMainConference(value: string): boolean {
  if (acceptedVenue.test(value)) return true;
  const label = value
    .toLowerCase()
    .replace(/[(),.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (
    /^(?:20\d{2} )?(?:neurips|nips)(?: 20\d{2})?(?: (?:poster|oral|spotlight(?: poster)?|conference))?$/.test(
      label,
    ) ||
    /^(?:proceedings of )?(?:the )?(?:20\d{2} )?(?:(?:\d+(?:st|nd|rd|th)|(?:thirty|forty)(?:[- ]\w+)?) )?(?:annual )?conference on neural information processing systems(?: (?:neurips|nips))?(?: 20\d{2})?$/.test(
      label,
    ) ||
    /^advances in neural information processing systems(?: \d+)?(?: (?:neurips|nips))?(?: 20\d{2})?$/.test(
      label,
    )
  );
}

export function hasNeurIPSMetadata(item: Zotero.Item): boolean {
  const values = venueFields(item);
  return (
    !values.some((s) => otherTrack.test(s.replace(/_/g, " "))) &&
    values.some(isMainConference)
  );
}

// Send only a forum ID from a recognized OpenReview URL, never a library
// title or arbitrary URL. An unsuccessful lookup leaves the DBLP result intact.
export function openReviewId(item: Zotero.Item): string | undefined {
  const url = field(item, "url");
  if (!/^https?:\/\/(?:www\.)?openreview\.net\/(?:forum|pdf)\?/i.test(url))
    return;
  if (venueFields(item).some((s) => otherTrack.test(s.replace(/_/g, " "))))
    return;
  return url.split("#")[0].match(/[?&]id=([a-zA-Z0-9_-]+)(?:&|$)/)?.[1];
}

export function isAcceptedNeurIPSNote(
  data: unknown,
  id: string,
  title: string,
): boolean {
  const notes = (data as { notes?: unknown })?.notes;
  if (!Array.isArray(notes) || notes.length !== 1) return false;
  const note = notes[0];
  const content = note?.content;
  const venueId = content?.venueid?.value;
  return (
    note?.id === id &&
    note.forum === id &&
    !note.ddate &&
    typeof venueId === "string" &&
    acceptedVenue.test(venueId) &&
    typeof content.title?.value === "string" &&
    normalizeTitle(content.title.value) === normalizeTitle(title)
  );
}
