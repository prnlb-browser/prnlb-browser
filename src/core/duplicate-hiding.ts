import type { TopicData } from "./types.js";

export type VideoQuality = "1080p" | "2160p" | "720p";
type DetectedVideoQuality = VideoQuality | "480p";

const QUALITY_PATTERN = /\b(2160p|1080p|720p|480p)\b/gi;
const DURATION_PATTERN = /^(?:(\d+):)?(\d+):(\d{1,2})$/;

interface DuplicateCandidate {
  topic: TopicData;
  quality: DetectedVideoQuality;
  duration: string;
  durationSeconds: number | null;
  releaseDate: string | null;
}

function getQuality(title: string): DetectedVideoQuality | null {
  const match = title.match(QUALITY_PATTERN);
  const value = match?.[0]?.toLowerCase();
  return value === "1080p" || value === "2160p" || value === "720p" || value === "480p" ? value : null;
}

function getTitleIdentity(title: string): { key: string; releaseDate: string | null } {
  let releaseDate: string | null = null;
  // Genre/quality metadata can contain a year, a full date, or no date.
  const withoutMetadata = title.replace(/\[([^\[\]]*)\]\s*$/u, (block: string, tags: string) => {
    if (!getQuality(tags)) return block;
    releaseDate = tags.match(/^\s*(\d{4}(?:-\d{2}-\d{2})?)\b/)?.[1] ?? null;
    return " ";
  });
  const key = withoutMetadata
    .replace(/\(\s*(?:(\d{4})-(\d{2})-(\d{2})|(\d{2})-(\d{2})-(\d{4}))\s*\)/g,
      (_date: string, year: string | undefined, month: string | undefined, day: string | undefined,
        localDay: string | undefined, localMonth: string | undefined, localYear: string | undefined) => {
        releaseDate = year ? `${year}-${month}-${day}` : `${localYear}-${localMonth}-${localDay}`;
        return " ";
      })
    .replace(QUALITY_PATTERN, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
  return { key, releaseDate };
}

function releaseDatesMatch(first: string | null, second: string | null): boolean {
  if (!first || !second) return true;
  // A year-only date can agree with a full date; two full dates must agree.
  return first.startsWith(second) || second.startsWith(first);
}

function parseDurationSeconds(duration: string): number | null {
  const match = duration.trim().match(DURATION_PATTERN);
  if (!match) return null;

  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if ((match[1] !== undefined && minutes > 59) || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

function durationsMatch(first: DuplicateCandidate, second: DuplicateCandidate): boolean {
  if (first.durationSeconds !== null && second.durationSeconds !== null) {
    return Math.abs(first.durationSeconds - second.durationSeconds) <= 1;
  }
  return first.duration === second.duration;
}

export function hideDuplicateQualities(
  topics: TopicData[],
  preferredQuality: VideoQuality,
  onHidden?: (topic: TopicData, quality: DetectedVideoQuality) => void,
): TopicData[] {
  const groups = new Map<string, DuplicateCandidate[]>();

  for (const topic of topics) {
    const quality = getQuality(topic.title);
    const duration = topic.duration?.trim();
    if (!quality || !duration) continue;

    const { key, releaseDate } = getTitleIdentity(topic.title);
    const group = groups.get(key) ?? [];
    group.push({ topic, quality, duration, durationSeconds: parseDurationSeconds(duration), releaseDate });
    groups.set(key, group);
  }

  return topics.map((topic) => {
    const quality = getQuality(topic.title);
    const duration = topic.duration?.trim();
    if (!quality || !duration || quality === preferredQuality) return topic;

    const { key, releaseDate } = getTitleIdentity(topic.title);
    const group = groups.get(key);
    const candidate: DuplicateCandidate = {
      topic,
      quality,
      duration,
      durationSeconds: parseDurationSeconds(duration),
      releaseDate,
    };
    const hasDuplicateQuality = group?.some((other) =>
      other.quality !== quality && durationsMatch(candidate, other) && releaseDatesMatch(releaseDate, other.releaseDate),
    );
    if (!hasDuplicateQuality) return topic;

    onHidden?.(topic, quality);
    return { ...topic, hidden: 1 };
  });
}
