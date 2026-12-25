import type { HskSection, QuizQuestion, QuizQuestionKind } from './quizEngine.ts';

/**
 * Central policy governing what assistance and media are permitted during
 * timed Exam Mode vs. untimed Study Mode / post-submission Review.
 *
 * Pure and Node-safe so unit tests can sweep every generated quiz variant
 * for answer-leaking audio or assistance controls.
 */

export interface ExamAudioDecision {
  allowed: boolean;
  reason: string;
}

export interface ExamPolicy {
  allowAudio: boolean;
  audioReason: string;
  allowHint: boolean;
  allowOutline: boolean;
  allowDemoAnimate: boolean;
  allowReplayStrokes: boolean;
  allowAutoHintOnMistakes: boolean;
  allowRevealAnswer: boolean;
  allowCheckBeforeSubmit: boolean;
  preserveAttemptHistoryAcrossResets: boolean;
}

const NON_LISTENING_ANSWER_BEARING_SKILLS = [
  'cloze',
  '选词',
  '选字',
  'context',
  'composition',
  '组词',
  'radical',
  '偏旁',
  '部首',
  'pinyin & tone',
  'pinyin & tones',
  '拼音',
  'polyphone',
  '多音字',
  'pronunciation',
  '读音',
  'look-alike',
  '形近字',
  'spelling',
  '拼写',
  'vocabulary',
  '词义',
  'sentence comprehension',
  '句意',
  'reading',
  '阅读',
  'typo',
  '错别字',
  'measure word',
  '量词',
  'collocation',
  '搭配',
  'grammar',
  '语法',
  'word order',
  '语序',
];

const AUTHENTIC_LISTENING_SKILL_MARKERS = [
  'listening',
  '听力',
  '听音',
  '听词',
  '听句',
  '听对话',
];

const NON_AUDIO_KINDS_IN_EXAM = new Set<QuizQuestionKind>([
  'fill-blank',
  'scramble',
  'matching',
  'zaoju',
  'stroke',
  'pinyin-to-hanzi',
]);

/**
 * Returns true if the question is an authentic listening item where audio is
 * part of the prompt itself rather than a pronunciation hint for a reading/writing item.
 */
export function isAuthenticListeningQuestion(
  question: Pick<QuizQuestion, 'kind' | 'skill' | 'hskSection' | 'hskPart' | 'audioText'>
): boolean {
  if (!question.audioText || !question.audioText.trim()) return false;
  if (NON_AUDIO_KINDS_IN_EXAM.has(question.kind)) return false;

  const skillLower = (question.skill ?? '').toLowerCase();
  const partLower = (question.hskPart ?? '').toLowerCase();

  // Explicit reading/writing sections never permit audio in timed Exam Mode.
  if (question.hskSection === 'reading' || question.hskSection === 'writing') {
    return false;
  }

  // If explicitly placed in the listening section, confirm it is not a disguised reading skill.
  if (question.hskSection === 'listening') {
    const looksLikeListening = AUTHENTIC_LISTENING_SKILL_MARKERS.some(
      (m) => skillLower.includes(m) || partLower.includes(m)
    );
    if (looksLikeListening) return true;
  }

  // Otherwise check skill markers strictly.
  const hasListeningMarker = AUTHENTIC_LISTENING_SKILL_MARKERS.some((m) =>
    skillLower.includes(m)
  );
  if (!hasListeningMarker) return false;

  const hasNonListeningMarker = NON_LISTENING_ANSWER_BEARING_SKILLS.some((m) =>
    skillLower.includes(m)
  );
  return !hasNonListeningMarker;
}

/**
 * Determines whether audio playback is allowed for a question in the given mode.
 */
export function evaluateExamAudio(
  question: Pick<QuizQuestion, 'kind' | 'skill' | 'hskSection' | 'hskPart' | 'audioText'>,
  examMode: boolean
): ExamAudioDecision {
  if (!question.audioText || !question.audioText.trim()) {
    return { allowed: false, reason: 'No audio attached to this question.' };
  }
  if (!examMode) {
    return { allowed: true, reason: 'Audio is available in study and review modes.' };
  }
  if (isAuthenticListeningQuestion(question)) {
    return { allowed: true, reason: 'Authentic listening question.' };
  }
  return {
    allowed: false,
    reason: 'Audio is disabled for non-listening questions during timed Exam Mode to prevent leaking answers.',
  };
}

/**
 * Returns the full Exam Mode vs. Study Mode assistance policy for a question.
 */
export function getExamPolicy(
  question: Pick<QuizQuestion, 'kind' | 'skill' | 'hskSection' | 'hskPart' | 'audioText'>,
  examMode: boolean
): ExamPolicy {
  const audio = evaluateExamAudio(question, examMode);
  if (!examMode) {
    return {
      allowAudio: audio.allowed,
      audioReason: audio.reason,
      allowHint: true,
      allowOutline: true,
      allowDemoAnimate: true,
      allowReplayStrokes: true,
      allowAutoHintOnMistakes: true,
      allowRevealAnswer: true,
      allowCheckBeforeSubmit: true,
      preserveAttemptHistoryAcrossResets: false,
    };
  }
  return {
    allowAudio: audio.allowed,
    audioReason: audio.reason,
    allowHint: false,
    allowOutline: false,
    allowDemoAnimate: false,
    allowReplayStrokes: false,
    allowAutoHintOnMistakes: false,
    allowRevealAnswer: false,
    allowCheckBeforeSubmit: false,
    preserveAttemptHistoryAcrossResets: true,
  };
}

/**
 * Strips answer-bearing audioText from a question object when preparing a timed
 * Exam Mode view, without mutating the source question.
 */
export function shouldExposeAudioInExam(question: QuizQuestion): boolean {
  return evaluateExamAudio(question, true).allowed;
}

/**
 * True when a quiz should use HSK 300-point scaled scorecard labeling.
 * Books 1–4 mastery tests are NOT official HSK mocks.
 */
export function isHskMockQuiz(quiz: {
  kind: 'lesson' | 'review' | 'hsk-mock';
  bookNumber?: 1 | 2 | 3 | 4 | 5;
  hskLevelLabel?: string;
}): boolean {
  return quiz.kind === 'hsk-mock' && (quiz.bookNumber === undefined || quiz.bookNumber === 5);
}

/**
 * Audits a quiz question list for any audio leakage or section mismatch in Exam Mode.
 */
export function auditQuizExamAudioLeaks(questions: readonly QuizQuestion[]): Array<{
  questionId: string;
  skill: string;
  hskSection?: HskSection;
  audioText: string;
}> {
  const leaks: Array<{
    questionId: string;
    skill: string;
    hskSection?: HskSection;
    audioText: string;
  }> = [];
  for (const q of questions) {
    if (!q.audioText) continue;
    const isReadingOrWriting =
      q.hskSection === 'reading' ||
      q.hskSection === 'writing' ||
      NON_AUDIO_KINDS_IN_EXAM.has(q.kind);
    if (isReadingOrWriting && isAuthenticListeningQuestion(q)) {
      leaks.push({
        questionId: q.id,
        skill: q.skill,
        hskSection: q.hskSection,
        audioText: q.audioText,
      });
    }
  }
  return leaks;
}
