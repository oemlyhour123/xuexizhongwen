/**
 * Pure, Node-safe helpers for the Guided Hanzi session (Stage A).
 * Zero window/document dependencies so the same rules run in the browser
 * and in Node unit tests.
 */
import type { HanziItem } from '../types/curriculum.ts';
import { promoteCardToKnownPreservingSchedule, type HanziDrillProgress, type ReviewLogEntry, type StudyRecord } from './fsrs.ts';
import { getHanziLexemeId, resolveCharacterLexemeId } from '../data/curriculum.ts';

/* -------------------------------------------------------------------------- */
/* 1. HanziWriter coordinate transform & directional stroke guide builder     */
/* -------------------------------------------------------------------------- */

export interface StrokeGuideGeometry {
  strokeIndex: number;
  totalStrokes: number;
  pathD: string;
  startX: number;
  startY: number;
  startAngleDeg: number;
  endX: number;
  endY: number;
  endAngleDeg: number;
}

/**
 * Exact HanziWriter Positioner transform.
 * CHARACTER_BOUNDS: x in [0, 1024], y in [-124, 900].
 */
export function mapMedianPointToCanvas(
  mx: number,
  my: number,
  size: number,
  padding: number
): { x: number; y: number } {
  const effective = Math.max(1, size - 2 * padding);
  const scale = effective / 1024;
  return { x: padding + mx * scale, y: padding + (900 - my) * scale };
}

function isFinitePoint(pt: unknown): pt is ReadonlyArray<number> {
  return (
    Array.isArray(pt) &&
    pt.length >= 2 &&
    typeof pt[0] === 'number' &&
    typeof pt[1] === 'number' &&
    Number.isFinite(pt[0]) &&
    Number.isFinite(pt[1])
  );
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

const GUIDE_ANGLE_PROBE_PX = 6;

export function buildStrokeGuideOverlay(
  medians: ReadonlyArray<ReadonlyArray<ReadonlyArray<number>>> | null | undefined,
  strokeIndex: number,
  size: number,
  padding = 16
): StrokeGuideGeometry | null {
  if (!Array.isArray(medians) || medians.length === 0) return null;
  if (!Number.isFinite(size) || size <= 0) return null;
  if (!Number.isInteger(strokeIndex) || strokeIndex < 0 || strokeIndex >= medians.length) {
    return null;
  }

  const rawStroke = medians[strokeIndex];
  if (!Array.isArray(rawStroke)) return null;

  const points: Array<{ x: number; y: number }> = [];
  for (const pt of rawStroke) {
    if (!isFinitePoint(pt)) continue;
    const mapped = mapMedianPointToCanvas(pt[0], pt[1], size, padding);
    if (Number.isFinite(mapped.x) && Number.isFinite(mapped.y)) {
      points.push(mapped);
    }
  }
  if (points.length < 2) return null;

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${round1(p.x)} ${round1(p.y)}`)
    .join(' ');

  const p0 = points[0];
  const pEnd = points[points.length - 1];

  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);

  // Start angle: first subsequent point at least 6px away, fallback to p1.
  let startTarget = points[1];
  for (let i = 1; i < points.length; i += 1) {
    if (dist(p0, points[i]) >= GUIDE_ANGLE_PROBE_PX) {
      startTarget = points[i];
      break;
    }
  }
  const startAngleDeg =
    Math.atan2(startTarget.y - p0.y, startTarget.x - p0.x) * (180 / Math.PI);

  // End angle: nearest earlier point at least 6px away, fallback to previous point.
  let endSource = points[points.length - 2];
  for (let i = points.length - 2; i >= 0; i -= 1) {
    if (dist(points[i], pEnd) >= GUIDE_ANGLE_PROBE_PX) {
      endSource = points[i];
      break;
    }
  }
  const endAngleDeg =
    Math.atan2(pEnd.y - endSource.y, pEnd.x - endSource.x) * (180 / Math.PI);

  return {
    strokeIndex,
    totalStrokes: medians.length,
    pathD,
    startX: round1(p0.x),
    startY: round1(p0.y),
    startAngleDeg: round1(startAngleDeg),
    endX: round1(pEnd.x),
    endY: round1(pEnd.y),
    endAngleDeg: round1(endAngleDeg),
  };
}

/* -------------------------------------------------------------------------- */
/* 2. Component display normalizer & spatial structure classifier             */
/* -------------------------------------------------------------------------- */

export type HanziStructureLayout = 'left-right' | 'top-bottom' | 'surround';

const COMPONENT_GLYPH_OVERRIDES: Record<string, string> = {
  '丶/捺': '丶',
  '𠃓 (昜)': '𠃓',
  '毛/主': '毛',
  '卧/品': '品',
  '占/日': '占',
};

export function formatComponentGlyph(part: string): string {
  const trimmed = (part ?? '').trim();
  if (!trimmed) return trimmed;
  if (Object.prototype.hasOwnProperty.call(COMPONENT_GLYPH_OVERRIDES, trimmed)) {
    return COMPONENT_GLYPH_OVERRIDES[trimmed];
  }
  let cleaned = trimmed.replace(/\s*[（(][^（）()]*[）)]\s*$/, '').trim();
  if (cleaned.includes('/')) {
    cleaned = cleaned.split('/')[0].trim();
  }
  return cleaned || trimmed;
}

const SURROUND_CHAR_OVERRIDES = new Set<string>([
  '超','席','座','店','度','床','应','底','庭','康','病','痛','瘦','国','园','图','团','圆','围','困','固','因','回','远','近','进','这','还','送','选','通','连','运','道','过','迎','边','达','迁','追','退','逃','迷','造','遇','遍','避','起','越','赶','趣','趁','门','问','间','闻','闯','闭','闲','闪','闹','阅','房','扇','扁','尾','居','屋','展','层','属','尺','包','句','匀','勺','医','区','匹','巨','风','凤','同','周','网','冈','司','习','可','气','氧','氢','建','延','题','或','式','载','戴','威',
]);

const TOP_BOTTOM_CHAR_OVERRIDES = new Set<string>([
  '市','各','穿','节','客','家','室','贵','买','卖','装','算','笑','笔','等','答','菜','茶','草','花','药','苦','蓝','落','营','雪','雷','雾','霜','零','空','突','究','热','照','点','然','思','急','忘','总','感','想','意','恶','您','桌','商','旁','表','星','早','春','景','最','暑','普','晨','背','肯','胃','育','青','全','合','拿','命','伞','爷','爸','华','李','杏','条','架','染','柔','案','梨','楚','常','带','帮','帝',
]);

const LEFT_RIGHT_CHAR_OVERRIDES = new Set<string>(['静', '挺']);

const SURROUND_RADICALS = new Set<string>([
  '囗', '辶', '走', '广', '厂', '疒', '尸', '户', '门', '匚', '勹', '弋', '气', '廴', '风', '同', '司', '习', '几', '冂', '凵',
]);

const LEFT_RIGHT_RADICALS = new Set<string>([
  '氵','讠','亻','扌','木','纟','钅','忄','阝','犭','饣','禾','口','目','月','女','火','虫','石','贝','车','马','鸟','页','刂','欠','攵','见','斤','彡','戈','彳','巾','王','米','舟','身','耳','舌','足','⻊','示','礻','衣','衤','弓','子','卩','力','又','寸','隹','艮','白','牛','牜','片','牙','革','韦','食','骨','鱼',
]);

const TOP_BOTTOM_RADICALS = new Set<string>([
  '艹', '宀', '⺮', '竹', '雨', '穴', '亠', '冖', '八', '立', '音', '山', '大', '夕', '爪', '爫', '四', '罒', '耂', '父', '文', '方', '人', '入', '十', '士', '土', '云', '田', '白', '日', '止', '小', '少', '业', '亠+八', '立+冖', '占/日', '毛/主',
]);

export function inferHanziLayout(item: HanziItem): HanziStructureLayout {
  if (SURROUND_CHAR_OVERRIDES.has(item.char)) return 'surround';
  if (TOP_BOTTOM_CHAR_OVERRIDES.has(item.char)) return 'top-bottom';
  if (LEFT_RIGHT_CHAR_OVERRIDES.has(item.char)) return 'left-right';

  const first = item.components[0];
  const firstRaw = first?.part?.trim() ?? '';
  const firstGlyph = first ? formatComponentGlyph(first.part) : '';
  const joinedPair = item.components
    .slice(0, 2)
    .map((c) => c.part.trim())
    .join('+');
  const radical = item.radical?.trim() ?? '';

  const candidates = [radical, firstRaw, firstGlyph, joinedPair];

  if (candidates.some((c) => c && SURROUND_RADICALS.has(c))) return 'surround';
  if (candidates.some((c) => c && LEFT_RIGHT_RADICALS.has(c))) return 'left-right';
  if (candidates.some((c) => c && TOP_BOTTOM_RADICALS.has(c))) return 'top-bottom';
  return 'left-right';
}

/* -------------------------------------------------------------------------- */
/* 3. Contextual Component-Builder Puzzle Generator                           */
/* -------------------------------------------------------------------------- */

export interface ComponentChoiceTile {
  id: string;
  glyph: string;
  rawPart: string;
  role: 'semantic' | 'phonetic' | 'structural';
  hint: string;
  isTarget: boolean;
  targetSlotIndex?: number;
}

export interface ComponentPuzzle {
  char: string;
  pinyin: string;
  tone: HanziItem['tone'];
  gloss: string;
  layout: HanziStructureLayout;
  contextWord: string;
  contextMasked: string; // e.g. "＿市" when contextWord is "超市"
  contextGloss: string;
  contextPinyin: string;
  slots: ComponentChoiceTile[];
  choices: ComponentChoiceTile[]; // deterministically shuffled unique-glyph tiles
  etymologyNote: string;
}

/** FNV-1a style string hash → unsigned 32-bit integer. */
function hashString(input: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministic PRNG (mulberry32) seeded by a string hash. */
function seededRandom(seed: string): () => number {
  let state = hashString(seed) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle<T>(list: ReadonlyArray<T>, seed: string): T[] {
  const out = [...list];
  const rand = seededRandom(seed);
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function pickContextCompound(item: HanziItem) {
  return (
    item.compounds.find((c) => c.word.includes(item.char) && c.word.length >= 2) ??
    item.compounds[0]
  );
}

export function buildComponentPuzzle(
  item: HanziItem,
  pool: ReadonlyArray<HanziItem>
): ComponentPuzzle | null {
  if (!item.components || item.components.length < 2) return null;

  const contextCompound = pickContextCompound(item);
  const contextWord = contextCompound?.word ?? item.char;
  const contextMasked = contextWord.includes(item.char)
    ? contextWord.split(item.char).join('＿')
    : '＿';
  const contextGloss = contextCompound?.gloss ?? item.gloss;
  const contextPinyin = contextCompound?.pinyin ?? item.pinyin;

  const makeTarget = (idx: number): ComponentChoiceTile => {
    const comp = item.components[idx];
    const glyph = formatComponentGlyph(comp.part);
    return {
      id: `target-${idx}-${glyph}`,
      glyph,
      rawPart: comp.part,
      role: comp.role,
      hint: comp.hint,
      isTarget: true,
      targetSlotIndex: idx,
    };
  };

  // Support multi-part decompositions (2, 3, or more authored components such as 茶 and 害).
  const slots: ComponentChoiceTile[] = item.components.map((_, idx) => makeTarget(idx));
  const targetGlyphs = new Set<string>(slots.map((s) => s.glyph));

  // Collect distractor component candidates from the pool, deduped by normalized glyph.
  const seen = new Set<string>(targetGlyphs);
  const candidates: ComponentChoiceTile[] = [];
  for (const poolItem of pool) {
    if (!poolItem || poolItem.char === item.char) continue;
    for (const comp of poolItem.components ?? []) {
      const glyph = formatComponentGlyph(comp.part);
      if (!glyph || seen.has(glyph)) continue;
      seen.add(glyph);
      candidates.push({
        id: `distractor-${poolItem.char}-${glyph}`,
        glyph,
        rawPart: comp.part,
        role: comp.role,
        hint: comp.hint,
        isTarget: false,
      });
    }
  }

  const ranked = deterministicShuffle(
    candidates,
    `distractors:${item.char}`
  ).sort((a, b) => hashString(`${item.char}:${a.glyph}`) - hashString(`${item.char}:${b.glyph}`));
  const distractors = ranked.slice(0, 3);

  const choices = deterministicShuffle(
    [...slots, ...distractors],
    `choices:${item.char}`
  );

  return {
    char: item.char,
    pinyin: item.pinyin,
    tone: item.tone,
    gloss: item.gloss,
    layout: inferHanziLayout(item),
    contextWord,
    contextMasked,
    contextGloss,
    contextPinyin,
    slots,
    choices,
    etymologyNote: item.etymologyNote,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. Per-Character Writing/Reading Mastery Meter                             */
/* -------------------------------------------------------------------------- */

export interface HanziMasteryState {
  progress: number; // 0..1
  tier: 'unstarted' | 'learning' | 'mastered';
  writeStabilityDays: number;
  readStabilityDays: number;
}

/* -------------------------------------------------------------------------- */
/* 3b. Durable Trace -> Ghost -> Recall drill logs                            */
/* -------------------------------------------------------------------------- */

export const HANZI_STAGE_PREFIX = 'hanzi-stage::';
export type HanziDrillStage = 'trace' | 'ghost' | 'recall';
export const HANZI_DRILL_STAGES: readonly HanziDrillStage[] = ['trace', 'ghost', 'recall'];

/** Deterministic reviewLogs key for one durable Hanzi Lab stage attempt. */
export function makeHanziStageLogKey(canonicalLexemeId: string, stage: HanziDrillStage): string {
  return `${HANZI_STAGE_PREFIX}${stage}::${canonicalLexemeId}`;
}

export function parseHanziStageLogKey(
  key: string | null | undefined
): { lexemeId: string; stage: HanziDrillStage } | null {
  if (typeof key !== 'string' || !key.startsWith(HANZI_STAGE_PREFIX)) return null;
  const rest = key.slice(HANZI_STAGE_PREFIX.length);
  const sep = rest.indexOf('::');
  if (sep <= 0) return null;
  const stage = rest.slice(0, sep);
  const lexemeId = rest.slice(sep + 2);
  if ((stage !== 'trace' && stage !== 'ghost' && stage !== 'recall') || !lexemeId) return null;
  return { lexemeId, stage };
}

/** True when a review log row (or its lexemeId key) is a Hanzi Lab stage marker. */
export function isHanziStageLog(
  logOrKey: string | { lexemeId?: string } | null | undefined
): boolean {
  const key = typeof logOrKey === 'string' ? logOrKey : logOrKey?.lexemeId;
  return typeof key === 'string' && parseHanziStageLogKey(key) !== null;
}

function validIso(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  return Number.isFinite(Date.parse(value)) ? value : undefined;
}

function earliestIso(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b) < Date.parse(a) ? b : a;
}

function normalizeCanonicalHanziLexemeId(id: string): string {
  if (!id) return id;
  if (id.startsWith('c-') || id.startsWith('p-')) return id;
  return resolveCharacterLexemeId(id) ?? id;
}

/**
 * Reconstructs durable Hanzi drill progress from the record's persisted `hanziDrill`
 * stamps plus append-only stage logs. Each stage keeps its earliest valid timestamp,
 * so replaying or re-syncing logs is idempotent across devices.
 */
export function deriveHanziDrillProgress(
  canonicalLexemeId: string,
  reviewLogs: ReadonlyArray<Pick<ReviewLogEntry, 'lexemeId' | 'timestamp'>> | null | undefined,
  record?: StudyRecord
): HanziDrillProgress {
  const canonical = normalizeCanonicalHanziLexemeId(canonicalLexemeId);
  let traceAt = validIso(record?.hanziDrill?.traceAt);
  let ghostAt = validIso(record?.hanziDrill?.ghostAt);
  let recallAt = validIso(record?.hanziDrill?.recallAt);
  let masteredAt = validIso(record?.hanziDrill?.masteredAt);

  for (const log of reviewLogs ?? []) {
    if (!log) continue;
    const parsed = parseHanziStageLogKey(log.lexemeId);
    if (!parsed || parsed.lexemeId !== canonical) continue;
    const ts = validIso(log.timestamp);
    if (!ts) continue;
    if (parsed.stage === 'trace') traceAt = earliestIso(traceAt, ts);
    else if (parsed.stage === 'ghost') ghostAt = earliestIso(ghostAt, ts);
    else recallAt = earliestIso(recallAt, ts);
  }

  if (!masteredAt && traceAt && ghostAt && recallAt) {
    masteredAt = new Date(
      Math.max(Date.parse(traceAt), Date.parse(ghostAt), Date.parse(recallAt))
    ).toISOString();
  }

  const clean: HanziDrillProgress = {};
  if (traceAt) clean.traceAt = traceAt;
  if (ghostAt) clean.ghostAt = ghostAt;
  if (recallAt) clean.recallAt = recallAt;
  if (masteredAt) clean.masteredAt = masteredAt;
  const knownPromotedAt = validIso(record?.hanziDrill?.knownPromotedAt);
  if (knownPromotedAt) clean.knownPromotedAt = knownPromotedAt;
  return clean;
}

/** Older records promoted on a recall that first completed all three stages. */
export function preserveLegacyHanziPromotion(record: StudyRecord): StudyRecord {
  const drill = record.hanziDrill;
  if (!drill || drill.knownPromotedAt || !drill.traceAt || !drill.ghostAt ||
      !drill.recallAt || !drill.masteredAt || !record.lastReviewedAt) return record;
  const mastered = Date.parse(drill.masteredAt);
  if (mastered !== Date.parse(drill.recallAt) ||
      !(Date.parse(drill.traceAt) <= mastered && Date.parse(drill.ghostAt) <= mastered &&
        Date.parse(record.lastReviewedAt) >= mastered)) return record;
  return { ...record, hanziDrill: { ...drill, knownPromotedAt: drill.masteredAt } };
}

export function shouldPromoteHanziDrill(progress: HanziDrillProgress): boolean {
  return Boolean(progress.traceAt && progress.ghostAt && progress.recallAt && !progress.knownPromotedAt);
}

export function promoteCompletedHanziDrill(
  record: StudyRecord,
  progress: HanziDrillProgress,
  now: Date
): StudyRecord {
  return {
    ...promoteCardToKnownPreservingSchedule(record, now),
    hanziDrill: { ...progress, knownPromotedAt: now.toISOString() },
    ...(record.quarantined ? { quarantined: true } : {}),
  };
}

const MASTERY_STABILITY_DAYS = 2;

export function isRecognitionMastered(record: StudyRecord | undefined): boolean {
  return Boolean(record && !record.quarantined && record.fsrsCard.stability >= MASTERY_STABILITY_DAYS);
}

export function isWritingMastered(
  record: StudyRecord | undefined,
  reviewLogs?: readonly ReviewLogEntry[]
): boolean {
  if (!record || record.quarantined) return false;
  const progress = reviewLogs ? deriveHanziDrillProgress(record.lexemeId, reviewLogs, record) : record.hanziDrill;
  return (record.writingFsrsCard?.stability ?? 0) >= MASTERY_STABILITY_DAYS ||
    Boolean(progress?.masteredAt || (progress?.traceAt && progress?.ghostAt && progress?.recallAt));
}

export function computeHanziMastery(
  record: StudyRecord | undefined,
  sessionStages?: { trace?: boolean; ghost?: boolean; recall?: boolean },
  drillProgress?: HanziDrillProgress
): HanziMasteryState {
  const writeStab = record?.writingFsrsCard?.stability ?? 0;
  const readStab = record?.fsrsCard?.stability ?? 0;

  const durable = drillProgress ?? record?.hanziDrill;
  const durableMastered = record
    ? isWritingMastered({ ...record, hanziDrill: durable })
    : Boolean(durable?.masteredAt);

  const writeProgress = durableMastered
    ? 1
    : writeStab > 0
      ? Math.min(0.92, 0.35 + (writeStab / MASTERY_STABILITY_DAYS) * 0.57)
      : 0;
  // Durable drill stamps take precedence over ephemeral session-only flags.
  const stageProgress = durableMastered
    ? 1
    : durable?.recallAt
      ? 0.9
      : durable?.ghostAt
        ? 0.65
        : durable?.traceAt
          ? 0.35
          : sessionStages?.recall
            ? 0.9
            : sessionStages?.ghost
              ? 0.65
              : sessionStages?.trace
                ? 0.35
                : 0;
  const readBonus = isRecognitionMastered(record) ? 0.25 : readStab > 0 ? 0.12 : 0;

  const progress = Math.min(1, Math.max(writeProgress, stageProgress, readBonus));
  const tier =
    durableMastered || (Boolean(sessionStages?.recall) && writeStab >= 1)
      ? 'mastered'
      : progress > 0
        ? 'learning'
        : 'unstarted';

  return {
    progress,
    tier,
    writeStabilityDays: writeStab,
    readStabilityDays: readStab,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. Micro-Spaced Guided Practice Queue                                      */
/* -------------------------------------------------------------------------- */

export type GuidedStepKind = 'build' | 'trace' | 'recall';

export interface GuidedPracticeStep {
  id: string;
  kind: GuidedStepKind;
  item: HanziItem;
  contextWord: string;
  contextGloss: string;
  contextPinyin: string;
  puzzle?: ComponentPuzzle;
}

export function buildGuidedPracticeQueue(
  lessonItems: ReadonlyArray<HanziItem>,
  recordMap: ReadonlyMap<string, StudyRecord>,
  options?: { focusChar?: string; maxChars?: number; distractorPool?: ReadonlyArray<HanziItem> }
): GuidedPracticeStep[] {
  // Deduplicate lesson items by char, preserving first occurrence order.
  const unique: HanziItem[] = [];
  const seenChars = new Set<string>();
  for (const item of lessonItems) {
    if (!item || seenChars.has(item.char)) continue;
    seenChars.add(item.char);
    unique.push(item);
  }
  if (unique.length === 0) return [];

  const maxChars = Math.max(1, Math.floor(options?.maxChars ?? 4));
  const masteryOf = (item: HanziItem): number =>
    computeHanziMastery(recordMap.get(getHanziLexemeId(item))).progress;

  const selected: HanziItem[] = [];
  const focusChar = options?.focusChar;
  const focusItem = focusChar ? unique.find((h) => h.char === focusChar) : undefined;

  if (focusItem) {
    selected.push(focusItem);
  }

  const remaining = unique
    .map((item, order) => ({ item, order, progress: masteryOf(item) }))
    .filter(({ item }) => !focusItem || item.char !== focusItem.char)
    .sort((a, b) => (a.progress !== b.progress ? a.progress - b.progress : a.order - b.order));

  for (const entry of remaining) {
    if (selected.length >= maxChars) break;
    selected.push(entry.item);
  }

  const pool = options?.distractorPool ?? lessonItems;
  const steps: GuidedPracticeStep[] = [];
  let stepIdx = 0;

  const contextFor = (item: HanziItem, puzzle: ComponentPuzzle | undefined) => {
    if (puzzle) {
      return {
        contextWord: puzzle.contextWord,
        contextGloss: puzzle.contextGloss,
        contextPinyin: puzzle.contextPinyin,
      };
    }
    const compound = pickContextCompound(item);
    return {
      contextWord: compound?.word ?? item.char,
      contextGloss: compound?.gloss ?? item.gloss,
      contextPinyin: compound?.pinyin ?? item.pinyin,
    };
  };

  // Pass 1 — Encoding & Scaffolding: build (when possible) followed immediately by trace.
  for (const item of selected) {
    const puzzle = buildComponentPuzzle(item, pool) ?? undefined;
    const ctx = contextFor(item, puzzle);
    if (puzzle) {
      steps.push({
        id: `build-${item.char}-${stepIdx++}`,
        kind: 'build',
        item,
        ...ctx,
        puzzle,
      });
    }
    steps.push({
      id: `trace-${item.char}-${stepIdx++}`,
      kind: 'trace',
      item,
      ...ctx,
    });
  }

  // Pass 2 — Delayed Active Retrieval: recall for each selected character.
  for (const item of selected) {
    const puzzle = buildComponentPuzzle(item, pool) ?? undefined;
    const ctx = contextFor(item, puzzle);
    steps.push({
      id: `recall-${item.char}-${stepIdx++}`,
      kind: 'recall',
      item,
      ...ctx,
      puzzle,
    });
  }

  return steps;
}
