const DEFAULT_SPEECH_SPEED = 1.08;
const MIN_SPEECH_SPEED = 0.7;
const MAX_SPEECH_SPEED = 1.2;

export function getElevenLabsSpeechSpeed(value = process.env.ELEVENLABS_SPEECH_SPEED) {
  const configured = Number(value ?? DEFAULT_SPEECH_SPEED);
  return Number.isFinite(configured) && configured >= MIN_SPEECH_SPEED && configured <= MAX_SPEECH_SPEED
    ? configured
    : DEFAULT_SPEECH_SPEED;
}

export function getEstimatedWordsPerMinute(
  value = process.env.ELEVENLABS_ESTIMATED_WORDS_PER_MINUTE,
  speed = getElevenLabsSpeechSpeed(),
) {
  const configured = Number(value || 141);
  const basePace = Number.isFinite(configured) && configured >= 80 && configured <= 220 ? configured : 141;
  return Math.round(basePace * speed);
}
