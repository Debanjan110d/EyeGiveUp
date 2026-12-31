export type CommandIntent =
  | 'start_reading'
  | 'start_beginning'
  | 'pause'
  | 'stop'
  | 'resume'
  | 'repeat_sentence'
  | 'repeat_paragraph'
  | 'go_back_short'
  | 'go_back_seconds'
  | 'go_forward_seconds'
  | 'prev_sentence'
  | 'next_sentence'
  | 'prev_paragraph'
  | 'next_paragraph'
  | 'prev_page'
  | 'next_page'
  | 'goto_page'
  | 'speed_slower'
  | 'speed_faster'
  | 'speed_much_slower'
  | 'speed_much_faster'
  | 'speed_set'
  | 'speed_normal'
  | 'where_are_we'
  | 'where_stopped'
  | 'last_word'
  | 'bookmark_this'
  | 'save_position'
  | 'show_bookmarks'
  | 'skip_section'
  | 'read_heading'
  | 'skip_paragraph'
  | 'read_current_page'
  | 'start_selection'
  | 'unknown';

export interface ParsedCommand {
  intent: CommandIntent;
  rawTranscript: string;
  normalized: string;
  confidence: number;
  slots: {
    page?: number;
    seconds?: number;
    speed?: number;
  };
  needsClarification?: boolean;
  clarificationPrompt?: string;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

/** Parses spoken digits or English number words (e.g. "thirty five" -> 35, "one point five" -> 1.5). */
export function parseSpokenNumber(raw: string): number | null {
  const text = raw.toLowerCase().replace(/-/g, ' ').trim();
  if (!text) return null;

  // Handle "one point five", "two point twenty five"
  const pointMatch = text.match(/(\d+|\w+)\s+point\s+(\d+|\w+)/);
  if (pointMatch) {
    const whole = parseSpokenNumber(pointMatch[1]);
    const frac = parseSpokenNumber(pointMatch[2]);
    if (whole !== null && frac !== null) {
      return Number(`${whole}.${frac}`);
    }
  }

  // Handle "one and a half", "two and a half"
  if (text.includes('half')) {
    const halfMap: Record<string, number> = {
      one: 1.5,
      two: 2.5,
      'a': 0.5,
      zero: 0.5,
    };
    for (const [word, val] of Object.entries(halfMap)) {
      if (new RegExp(`\\b${word}\\b`).test(text)) return val;
    }
  }

  // Direct numeric literal
  const numMatch = text.match(/\b(\d+(?:\.\d+)?)\b/);
  if (numMatch) {
    return Number(numMatch[1]);
  }

  // Compound English words ("two hundred thirty five")
  const words = text.split(/\s+/);
  let total = 0;
  let current = 0;
  let foundAny = false;

  for (const w of words) {
    if (w in NUMBER_WORDS) {
      current += NUMBER_WORDS[w];
      foundAny = true;
    } else if (w === 'hundred' && foundAny) {
      current = (current || 1) * 100;
    } else if (w === 'thousand' && foundAny) {
      total += (current || 1) * 1000;
      current = 0;
    }
  }

  return foundAny ? total + current : null;
}

/** Bounded Levenshtein distance for noisy ASR command recovery (e.g. "paws" -> "pause"). */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function normalizeTranscript(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\[\]()]/g, ' ') // strip Whisper markers like [BLANK_AUDIO]
    .replace(/[^\w\s.]/g, ' ')
    .replace(/\b(please|hey|could you|can you|would you|just|ok|okay|um|uh|eyegiveup|eye give up|reader)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface AliasRule {
  intent: CommandIntent;
  patterns: RegExp[];
  phrases: string[];
  confidence: number;
}

const RULES: AliasRule[] = [
  // Urgent playback controls first
  {
    intent: 'stop',
    patterns: [/^(stop|halt|be quiet|quiet|shut up|cancel|stop reading|stop talking)$/],
    phrases: ['stop', 'stop reading', 'halt'],
    confidence: 0.98,
  },
  {
    intent: 'pause',
    patterns: [/^(pause|hold on|wait|freeze|paws|pause reading|take a break|one moment|hang on)$/],
    phrases: ['pause', 'hold on', 'wait'],
    confidence: 0.96,
  },
  {
    intent: 'resume',
    patterns: [
      /^(continue|resume|keep reading|carry on|go on|keep going|unpause|resoom|play|continue reading|resume reading)$/,
    ],
    phrases: ['continue', 'resume', 'keep reading', 'go on'],
    confidence: 0.95,
  },
  {
    intent: 'start_beginning',
    patterns: [
      /\b(start from (the )?beginning|from (the )?(top|start|beginning)|go to (the )?(start|beginning|first page)|read from start|restart document)\b/,
    ],
    phrases: ['start from beginning', 'from the top'],
    confidence: 0.94,
  },
  {
    intent: 'start_selection',
    patterns: [
      /\b(start from (the )?(selected|selection|highlighted)|read (from )?(selected|selection|highlighted)( text)?|start reading from this)\b/,
    ],
    phrases: ['start from selected text', 'read selection'],
    confidence: 0.93,
  },
  {
    intent: 'start_reading',
    patterns: [/^(start|start reading|begin|begin reading|read|read aloud|read to me|read it)$/],
    phrases: ['start reading', 'begin reading'],
    confidence: 0.94,
  },
  {
    intent: 'read_current_page',
    patterns: [/\b(read (the )?(current|this) page|start (this|current) page)\b/],
    phrases: ['read current page', 'read this page'],
    confidence: 0.92,
  },
  {
    intent: 'repeat_paragraph',
    patterns: [
      /\b(repeat (the |this )?paragraph|read (the |this )?paragraph again|say that paragraph again|reread (the )?paragraph)\b/,
    ],
    phrases: ['repeat paragraph', 'read this paragraph again'],
    confidence: 0.94,
  },
  {
    intent: 'repeat_sentence',
    patterns: [
      /\b(read (that|it|the last sentence|this sentence) again|repeat( that| that sentence| the last sentence| please)?|say that again|i didn t catch that|did not catch that|missed that|come again|what did you say|pardon)\b/,
    ],
    phrases: ['read that again', 'repeat sentence', 'say that again', 'did not catch that'],
    confidence: 0.92,
  },
  // Speed controls
  {
    intent: 'speed_much_slower',
    patterns: [/\b(much slower|way slower|lot slower|slow way down|super slow|very slow)\b/],
    phrases: ['much slower', 'way slower'],
    confidence: 0.94,
  },
  {
    intent: 'speed_much_faster',
    patterns: [/\b(much faster|way faster|lot faster|speed way up|super fast|very fast)\b/],
    phrases: ['much faster', 'way faster'],
    confidence: 0.94,
  },
  {
    intent: 'speed_normal',
    patterns: [/\b(normal speed|default speed|regular speed|reset speed|standard speed|one x|1x|1\.0x)\b/],
    phrases: ['normal speed', 'reset speed'],
    confidence: 0.93,
  },
  {
    intent: 'speed_slower',
    patterns: [/\b(read slower|slower|slow down|a little slower|bit slower|decrease speed|reduce speed|not so fast|too fast)\b/],
    phrases: ['read slower', 'slow down', 'a little slower'],
    confidence: 0.93,
  },
  {
    intent: 'speed_faster',
    patterns: [/\b(read faster|faster|speed up|a little faster|bit faster|increase speed|too slow|read quicker|quicker)\b/],
    phrases: ['read faster', 'speed up', 'a little faster'],
    confidence: 0.93,
  },
  // Structural navigation
  {
    intent: 'prev_sentence',
    patterns: [/\b(previous sentence|last sentence|sentence back|back one sentence|go back a sentence)\b/],
    phrases: ['previous sentence', 'last sentence'],
    confidence: 0.93,
  },
  {
    intent: 'next_sentence',
    patterns: [/\b(next sentence|skip sentence|skip this sentence|forward one sentence)\b/],
    phrases: ['next sentence', 'skip sentence'],
    confidence: 0.93,
  },
  {
    intent: 'prev_paragraph',
    patterns: [/\b(previous paragraph|last paragraph|read (the )?previous paragraph|paragraph back|back a paragraph|go back one paragraph)\b/],
    phrases: ['previous paragraph', 'read previous paragraph'],
    confidence: 0.94,
  },
  {
    intent: 'skip_paragraph',
    patterns: [/\b(skip (this |the )?paragraph)\b/],
    phrases: ['skip this paragraph', 'skip paragraph'],
    confidence: 0.93,
  },
  {
    intent: 'next_paragraph',
    patterns: [/\b(next paragraph|go to next paragraph|jump to next paragraph|paragraph forward)\b/],
    phrases: ['next paragraph'],
    confidence: 0.94,
  },
  {
    intent: 'prev_page',
    patterns: [/\b(previous page|last page|page back|go back a page|turn back)\b/],
    phrases: ['previous page', 'page back'],
    confidence: 0.94,
  },
  {
    intent: 'next_page',
    patterns: [/\b(next page|turn (the )?page|go to next page|skip (this )?page|forward a page)\b/],
    phrases: ['next page', 'turn the page'],
    confidence: 0.94,
  },
  {
    intent: 'skip_section',
    patterns: [/\b(skip (this |the )?section|next section|next heading|jump to next section)\b/],
    phrases: ['skip this section', 'next section'],
    confidence: 0.92,
  },
  {
    intent: 'read_heading',
    patterns: [/\b(read (the |current )?heading|what section is this|current heading|read title|what chapter)\b/],
    phrases: ['read heading', 'current heading'],
    confidence: 0.91,
  },
  // Short rewind without explicit seconds
  {
    intent: 'go_back_short',
    patterns: [
      /\b(go back a (little|bit)|move back a (little|bit)|back a (little|bit)|rewind( a little| a bit)?|go back|back up|repeat the previous part|previous part|read back)\b/,
    ],
    phrases: ['go back a little', 'move back a bit', 'rewind'],
    confidence: 0.9,
  },
  {
    intent: 'show_bookmarks',
    patterns: [/\b(show bookmarks|open bookmarks|list bookmarks|my bookmarks|view bookmarks)\b/],
    phrases: ['show bookmarks', 'open bookmarks'],
    confidence: 0.94,
  },
  {
    intent: 'bookmark_this',
    patterns: [/\b(bookmark this|add (a )?bookmark|create (a )?bookmark|save bookmark|mark this|bookmark here|bookmark page)\b/],
    phrases: ['bookmark this', 'add bookmark'],
    confidence: 0.94,
  },
  {
    intent: 'save_position',
    patterns: [/\b(save (my )?(current )?position|save progress|save place|remember (this |my )?(spot|position|place))\b/],
    phrases: ['save my position', 'save progress'],
    confidence: 0.94,
  },
  {
    intent: 'last_word',
    patterns: [/\b(what was the last word|last word|which word|repeat last word|what word)\b/],
    phrases: ['what was the last word', 'last word'],
    confidence: 0.95,
  },
  {
    intent: 'where_stopped',
    patterns: [/\b(where did i stop|where did you stop|where was i|last saved position|what was my last position)\b/],
    phrases: ['where did i stop', 'where did you stop'],
    confidence: 0.94,
  },
  {
    intent: 'where_are_we',
    patterns: [/\b(where are we|where am i|what page|which page|current position|current page|what paragraph)\b/],
    phrases: ['where are we', 'what page am i on'],
    confidence: 0.93,
  },
];

/**
 * Deterministic local voice command parser.
 * Zero LLM/cloud dependency — handles exact phrases, natural aliases, spoken numbers,
 * and fuzzy single-word typos.
 */
export function parseVoiceCommand(rawTranscript: string): ParsedCommand {
  const normalized = normalizeTranscript(rawTranscript);
  if (!normalized || normalized.length < 2) {
    return { intent: 'unknown', rawTranscript, normalized, confidence: 0, slots: {} };
  }

  // 1. Parameterized: "set speed to 1.5x" / "speed 1.25" / "read at 1.5 times" / "one point five x"
  const speedMatch = normalized.match(
    /\b(?:set\s+)?(?:reading\s+)?(?:speed|rate|pace)(?:\s+to|\s+at)?\s+(?:[\d.]+|zero|one|two|three|four|five|six|seven|eight|nine|twenty|fifty|seventy|half|point|and|a|\s)+(?:\s*(?:x|times))?|\bread\s+at\s+(?:[\d.]+|one|two|three|four|five|six|seven|eight|nine|twenty|fifty|seventy|point|half|and|a|\s)+\s*(?:x|times)\b/,
  );
  if (speedMatch) {
    const val = parseSpokenNumber(
      speedMatch[0].replace(/\b(set|reading|speed|rate|pace|to|at|read|times|x)\b/g, ' '),
    );
    if (val !== null) {
      if (val >= 0.4 && val <= 3.5) {
        const clamped = Math.max(0.5, Math.min(3.0, Math.round(val * 100) / 100));
        return { intent: 'speed_set', rawTranscript, normalized, confidence: 0.96, slots: { speed: clamped } };
      }
      return {
        intent: 'unknown',
        rawTranscript,
        normalized,
        confidence: 0.4,
        slots: { speed: val },
        needsClarification: true,
        clarificationPrompt: `Speed must be between 0.5 and 3.0 times. Did you mean 1.5 times?`,
      };
    }
  }

  // Also accept direct "1.5x" or "2 times"
  const bareSpeed = normalized.match(/^([\d.]+)\s*(?:x|times)$/);
  if (bareSpeed) {
    const val = Number(bareSpeed[1]);
    if (val >= 0.5 && val <= 3.0) {
      return { intent: 'speed_set', rawTranscript, normalized, confidence: 0.92, slots: { speed: val } };
    }
  }

  // 2. Parameterized: "go to page 35" / "move to page thirty five" / "jump to page 12"
  const pageMatch = normalized.match(/\b(?:go|move|jump|skip|turn|flip)?\s*(?:to\s+)?page\s+([a-z0-9\s-]+)$/);
  if (pageMatch && !/\b(next|previous|last|this|current)\b/.test(normalized)) {
    const pageNum = parseSpokenNumber(pageMatch[1]);
    if (pageNum !== null && Number.isFinite(pageNum) && pageNum >= 1) {
      return {
        intent: 'goto_page',
        rawTranscript,
        normalized,
        confidence: 0.96,
        slots: { page: Math.round(pageNum) },
      };
    }
    return {
      intent: 'unknown',
      rawTranscript,
      normalized,
      confidence: 0.35,
      slots: {},
      needsClarification: true,
      clarificationPrompt: 'Which page number would you like to go to?',
    };
  }

  // 3. Parameterized: "go back 30 seconds" / "rewind ten seconds" / "forward 15 seconds"
  const timeBackMatch = normalized.match(
    /\b(?:go\s+back|move\s+back|back|rewind|skip\s+back)\s+(?:by\s+)?([a-z0-9\s-]+?)\s*(?:sec|secs|second|seconds)\b/,
  );
  if (timeBackMatch) {
    const seconds = parseSpokenNumber(timeBackMatch[1]);
    if (seconds !== null && seconds > 0) {
      return {
        intent: 'go_back_seconds',
        rawTranscript,
        normalized,
        confidence: 0.96,
        slots: { seconds: Math.min(600, Math.round(seconds)) },
      };
    }
  }

  const timeFwdMatch = normalized.match(
    /\b(?:go\s+forward|move\s+forward|forward|skip\s+ahead|skip\s+forward|ahead|jump\s+forward)\s+(?:by\s+)?([a-z0-9\s-]+?)\s*(?:sec|secs|second|seconds)\b/,
  );
  if (timeFwdMatch) {
    const seconds = parseSpokenNumber(timeFwdMatch[1]);
    if (seconds !== null && seconds > 0) {
      return {
        intent: 'go_forward_seconds',
        rawTranscript,
        normalized,
        confidence: 0.96,
        slots: { seconds: Math.min(600, Math.round(seconds)) },
      };
    }
  }

  // 4. Deterministic regex aliases (specific rules before broad ones)
  for (const rule of RULES) {
    for (const pat of rule.patterns) {
      if (pat.test(normalized)) {
        return { intent: rule.intent, rawTranscript, normalized, confidence: rule.confidence, slots: {} };
      }
    }
  }

  // 5. Fuzzy matching for short utterances (≤ 4 words) to tolerate minor ASR errors
  const wordCount = normalized.split(' ').length;
  if (wordCount <= 4) {
    let bestIntent: CommandIntent = 'unknown';
    let bestRatio = 0;

    for (const rule of RULES) {
      for (const phrase of rule.phrases) {
        const dist = levenshtein(normalized, phrase);
        const maxLen = Math.max(normalized.length, phrase.length);
        const ratio = maxLen > 0 ? 1 - dist / maxLen : 0;
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestIntent = rule.intent;
        }
      }
    }

    if (bestRatio >= 0.78) {
      return {
        intent: bestIntent,
        rawTranscript,
        normalized,
        confidence: Number((bestRatio * 0.9).toFixed(2)),
        slots: {},
      };
    }
  }

  // 6. Urgent barge-in prefix/suffix tolerance ("hey stop now", "please pause the book")
  if (wordCount <= 5) {
    if (/\bstop\b/.test(normalized)) {
      return { intent: 'stop', rawTranscript, normalized, confidence: 0.8, slots: {} };
    }
    if (/\bpause\b/.test(normalized)) {
      return { intent: 'pause', rawTranscript, normalized, confidence: 0.8, slots: {} };
    }
  }

  return { intent: 'unknown', rawTranscript, normalized, confidence: 0, slots: {} };
}

/** Short human-friendly label for UI command logs. */
export function describeCommand(cmd: ParsedCommand): string {
  switch (cmd.intent) {
    case 'start_reading':
      return 'Start reading';
    case 'start_beginning':
      return 'Start from beginning';
    case 'pause':
      return 'Pause playback';
    case 'stop':
      return 'Stop playback';
    case 'resume':
      return 'Resume playback';
    case 'repeat_sentence':
      return 'Repeat sentence';
    case 'repeat_paragraph':
      return 'Repeat paragraph';
    case 'go_back_short':
      return 'Go back a little';
    case 'go_back_seconds':
      return `Go back ${cmd.slots.seconds ?? 10}s`;
    case 'go_forward_seconds':
      return `Go forward ${cmd.slots.seconds ?? 10}s`;
    case 'prev_sentence':
      return 'Previous sentence';
    case 'next_sentence':
      return 'Next sentence';
    case 'prev_paragraph':
      return 'Previous paragraph';
    case 'next_paragraph':
      return 'Next paragraph';
    case 'prev_page':
      return 'Previous page';
    case 'next_page':
      return 'Next page';
    case 'goto_page':
      return `Go to page ${cmd.slots.page}`;
    case 'speed_slower':
      return 'Read slower';
    case 'speed_faster':
      return 'Read faster';
    case 'speed_much_slower':
      return 'Much slower';
    case 'speed_much_faster':
      return 'Much faster';
    case 'speed_set':
      return `Set speed to ${cmd.slots.speed}x`;
    case 'speed_normal':
      return 'Normal speed (1.0x)';
    case 'where_are_we':
      return 'Report current position';
    case 'where_stopped':
      return 'Report saved position';
    case 'last_word':
      return 'Report last read word';
    case 'bookmark_this':
      return 'Bookmark current position';
    case 'save_position':
      return 'Save current position';
    case 'show_bookmarks':
      return 'Open bookmarks';
    case 'skip_section':
      return 'Skip to next section';
    case 'read_heading':
      return 'Read current heading';
    case 'skip_paragraph':
      return 'Skip paragraph';
    case 'read_current_page':
      return 'Read current page';
    case 'start_selection':
      return 'Start from selected text';
    default:
      return cmd.needsClarification ? 'Clarification requested' : 'Unrecognized';
  }
}
