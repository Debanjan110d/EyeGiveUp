import { describe, expect, it } from 'vitest';
import { EchoGuard } from '../src/modules/speech-recognition/echoGuard';
import { parseVoiceCommand } from '../src/modules/command-interpreter/commandInterpreter';

describe('EchoGuard', () => {
  it('suppresses transcripts overlapping recently spoken TTS audio', () => {
    const guard = new EchoGuard(6000);
    guard.recordSpokenText('The operating system manages hardware resources and schedules processes.', 1000);

    expect(guard.isLikelyEcho('operating system manages hardware', undefined, 2500)).toBe(true);
    expect(guard.isLikelyEcho('manages hardware resources', undefined, 3000)).toBe(true);
  });

  it('allows standalone urgent barge-in commands ("stop", "pause") even during TTS', () => {
    const guard = new EchoGuard(6000);
    guard.recordSpokenText('Please stop and consider the halting problem in computer science.', 1000);

    const stopCmd = parseVoiceCommand('stop');
    expect(guard.isLikelyEcho('stop', stopCmd, 1500)).toBe(false);

    const pauseCmd = parseVoiceCommand('pause');
    expect(guard.isLikelyEcho('pause', pauseCmd, 1500)).toBe(false);
  });

  it('expires old snippets outside the window', () => {
    const guard = new EchoGuard(3000);
    guard.recordSpokenText('Merge sort runs in n log n time.', 1000);

    expect(guard.isLikelyEcho('merge sort runs', undefined, 5000)).toBe(false);
  });
});
