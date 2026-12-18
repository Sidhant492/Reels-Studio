import type { ReelPlan, VisualType } from './types';

const VISUAL_TYPES: VisualType[] = ['process', 'cycle', 'compare', 'concept'];
const MIN_ACCEPTED_SECONDS = 30;
const MAX_ACCEPTED_SECONDS = 90;
const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'but', 'by', 'for', 'from', 'has', 'have',
  'how', 'in', 'into', 'is', 'it', 'its', 'of', 'on', 'or', 'our', 'that', 'the', 'their', 'them',
  'then', 'there', 'these', 'this', 'those', 'to', 'was', 'were', 'what', 'when', 'where', 'which',
  'who', 'will', 'with', 'you', 'your',
]);

export function getEstimatedWordsPerMinute(value = process.env.ELEVENLABS_ESTIMATED_WORDS_PER_MINUTE) {
  const configured = Number(value || 141);
  return Number.isFinite(configured) && configured >= 80 && configured <= 220 ? configured : 141;
}

function countWords(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function keywords(text: string) {
  const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
  const selected: string[] = [];
  for (const word of words) {
    const cleaned = word.replace(/[.,!?;:]+$/g, '');
    if (cleaned.length < 3 || STOP_WORDS.has(cleaned.toLocaleLowerCase())
      || selected.some((item) => item.toLocaleLowerCase() === cleaned.toLocaleLowerCase())) continue;
    selected.push(cleaned);
    if (selected.length === 4) break;
  }
  return selected;
}

export function createManualReelPlan(input: {
  topic: string;
  script: string;
  visualType: VisualType;
  wordsPerMinute?: number;
}): ReelPlan {
  const script = input.script.trim().replace(/\s+/g, ' ');
  if (script.length < 40 || script.length > 10_000) {
    throw new Error('Enter a narration between 40 and 10,000 characters.');
  }
  if (!VISUAL_TYPES.includes(input.visualType)) throw new Error('Choose one of the available visual layouts.');

  const wordsPerMinute = input.wordsPerMinute === undefined
    ? getEstimatedWordsPerMinute()
    : Number.isFinite(input.wordsPerMinute) && input.wordsPerMinute >= 80 && input.wordsPerMinute <= 220
      ? input.wordsPerMinute
      : 141;
  const scriptWordCount = countWords(script);
  const preciseDurationSeconds = (scriptWordCount / wordsPerMinute) * 60;
  const estimatedDurationSeconds = Math.round(preciseDurationSeconds * 10) / 10;
  const targetWordRange = {
    min: Math.ceil(wordsPerMinute),
    max: Math.floor((wordsPerMinute * 90) / 60),
  };

  if (preciseDurationSeconds < MIN_ACCEPTED_SECONDS || preciseDurationSeconds > MAX_ACCEPTED_SECONDS) {
    throw new Error(
      `This narration is about ${Math.round(estimatedDurationSeconds)} seconds at the selected voice’s estimated pace. `
      + 'Use a script estimated between 30 and 90 seconds; ElevenLabs was not called.',
    );
  }

  const sceneCount = Math.max(3, Math.min(8, Math.round(scriptWordCount / 30)));
  const words = script.split(' ');
  const scenes = Array.from({ length: sceneCount }, (_, index) => {
    const start = Math.floor((index * words.length) / sceneCount);
    const end = Math.floor(((index + 1) * words.length) / sceneCount);
    const narration = words.slice(start, end).join(' ');
    const labels = keywords(narration);
    while (labels.length < 2) labels.push(labels.length === 0 ? `Scene ${index + 1}` : 'Key idea');
    const heading = `Scene ${String(index + 1).padStart(2, '0')}`;
    const onScreenText = narration.split(' ').slice(0, 9).join(' ').slice(0, 80);
    return {
      heading,
      narration,
      onScreenText,
      visualType: input.visualType,
      visualLabels: labels,
    };
  });

  return {
    title: input.topic.trim().slice(0, 120),
    script,
    scenes,
    preflight: {
      status: 'passed',
      scriptWordCount,
      targetWordRange,
      estimatedWordsPerMinute: wordsPerMinute,
      estimatedDurationSeconds,
      attempts: 0,
      checkedAt: new Date(),
    },
  };
}
