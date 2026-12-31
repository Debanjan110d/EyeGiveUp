import { describe, expect, it } from 'vitest';
import {
  parseSpokenNumber,
  parseVoiceCommand,
} from '../src/modules/command-interpreter/commandInterpreter';

describe('parseSpokenNumber', () => {
  it('parses digits, words, compounds, and decimals', () => {
    expect(parseSpokenNumber('35')).toBe(35);
    expect(parseSpokenNumber('thirty five')).toBe(35);
    expect(parseSpokenNumber('two hundred twelve')).toBe(212);
    expect(parseSpokenNumber('one point five')).toBe(1.5);
    expect(parseSpokenNumber('1.75')).toBe(1.75);
    expect(parseSpokenNumber('one and a half')).toBe(1.5);
  });
});

describe('parseVoiceCommand', () => {
  it('handles core playback commands and urgent barge-in', () => {
    expect(parseVoiceCommand('Stop.').intent).toBe('stop');
    expect(parseVoiceCommand('Pause').intent).toBe('pause');
    expect(parseVoiceCommand('Continue reading').intent).toBe('resume');
    expect(parseVoiceCommand('Start reading').intent).toBe('start_reading');
    expect(parseVoiceCommand('Start from the beginning').intent).toBe('start_beginning');
    expect(parseVoiceCommand('paws').intent).toBe('pause'); // fuzzy recovery
    expect(parseVoiceCommand('hey stop now').intent).toBe('stop');
  });

  it('handles natural repeat and rewind phrasings', () => {
    expect(parseVoiceCommand('Go back a little.').intent).toBe('go_back_short');
    expect(parseVoiceCommand('Move back a bit.').intent).toBe('go_back_short');
    expect(parseVoiceCommand("I didn't catch that.").intent).toBe('repeat_sentence');
    expect(parseVoiceCommand('Can you read that again?').intent).toBe('repeat_sentence');
    expect(parseVoiceCommand('Read the previous paragraph.').intent).toBe('prev_paragraph');
    expect(parseVoiceCommand('Repeat paragraph').intent).toBe('repeat_paragraph');
  });

  it('extracts numeric slots for pages, seconds, and speeds', () => {
    const pageCmd = parseVoiceCommand('Move to page 35');
    expect(pageCmd.intent).toBe('goto_page');
    expect(pageCmd.slots.page).toBe(35);

    const spokenPage = parseVoiceCommand('Go to page twenty four');
    expect(spokenPage.intent).toBe('goto_page');
    expect(spokenPage.slots.page).toBe(24);

    const backSec = parseVoiceCommand('Go back 30 seconds');
    expect(backSec.intent).toBe('go_back_seconds');
    expect(backSec.slots.seconds).toBe(30);

    const fwdSec = parseVoiceCommand('Go forward ten seconds');
    expect(fwdSec.intent).toBe('go_forward_seconds');
    expect(fwdSec.slots.seconds).toBe(10);

    const speedCmd = parseVoiceCommand('Set speed to 1.5 times');
    expect(speedCmd.intent).toBe('speed_set');
    expect(speedCmd.slots.speed).toBe(1.5);

    const speedWord = parseVoiceCommand('Set speed to one point five x');
    expect(speedWord.intent).toBe('speed_set');
    expect(speedWord.slots.speed).toBe(1.5);
  });

  it('handles speed aliases, position queries, and bookmarks', () => {
    expect(parseVoiceCommand('Read slower.').intent).toBe('speed_slower');
    expect(parseVoiceCommand('Much faster').intent).toBe('speed_much_faster');
    expect(parseVoiceCommand('Normal speed').intent).toBe('speed_normal');
    expect(parseVoiceCommand('What was the last word you read?').intent).toBe('last_word');
    expect(parseVoiceCommand('Where did I stop yesterday?').intent).toBe('where_stopped');
    expect(parseVoiceCommand('Save my current position.').intent).toBe('save_position');
    expect(parseVoiceCommand('Bookmark this').intent).toBe('bookmark_this');
    expect(parseVoiceCommand('Skip this section').intent).toBe('skip_section');
  });

  it('asks for clarification when speed is out of range', () => {
    const out = parseVoiceCommand('Set speed to 9 times');
    expect(out.needsClarification).toBe(true);
    expect(out.clarificationPrompt).toMatch(/0\.5/);
  });

  it('rejects ordinary academic prose as unknown', () => {
    expect(parseVoiceCommand('The operating system manages hardware resources efficiently.').intent).toBe('unknown');
  });
});
