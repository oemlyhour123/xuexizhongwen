import HanziWriter, { type HanziWriterOptions } from 'hanzi-writer';

/**
 * Reusable HanziWriter lifecycle adapter.
 *
 * Avoids unbounded document-level listener leaks across long 100-character
 * sessions by reusing a single HanziWriter instance per mounted container via
 * `setCharacter()` / `updateColor()` / `updateDimensions()` when possible,
 * routing charDataLoader callbacks through mutable refs so reused instances
 * never fire stale closures, and cancelling active quizzes cleanly.
 */

export interface HanziWriterHost {
  ensure(
    char: string,
    options: Partial<HanziWriterOptions> & { width: number; height: number }
  ): HanziWriter;
  getWriter(): HanziWriter | null;
  getCurrentChar(): string | null;
  cancel(): void;
  dispose(): void;
}

export function createHanziWriterHost(container: HTMLElement): HanziWriterHost {
  let writer: HanziWriter | null = null;
  let currentChar: string | null = null;
  let lastWidth = 0;
  let lastHeight = 0;
  let lastPadding: number | undefined;
  let activeLoader: HanziWriterOptions['charDataLoader'] | undefined;

  const dispose = () => {
    activeLoader = undefined;
    if (writer) {
      try {
        writer.cancelQuiz();
      } catch {
        // ignore cancellation errors during teardown
      }
      writer = null;
    }
    currentChar = null;
    container.innerHTML = '';
  };

  const cancel = () => {
    if (!writer) return;
    try {
      writer.cancelQuiz();
    } catch {
      // ignore cancellation errors
    }
  };

  const ensure = (
    char: string,
    options: Partial<HanziWriterOptions> & { width: number; height: number }
  ): HanziWriter => {
    activeLoader = options.charDataLoader;

    if (writer) {
      try {
        writer.cancelQuiz();
      } catch {
        // ignore
      }
      const needsDimensions =
        Math.abs(options.width - lastWidth) >= 2 ||
        Math.abs(options.height - lastHeight) >= 2 ||
        options.padding !== lastPadding;

      if (needsDimensions) {
        writer.updateDimensions({
          width: options.width,
          height: options.height,
          padding: options.padding,
        });
        lastWidth = options.width;
        lastHeight = options.height;
        lastPadding = options.padding;
      }

      if (options.strokeColor) {
        void writer.updateColor('strokeColor', options.strokeColor, { duration: 0 });
      }
      if (options.outlineColor) {
        void writer.updateColor('outlineColor', options.outlineColor, { duration: 0 });
      }
      if (options.radicalColor) {
        void writer.updateColor('radicalColor', options.radicalColor, { duration: 0 });
      }
      if (options.drawingColor) {
        void writer.updateColor('drawingColor', options.drawingColor, { duration: 0 });
      }
      if (options.highlightColor) {
        void writer.updateColor('highlightColor', options.highlightColor, { duration: 0 });
      }

      if (options.showOutline === true) void writer.showOutline({ duration: 0 });
      else if (options.showOutline === false) void writer.hideOutline({ duration: 0 });

      if (options.showCharacter === true) void writer.showCharacter({ duration: 0 });
      else if (options.showCharacter === false) void writer.hideCharacter({ duration: 0 });

      if (currentChar !== char && typeof writer.setCharacter === 'function') {
        void writer.setCharacter(char);
        currentChar = char;
      }
      return writer;
    }

    container.innerHTML = '';
    const wrappedOptions: Partial<HanziWriterOptions> & { width: number; height: number } = {
      ...options,
      charDataLoader: activeLoader
        ? (ch, onLoad, onError) => {
            if (activeLoader) {
              return activeLoader(ch, onLoad, onError);
            }
            onError(new Error('Writer disposed before character data loaded.'));
            return undefined;
          }
        : undefined,
    };
    const next = HanziWriter.create(container, char, wrappedOptions);
    writer = next;
    currentChar = char;
    lastWidth = options.width;
    lastHeight = options.height;
    lastPadding = options.padding;
    return next;
  };

  return {
    ensure,
    getWriter: () => writer,
    getCurrentChar: () => currentChar,
    cancel,
    dispose,
  };
}
