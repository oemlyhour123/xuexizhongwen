import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('Redesign 1: account prompt dismissal never resets local data', () => {
  const app = read('src/App.tsx');
  const confirm = read('src/components/ConfirmAction.tsx');

  // ConfirmAction keeps generic dismissal (onDismiss) separate from alternate action (onAlternateAction).
  assert.ok(
    confirm.includes('onAlternateAction?: () => void') &&
      confirm.includes('onDismiss?: () => void') &&
      confirm.includes('const handleDismiss = onDismiss ?? onCancel ?? (() => {});'),
    'ConfirmAction must separate onDismiss from onAlternateAction'
  );
  assert.ok(
    confirm.includes('onClose={canDismiss ? handleDismiss : () => {}}'),
    'ConfirmAction backdrop/Escape/close must call handleDismiss, never onAlternateAction'
  );

  // App's primary account adoption dialog is non-dismissible via backdrop/Escape,
  // routes sign-out/keep-local to onDismiss, and requires a second destructive confirmation
  // before calling resetLocalLearnerDataForAccountSwitch.
  const adoptIdx = app.indexOf('Merge guest study progress into your account?');
  assert.ok(adoptIdx !== -1, 'App must render the guest-data adoption ConfirmAction');
  const adoptBlock = app.slice(Math.max(0, adoptIdx - 250), adoptIdx + 1200);
  assert.ok(adoptBlock.includes('dismissible={false}'), 'account adoption prompt must set dismissible={false}');
  assert.ok(
    adoptBlock.includes('onAlternateAction={() => setDiscardLocalConfirmOpen(true)}'),
    'discard alternate action must open secondary confirmation instead of resetting immediately'
  );
  assert.ok(
    adoptBlock.includes('onDismiss={handleCloudSignOut}'),
    'generic dismissal on account prompt must sign out and keep local data'
  );
  assert.ok(
    !adoptBlock.includes('resetLocalLearnerDataForAccountSwitch') &&
      !adoptBlock.includes('handleStartFreshFromCloud'),
    'account adoption prompt must not invoke reset directly'
  );
  assert.ok(
    app.includes('discardLocalConfirmOpen') &&
      app.includes('onConfirm={() => void handleStartFreshFromCloud()}') &&
      app.includes('onDismiss={() => setDiscardLocalConfirmOpen(false)}'),
    'secondary destructive dialog must guard handleStartFreshFromCloud and safely cancel'
  );
});

test('Redesign 2: single visible and accessible question navigator', () => {
  const quiz = read('src/pages/QuizPage.tsx');
  const map = read('src/components/ExamQuestionMap.tsx');

  assert.equal(
    (quiz.match(/<ExamQuestionMap\b/g) || []).length,
    1,
    'QuizPage must mount exactly one ExamQuestionMap component'
  );
  assert.ok(
    map.includes('data-question-map="true"'),
    'ExamQuestionMap must expose durable data-question-map hook'
  );
  assert.ok(
    map.includes('className="xl:hidden') && map.includes('hidden xl:block xl:sticky'),
    'ExamQuestionMap must expose only the compact trigger below xl and only the sticky rail at xl+'
  );
  assert.ok(
    map.includes("aria-current={item.index === currentIndex ? 'step' : undefined}") &&
      map.includes('aria-haspopup="dialog"') &&
      map.includes('aria-expanded={open}') &&
      map.includes('aria-label="Question navigator"'),
    'ExamQuestionMap must provide accessible dialog trigger and current-step labels'
  );
  assert.ok(
    map.includes('const isChecked = !examMode && Boolean(item.checked);') &&
      map.includes('{!examMode && ('),
    'ExamQuestionMap must hide correctness indicators during timed exam mode'
  );
});

test('Redesign 3: HSK versus Books 1-4 mastery labeling', () => {
  const quiz = read('src/pages/QuizPage.tsx');
  const scorecard = read('src/components/study/AssessmentScorecard.tsx');

  assert.ok(
    quiz.includes('isHskMockQuiz(activeQuiz)') &&
      quiz.includes('if (!activeQuiz || !isHskMockQuiz(activeQuiz)) return null;'),
    'QuizPage must only compute HSK 300-point breakdown when isHskMockQuiz() is true'
  );
  assert.ok(
    scorecard.includes("const isBooks1To4Mastery = quiz.kind === 'hsk-mock' && !isHskMock;") &&
      scorecard.includes('Book {quiz.bookNumber} Mastery Test'),
    'AssessmentScorecard must label Books 1-4 mastery tests distinctly from HSK mocks'
  );
  assert.ok(
    scorecard.includes('{isHskMock && hskBreakdown && (') &&
      scorecard.includes('HSK practice score') &&
      scorecard.includes('not an official'),
    'AssessmentScorecard must gate the 300-point scorecard strictly behind isHskMock && hskBreakdown with honest formative label'
  );
});

test('Redesign 4: dynamic dock and banner separation without double-stacking', () => {
  const css = read('src/index.css');
  const actionDock = read('src/components/ui/ActionDock.tsx');
  const audioController = read('src/components/study/AudioController.tsx');
  const banner = read('src/components/PwaUpdateBanner.tsx');
  const layout = read('src/components/Layout.tsx');

  for (const token of ['--study-dock-h', '--floating-accessory-h', '--dock-gap', '--bottom-clearance']) {
    assert.ok(css.includes(`${token}:`), `index.css must declare ${token}`);
  }
  assert.ok(
    actionDock.includes("setProperty('--study-dock-h'") &&
      actionDock.includes('ResizeObserver') &&
      actionDock.includes("removeProperty('--study-dock-h')"),
    'ActionDock must measure and clean up --study-dock-h via ResizeObserver'
  );
  assert.ok(
    audioController.includes("setProperty('--floating-accessory-h'") &&
      audioController.includes('ResizeObserver') &&
      audioController.includes("setProperty('--floating-accessory-h', '0px')"),
    'AudioController must measure and reset --floating-accessory-h via ResizeObserver'
  );
  assert.ok(
    banner.includes('max(var(--floating-accessory-h,0px),5.25rem)') &&
      !banner.includes('max(var(--study-dock-h,0px),5.25rem)+var(--floating-accessory-h,0px)'),
    'PwaUpdateBanner must not double-stack 5.25rem on top of an already-measured --floating-accessory-h'
  );
  assert.ok(
    layout.includes(
      'bottom-[calc(var(--bottom-clearance)+var(--study-dock-h,0px)+var(--floating-accessory-h,0px)+var(--dock-gap))]'
    ),
    'Layout audio error notice must clear both measured study dock and floating accessory'
  );
});

test('Redesign 5: immersive mode resets sidebar offsets and chrome', () => {
  const css = read('src/index.css');
  const layout = read('src/components/Layout.tsx');

  const immersiveRule = css.match(/:root\[data-immersive="true"\]\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(
    immersiveRule.includes('--sidebar-w: 0px;') &&
      immersiveRule.includes('--main-left-offset: var(--safe-left);') &&
      immersiveRule.includes('--bottom-clearance: var(--safe-bottom);'),
    ':root[data-immersive="true"] must zero sidebar width and reset left/bottom offsets'
  );
  assert.ok(
    css.indexOf(':root[data-immersive="true"]') >
      css.indexOf(':root[data-sidebar-collapsed="true"]'),
    'immersive root override must come after collapsed-sidebar desktop rule to win cascade'
  );
  assert.ok(
    layout.includes('root.dataset.immersive') &&
      layout.includes('if (sidebarCollapsed && !immersiveMode)') &&
      layout.includes('{!immersiveMode && (\n        <StudioSidebar') &&
      layout.includes("immersiveMode\n            ? 'pt-[var(--safe-top)] pl-[var(--safe-left)]'"),
    'Layout must publish data-immersive, remove sidebar, and reset main safe-area padding in immersive mode'
  );
});

test('Redesign 6: Reader options panel restores focus to Aa trigger on close', () => {
  const reader = read('src/pages/ReaderPage.tsx');
  const panel = read('src/components/ReaderOptionsPanel.tsx');
  const toolbar = read('src/components/study/ReaderToolbar.tsx');

  assert.ok(
    toolbar.includes('ref={aaTriggerRef}') &&
      toolbar.includes('aria-expanded={aaOpen}') &&
      toolbar.includes('aria-haspopup="dialog"'),
    'ReaderToolbar Aa button must forward aaTriggerRef and expose dialog ARIA state'
  );
  assert.ok(
    reader.includes('restoreFocusRef={aaTriggerRef}'),
    'ReaderPage must pass aaTriggerRef as restoreFocusRef to ReaderOptionsPanel'
  );
  assert.ok(
    panel.includes('const returnTarget = restoreFocusRef?.current ?? previousFocusRef.current;') &&
      panel.includes('returnTarget.focus({ preventScroll: true })') &&
      panel.includes("e.key === 'Escape'"),
    'ReaderOptionsPanel must restore focus on close/Escape on desktop'
  );
  assert.ok(
    panel.includes('<Sheet'),
    'ReaderOptionsPanel must delegate to Sheet on mobile/compact heights for shared focus restoration'
  );
});

test('Redesign 7: hidden study hints remain inaccessible during timed assessments', () => {
  const quiz = read('src/pages/QuizPage.tsx');
  const stroke = read('src/components/StrokeQuizCanvas.tsx');

  assert.ok(
    quiz.includes('const hintVisible = questionPolicy.allowHint && Boolean(hintOpen[question.id]);') &&
      quiz.includes('const showHintButton = questionPolicy.allowHint && Boolean(question.hint) && !isChecked;') &&
      quiz.includes('{question.audioText && questionPolicy.allowAudio && ('),
    'QuizPage must gate hints and audio strictly through getExamPolicy()'
  );
  assert.ok(
    (quiz.match(/examMode=\{examMode\}/g) || []).length >= 2,
    'QuizPage must pass examMode to every StrokeQuizCanvas'
  );
  assert.ok(
    stroke.includes('const effectiveOutlineDefault = examMode ? false : mode === \'guided\';') &&
      stroke.includes('showOutline: examMode ? false : outlineRef.current') &&
      stroke.includes('showHintAfterMisses: examMode ? false : mode === \'guided\' ? 1 : 3') &&
      stroke.includes('if (disabled || examMode || chars.length === 0) return;'),
    'StrokeQuizCanvas must disable outlines, auto-hints, and interactive hint/animate actions in exam mode'
  );
});

test('Redesign 8: virtual keyboard keeps active fields and primary actions clear', () => {
  const css = read('src/index.css');
  const layout = read('src/components/Layout.tsx');
  const actionDock = read('src/components/ui/ActionDock.tsx');
  const ratingDock = read('src/components/study/RatingDock.tsx');
  const mobileTabBar = read('src/components/shell/MobileTabBar.tsx');
  const audioController = read('src/components/study/AudioController.tsx');

  assert.ok(
    css.includes(':root[data-kb-open="true"] {\n  --bottom-clearance: var(--kb-inset);\n}'),
    ':root[data-kb-open="true"] must bind --bottom-clearance to --kb-inset'
  );
  assert.ok(
    layout.includes('kb-open:pb-[calc(var(--kb-inset)+1.5rem)]'),
    'Layout main workspace must add keyboard inset bottom padding when keyboard opens'
  );
  assert.ok(
    actionDock.includes('bottom-[calc(var(--bottom-clearance)+var(--dock-gap))]') &&
      ratingDock.includes('<ActionDock'),
    'ActionDock and RatingDock must float above --bottom-clearance (and therefore above the keyboard)'
  );
  assert.ok(
    mobileTabBar.includes('kb-open:hidden') && audioController.includes('kb-open:hidden'),
    'MobileTabBar and AudioController must hide while software keyboard is open'
  );
});

test('Redesign 9: ReviewPage guarantees at most one active interactive writing canvas', () => {
  const review = read('src/pages/ReviewPage.tsx');

  assert.ok(
    review.includes('const showSideStrokePad ='),
    'ReviewPage must compute single showSideStrokePad flag'
  );
  assert.ok(
    review.includes('!showSideStrokePad') && review.includes('showSideStrokePad ? ('),
    'Inline StrokeQuizCanvas slots must be mutually exclusive with showSideStrokePad'
  );
  assert.ok(
    review.includes('{sidePadIsRecall ? (') &&
      review.includes(') : canShowGuidedSideCanvas ? ('),
    'Side Stroke Pad must render either recall or guided canvas, never both'
  );
  assert.ok(
    review.includes('const canShowGuidedSideCanvas ='),
    'ReviewPage must gate guided side canvas explicitly'
  );
});

test('Redesign 10: semantic tone colors stay consistent across light and dark themes', () => {
  const css = read('src/index.css');
  const toneText = read('src/components/ToneText.tsx');

  const darkStart = css.indexOf('.dark {');
  assert.ok(darkStart !== -1, 'index.css must define .dark theme block');
  const lightCss = css.slice(0, darkStart);
  const darkCss = css.slice(darkStart);

  for (const n of [1, 2, 3, 4, 5]) {
    assert.ok(lightCss.includes(`--tone-${n}:`), `light theme must define --tone-${n}`);
    assert.ok(darkCss.includes(`--tone-${n}:`), `dark theme must define --tone-${n}`);
    assert.ok(
      css.includes(`.tone-${n} { color: var(--tone-${n}); }`),
      `index.css must map .tone-${n} to var(--tone-${n})`
    );
  }
  assert.ok(
    toneText.includes('return `tone-${tone}`;') &&
      toneText.includes('export function ToneColoredWord') &&
      toneText.includes('export function ToneColoredPinyin'),
    'ToneText must route both Hanzi and Pinyin through semantic .tone-N classes'
  );
});
