import { describe, expect, it } from 'vitest';
import { pauseMessage } from './downloadPause';

describe('aviso da pausa dos downloads', () => {
  const until = new Date(2026, 11, 26, 21, 30).getTime();

  it('mostra o horário de volta', () => {
    const now = new Date(2026, 11, 26, 9, 30).getTime();
    expect(pauseMessage(until, now)).toBe('O YouTube limitou a rede. Downloads voltam às 21:30.');
  });

  it('avisa quando a volta é no dia seguinte', () => {
    const now = new Date(2026, 11, 25, 23, 0).getTime();
    expect(pauseMessage(until - 12 * 3_600_000, now)).toBe('O YouTube limitou a rede. Downloads voltam amanhã às 09:30.');
  });
});
